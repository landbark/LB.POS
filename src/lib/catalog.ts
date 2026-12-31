import type { SupabaseClient } from '@supabase/supabase-js'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchAll } from '@/lib/supabase/fetch-all'
import type { Product } from '@/lib/types'

/**
 * รายการสินค้าทั้งร้าน — เก็บสำเนาไว้ฝั่ง Cloudflare แทนการดึงจาก Supabase ทุกครั้ง
 *
 * ทั้งก้อนหนักราว 2 MB และหน้าขายดึงใหม่ทุกครั้งที่เปิดหรือปิดบิล จนวันละ ~200 MB
 * เกือบเต็มโควตา egress 5 GB/เดือนของแพ็กฟรี (ธ.ค. 2026) ทั้งที่ตัวสินค้าแทบไม่เปลี่ยน
 *
 * ทุกครั้งถามเลขการแก้ล่าสุดก่อน (catalog_stamp) ถ้าขยับก็ดึงเฉพาะตัวที่ถูกแก้มาปะลงสำเนา
 * trigger ในฐานข้อมูลเป็นคนจดให้ (ดู supabase-migration-catalog-changes.sql) ราคาที่เพิ่งแก้จึงไม่ค้าง
 *
 * สต็อกไม่อยู่ในสำเนา ต้องดึงสดด้วย fetchLots() เสมอ เพราะ deductStock เขียนยอดล็อตทับจากค่าที่หน้าขายถืออยู่
 * avg_cost ก็ไม่อยู่ เพราะขยับทุกบิล — หน้าที่ต้องใช้ให้ query เอง
 */
export type CatalogProduct = Omit<Product, 'avg_cost' | 'product_lots' | 'suppliers'>

interface Stamp {
  /** เปลี่ยน = ทิ้งสำเนาทั้งก้อน */
  epoch: string
  /** เพิ่มขึ้นทุกครั้งที่มีสินค้าถูกแก้ */
  seq: number
}

interface Snapshot extends Stamp {
  rows: CatalogProduct[]
}

interface Bucket {
  get(key: string): Promise<{ json<T>(): Promise<T> } | null>
  put(key: string, value: string): Promise<unknown>
}

// ชื่อคอลัมน์ในสำเนาเปลี่ยนเมื่อไหร่ ให้ขยับเลข v ด้วย ไม่งั้นจะได้สำเนารุ่นเก่าจนกว่าจะมีคนแก้สินค้า
const SNAPSHOT_KEY = 'pos-catalog/v1.json'

const CATALOG_SELECT = `
  *,
  categories(id, name, vat_applicable, clinic_only, is_vaccine, earns_points),
  product_units!product_units_product_id_fkey(id, product_id, unit_name, factor, sku, barcode, price, cost, sellable_pos, sellable_online, purchasable, sort_order, active, created_at)
`

// worker ตัวเดิมที่ยังตื่นอยู่ใช้ซ้ำได้เลย ไม่ต้องอ่าน R2 — ห้ามแก้แถวในนี้ เพราะใช้ร่วมกันหลาย request
let memory: Snapshot | null = null

/** null ตอนรัน next dev — ไม่มี R2 ให้ใช้ */
function cloudflare(): { bucket: Bucket; waitUntil: (p: Promise<unknown>) => void } | null {
  try {
    const { env, ctx } = getCloudflareContext()
    const bucket = (env as unknown as { NEXT_INC_CACHE_R2_BUCKET?: Bucket }).NEXT_INC_CACHE_R2_BUCKET
    return bucket ? { bucket, waitUntil: (p) => ctx.waitUntil(p) } : null
  } catch {
    return null
  }
}

const dropLive = (rows: unknown[]): CatalogProduct[] =>
  (rows as Product[]).map((row) => {
    const copy: Partial<Product> = { ...row }
    delete copy.avg_cost
    return copy as CatalogProduct
  })

async function loadAll(supabase: SupabaseClient): Promise<CatalogProduct[]> {
  return dropLive(await fetchAll((from, to) =>
    supabase
      .from('products')
      .select(CATALOG_SELECT)
      .order('name')
      .order('id')   // ชื่อสินค้าซ้ำได้ ต้องมีคีย์ไม่ซ้ำปิดท้าย ไม่งั้นแถวซ้ำ/หายระหว่างหน้า
      .range(from, to)
  ))
}

/** แก้ทีเดียวเยอะกว่านี้ (นำเข้าไฟล์ ปรับราคายกชุด) ดึงใหม่ทั้งก้อนคุ้มกว่า */
const PATCH_LIMIT = 200

/** เอาตัวที่ถูกแก้หลังสำเนานี้มาปะลงไป — null = แก้เยอะเกินหรืออ่านไม่ได้ ให้ดึงใหม่ทั้งก้อน */
async function patch(admin: SupabaseClient, base: Snapshot): Promise<CatalogProduct[] | null> {
  const { data: changes, error } = await admin
    .from('catalog_changes')
    .select('product_id')
    .gt('seq', base.seq)
    .limit(PATCH_LIMIT + 1)
  if (error || !changes || changes.length > PATCH_LIMIT) return null

  const ids = changes.map((c) => c.product_id as string)
  const { data, error: rowsError } = await admin.from('products').select(CATALOG_SELECT).in('id', ids)
  if (rowsError || !data) return null

  return applyPatch(base.rows, ids, dropLive(data))
}

const byName = new Intl.Collator('th')

/** ตัวเดิมแทนที่ตำแหน่งเดิม · ตัวใหม่/เปลี่ยนชื่อแทรกตามชื่อ · ตัวที่หาไม่เจอแล้วคือถูกลบ */
export function applyPatch(base: CatalogProduct[], changedIds: string[], fresh: CatalogProduct[]): CatalogProduct[] {
  const changed = new Set(changedIds)
  const freshById = new Map(fresh.map((p) => [p.id, p]))
  const rows: CatalogProduct[] = []
  for (const row of base) {
    if (!changed.has(row.id)) {
      rows.push(row)
      continue
    }
    const next = freshById.get(row.id)
    if (next && next.name === row.name) {
      rows.push(next)
      freshById.delete(row.id)
    }
  }
  for (const p of freshById.values()) {
    const at = rows.findIndex((r) => byName.compare(r.name, p.name) > 0)
    rows.splice(at < 0 ? rows.length : at, 0, p)
  }
  return rows
}

/**
 * สินค้าทุกตัว (รวมที่เลิกขาย) เรียงตามชื่อ — ผู้เรียกกรองเอง
 *
 * ส่ง client ของคนที่ล็อกอินเข้ามา: อ่าน stamp ผ่าน RLS ไม่ได้ (ไม่ใช่พนักงานที่อนุมัติแล้ว)
 * ก็จะตกไปดึงตรงด้วยสิทธิ์ของคนนั้น ไม่ได้เห็นสำเนา · ยังไม่ได้รัน migration ก็มาทางนี้เหมือนกัน
 */
export async function getCatalog(supabase: SupabaseClient): Promise<CatalogProduct[]> {
  // อ่าน stamp ก่อนดึงสินค้าเสมอ — ถ้ามีคนแก้ระหว่างดึง สำเนาจะติดเลขเก่า แล้วรอบหน้าดึงตัวนั้นซ้ำเอง
  const { data } = await supabase.from('catalog_stamp').select('epoch, seq').eq('id', 1).maybeSingle()
  const stamp = data as Stamp | null
  if (!stamp) return loadAll(supabase)

  const isCurrent = (s: Snapshot) => s.epoch === stamp.epoch && s.seq >= stamp.seq
  if (memory && isCurrent(memory)) return memory.rows

  const cf = cloudflare()
  let base = memory?.epoch === stamp.epoch ? memory : null
  if (cf) {
    try {
      const saved = (await (await cf.bucket.get(SNAPSHOT_KEY))?.json<Snapshot>()) ?? null
      if (saved && isCurrent(saved)) {
        memory = saved
        return saved.rows
      }
      if (saved?.epoch === stamp.epoch && saved.seq > (base?.seq ?? -1)) base = saved
    } catch (err) {
      console.error('[catalog] อ่านสำเนาไม่ได้ ดึงจากฐานข้อมูลแทน', err)
    }
  }

  // ใช้ service role — สำเนานี้ใช้ร่วมกันทุกคน ต้องครบเสมอไม่ว่าใครเป็นคนมาทำให้ดึงใหม่
  const admin = createAdminClient()
  const rows = (base && (await patch(admin, base))) ?? (await loadAll(admin))
  const snapshot: Snapshot = { epoch: stamp.epoch, seq: stamp.seq, rows }
  memory = snapshot
  if (cf) {
    cf.waitUntil(
      cf.bucket
        .put(SNAPSHOT_KEY, JSON.stringify(snapshot))
        .catch((err) => console.error('[catalog] เก็บสำเนาไม่สำเร็จ', err)),
    )
  }
  return rows
}

export interface CatalogLot {
  id: string
  product_id: string
  quantity: number
  expiry_date: string | null
  lot_number: string | null
}

/** ล็อตที่ยังมียอด (รวมติดลบ) ของทั้งร้าน จัดกลุ่มตามสินค้า — สดทุกครั้ง ห้าม cache */
export async function fetchLots(supabase: SupabaseClient): Promise<Map<string, CatalogLot[]>> {
  const lots = await fetchAll<CatalogLot>((from, to) =>
    supabase
      .from('product_lots')
      .select('id, product_id, quantity, expiry_date, lot_number')
      .neq('quantity', 0)
      .order('id')
      .range(from, to)
  )
  const byProduct = new Map<string, CatalogLot[]>()
  for (const lot of lots) {
    const list = byProduct.get(lot.product_id)
    if (list) list.push(lot)
    else byProduct.set(lot.product_id, [lot])
  }
  return byProduct
}

/** ติดล็อตสดเข้ากับสินค้า — คืน object ใหม่ ไม่แตะตัวในสำเนา */
export function withLots<T extends { id: string }>(
  products: T[],
  lots: Map<string, CatalogLot[]>,
): (T & { product_lots: CatalogLot[] })[] {
  return products.map((p) => ({ ...p, product_lots: lots.get(p.id) ?? [] }))
}
