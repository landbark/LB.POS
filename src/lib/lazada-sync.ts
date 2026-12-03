import { createAdminClient } from '@/lib/supabase/admin'
import {
  getProducts,
  refreshToken,
  updateStock,
  STOCK_BATCH_SIZE,
  type LazadaCreds,
  type StockUpdate,
} from '@/lib/lazada'

// ─────────────────────────────────────────────────────────────────────────────
// ซิงค์สต็อกขึ้น Lazada
//
// สต็อคมีกองเดียว (product_lots) ใช้ร่วมกับหน้าร้าน ไม่แบ่ง — ดันขึ้นไปเท่ากับ
// สต็อคจริงหักกันชน แล้วปัดลงเป็น 0 ถ้าของเหลือน้อยกว่าเกณฑ์ (ดู migration)
//
// ตัวเลขที่ดันสำเร็จถูกจำไว้ที่ product_marketplace_links.last_synced_stock
// รอบถัดไปจึงส่งแต่ตัวที่เปลี่ยน — Lazada จำกัดอัตราเรียก (E0901) ส่งทุกตัวทุกครั้งไม่ไหว
// ─────────────────────────────────────────────────────────────────────────────

interface LazadaChannel {
  id: string
  partner_id: string
  partner_key: string
  access_token: string
  refresh_token: string | null
  token_expires_at: string | null
  stock_buffer: number
  min_stock_to_list: number
}

/** เหลืออายุน้อยกว่านี้ให้ต่อ token ทันที — เผื่อ cron พลาดไปหนึ่งรอบยังไม่ขาด */
const REFRESH_WHEN_DAYS_LEFT = 2

export class LazadaNotConnected extends Error {}

async function loadChannel(): Promise<LazadaChannel> {
  const admin = createAdminClient()
  const { data } = await admin
    .from('marketplace_channels')
    .select(
      'id, partner_id, partner_key, access_token, refresh_token, token_expires_at, stock_buffer, min_stock_to_list, active'
    )
    .eq('platform', 'lazada')
    .maybeSingle()

  if (!data?.access_token || !data.partner_id || !data.partner_key) {
    throw new LazadaNotConnected('ยังไม่ได้เชื่อมต่อร้าน Lazada (ไปที่ ตั้งค่า → ช่องทางขายออนไลน์)')
  }
  if (data.active === false) throw new LazadaNotConnected('ปิดการซิงค์ Lazada ไว้')

  return {
    ...data,
    // คอลัมน์สองตัวนี้มาจาก migration ใหม่ — เผื่อยังไม่ได้รัน ใช้ค่าเดียวกับ DEFAULT
    stock_buffer: data.stock_buffer ?? 2,
    min_stock_to_list: data.min_stock_to_list ?? 5,
  } as LazadaChannel
}

function creds(ch: LazadaChannel): LazadaCreds {
  return { appKey: ch.partner_id, appSecret: ch.partner_key }
}

/**
 * คืน access_token ที่ยังไม่หมดอายุ — ต่ออายุให้เองถ้าใกล้หมด
 * refresh_token หมดอายุแล้วช่วยไม่ได้ ต้องให้เจ้าของร้านกดอนุญาตใหม่ จึงโยน LazadaNotConnected
 */
export async function ensureFreshToken(ch: LazadaChannel): Promise<string> {
  const expiresAt = ch.token_expires_at ? new Date(ch.token_expires_at).getTime() : 0
  const daysLeft = (expiresAt - Date.now()) / 86_400_000
  if (daysLeft > REFRESH_WHEN_DAYS_LEFT) return ch.access_token
  if (!ch.refresh_token) throw new LazadaNotConnected('ไม่มี refresh_token — ต้องกดเชื่อมต่อร้านใหม่')

  const token = await refreshToken(creds(ch), ch.refresh_token)
  const admin = createAdminClient()
  await admin
    .from('marketplace_channels')
    .update({
      access_token: token.access_token,
      refresh_token: token.refresh_token,
      token_expires_at: new Date(Date.now() + token.expires_in * 1000).toISOString(),
      refresh_expires_at: new Date(Date.now() + token.refresh_expires_in * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', ch.id)

  return token.access_token
}

/**
 * ดึงประกาศที่ขายอยู่บน Lazada มาจับคู่กับสินค้าใน POS ผ่าน SellerSku = products.sku
 * แล้วบันทึกลง product_marketplace_links — รันซ้ำได้ ประกาศที่ปิดไปแล้วจะถูกปิดซิงค์ให้
 */
export async function importLazadaListings() {
  const ch = await loadChannel()
  const accessToken = await ensureFreshToken(ch)
  const admin = createAdminClient()

  // แผนที่ sku → product_id ของทั้งร้าน (PostgREST จำกัดจำนวนแถวต่อครั้ง ต้องวนหน้า)
  const bySku = new Map<string, string>()
  for (let from = 0; ; from += 1000) {
    const { data } = await admin
      .from('products')
      .select('id, sku')
      .not('sku', 'is', null)
      .order('id')
      .range(from, from + 999)
    if (!data?.length) break
    for (const p of data) bySku.set(String(p.sku).trim().toUpperCase(), p.id)
    if (data.length < 1000) break
  }

  const rows: {
    product_id: string
    channel_id: string
    external_item_id: string
    external_model_id: string
    external_name: string | null
    sync_enabled: boolean
  }[] = []
  const unmatched: string[] = []
  let listings = 0

  for (let offset = 0; ; offset += 50) {
    const { products } = await getProducts(creds(ch), accessToken, { offset, limit: 50, filter: 'all' })
    if (!products.length) break
    listings += products.length

    for (const p of products) {
      for (const sku of p.skus ?? []) {
        const sellerSku = (sku.SellerSku ?? '').trim().toUpperCase()
        const productId = bySku.get(sellerSku)
        if (!productId) {
          // ประกาศที่ปิดแล้วไม่ต้องทัก — ที่ต้องรู้คือตัวที่ยังขายอยู่แต่ไม่มีใน POS
          if (sku.Status === 'active' && sellerSku) unmatched.push(sellerSku)
          continue
        }
        rows.push({
          product_id: productId,
          channel_id: ch.id,
          external_item_id: String(p.item_id),
          external_model_id: String(sku.SkuId),
          external_name: p.attributes?.name ?? null,
          // ประกาศที่ปิดบน Lazada ไม่ต้องดันสต็อกให้ แต่เก็บลิงก์ไว้ เปิดขายใหม่แล้วใช้ต่อได้เลย
          sync_enabled: sku.Status === 'active',
        })
      }
    }
    if (products.length < 50) break
  }

  // ชนที่ UNIQUE (channel_id, external_item_id, external_model_id) = ประกาศเดิม อัปทับ
  const { error } = await admin
    .from('product_marketplace_links')
    .upsert(rows, { onConflict: 'channel_id,external_item_id,external_model_id' })
  if (error) throw new Error(`บันทึกลิงก์สินค้าไม่สำเร็จ: ${error.message}`)

  return { listings, linked: rows.length, synced: rows.filter((r) => r.sync_enabled).length, unmatched }
}

interface SyncResult {
  checked: number
  pushed: number
  unchanged: number
  failed: number
  errors: string[]
}

/**
 * คิดจำนวนที่ควรโชว์บน Lazada จากสต็อคจริง
 * ล็อตที่หมดอายุแล้วไม่นับ — หน้าร้านมีคนหยิบดูวันหมดอายุก่อนส่ง แต่ออเดอร์ออนไลน์ไม่มี
 */
function publishable(lots: { quantity: number | null; expiry_date: string | null }[], ch: LazadaChannel) {
  const today = new Date().toISOString().slice(0, 10)
  const onHand = lots.reduce(
    (sum, l) => (l.expiry_date && l.expiry_date < today ? sum : sum + (l.quantity ?? 0)),
    0
  )
  if (onHand < ch.min_stock_to_list) return 0
  return Math.max(0, onHand - ch.stock_buffer)
}

/**
 * ดันสต็อกขึ้น Lazada
 * @param productIds ระบุเพื่อดันแค่สินค้าที่เพิ่งขาย (เรียกหลังปิดบิล) — ไม่ระบุ = ทั้งร้าน
 */
export async function syncLazadaStock(productIds?: string[]): Promise<SyncResult> {
  const ch = await loadChannel()
  const accessToken = await ensureFreshToken(ch)
  const admin = createAdminClient()

  let q = admin
    .from('product_marketplace_links')
    .select(
      'id, product_id, external_item_id, external_model_id, last_synced_stock, products(sku, active, product_lots(quantity, expiry_date))'
    )
    .eq('channel_id', ch.id)
    .eq('sync_enabled', true)
  if (productIds?.length) q = q.in('product_id', productIds)

  const { data: links, error } = await q
  if (error) throw new Error(`อ่านลิงก์สินค้าไม่สำเร็จ: ${error.message}`)

  type Row = {
    id: string
    external_item_id: string
    external_model_id: string | null
    last_synced_stock: number | null
    products: {
      sku: string | null
      active: boolean
      product_lots: { quantity: number | null; expiry_date: string | null }[] | null
    } | null
  }

  const result: SyncResult = { checked: 0, pushed: 0, unchanged: 0, failed: 0, errors: [] }
  const queue: (StockUpdate & { linkId: string })[] = []

  for (const link of (links ?? []) as unknown as Row[]) {
    const product = link.products
    if (!product?.sku) continue
    result.checked++

    // สินค้าที่ปิดขายใน POS = เอาลงจาก Lazada ด้วย (ดัน 0 ไม่ได้ปิดประกาศ — เปิดใหม่ได้ทันที)
    const qty = product.active ? publishable(product.product_lots ?? [], ch) : 0

    if (link.last_synced_stock === qty) {
      result.unchanged++
      continue
    }
    queue.push({
      linkId: link.id,
      itemId: link.external_item_id,
      skuId: link.external_model_id ?? '',
      sellerSku: product.sku,
      quantity: qty,
    })
  }

  for (let i = 0; i < queue.length; i += STOCK_BATCH_SIZE) {
    const batch = queue.slice(i, i + STOCK_BATCH_SIZE)
    try {
      await updateStock(creds(ch), accessToken, batch)
      const now = new Date().toISOString()
      // อัปทีละแถวเพราะแต่ละตัวมีจำนวนของตัวเอง — batch ละไม่เกิน 20 แถว
      await Promise.all(
        batch.map((u) =>
          admin
            .from('product_marketplace_links')
            .update({ last_synced_stock: u.quantity, last_synced_at: now })
            .eq('id', u.linkId)
        )
      )
      result.pushed += batch.length
    } catch (err) {
      result.failed += batch.length
      const message = err instanceof Error ? err.message : String(err)
      result.errors.push(`${batch.map((u) => u.sellerSku).join(',')}: ${message}`)
    }
    // Lazada ตอบ E0901 (จำกัดความเร็ว) ถ้ายิงติด ๆ กัน — เว้นจังหวะระหว่างชุด
    if (i + STOCK_BATCH_SIZE < queue.length) await new Promise((r) => setTimeout(r, 1000))
  }

  return result
}
