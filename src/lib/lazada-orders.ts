import { createAdminClient } from '@/lib/supabase/admin'
import { getOrders, getOrderItems, parseLazadaTime, type LazadaOrderItem } from '@/lib/lazada'
import { loadChannel, ensureFreshToken, creds } from '@/lib/lazada-sync'
import { notifyEvent } from '@/lib/notify'
import { PLATFORM_CHANNELS } from '@/lib/salesChannel'

// ─────────────────────────────────────────────────────────────────────────────
// ตามหาออเดอร์ Lazada ที่ยังไม่ได้เปิดบิลใน POS
//
// API ของเราดันสต็อกขึ้น Lazada อย่างเดียว ออเดอร์ไม่ไหลกลับเข้า POS — พนักงานต้องเปิดบิล
// ช่องทาง Lazada เองถึงจะตัดสต็อค ถ้าลืม สต็อคใน POS จะเกินของจริง และกันชนที่เหลือแค่ 1–2 ชิ้น
// ไม่พอกันขายเกิน (เจอจริงครั้งแรก 7 ธ.ค. 2026: PED034 ส่งของไปแล้วแต่ไม่มีบิล)
//
// รอบนี้จึงเทียบออเดอร์ย้อนหลังกับบิลช่องทาง Lazada แล้วเตือนทาง Telegram ทุกวันจนกว่าจะเปิดบิล
// ─────────────────────────────────────────────────────────────────────────────

/** ย้อนดูกี่วัน — ออเดอร์เก่ากว่านี้ถือว่าจบไปแล้ว ไม่ตามเตือน */
const LOOKBACK_DAYS = 14

/**
 * สถานะของชิ้นที่ไม่ต้องมีบิล — ยังไม่จ่ายเงิน / ยกเลิก / ตีกลับ / ขนส่งทำหาย
 * ที่เหลือ (pending, packed, ready_to_ship, shipped, delivered, confirmed …) = ของออกจากร้านแล้วหรือกำลังจะออก
 * ใช้แบบตัดออกแทนการไล่ใส่ เพราะ Lazada เพิ่มสถานะใหม่เรื่อย ๆ — เตือนเกินดีกว่าเงียบ
 */
const NO_BILL_STATUSES = new Set([
  'unpaid',
  'canceled',
  'cancelled',
  'returned',
  'failed',
  'lost_by_3pl',
  'damaged_by_3pl',
  'shipped_back',
  'shipped_back_success',
  'shipped_back_failed',
  'package_scrapped',
])

const STATUS_LABEL: Record<string, string> = {
  pending: 'รอแพ็ก',
  topack: 'รอแพ็ก',
  packed: 'แพ็กแล้ว',
  ready_to_ship: 'พร้อมส่ง',
  ready_to_ship_pending: 'พร้อมส่ง',
  toship: 'พร้อมส่ง',
  shipped: 'ส่งแล้ว',
  delivered: 'ถึงลูกค้าแล้ว',
  confirmed: 'ลูกค้ายืนยันรับแล้ว',
}

/** บิลอาจเปิดก่อนเวลาออเดอร์เล็กน้อยได้ถ้านาฬิกาเพี้ยน — เผื่อไว้ 1 ชม. */
const BILL_EARLY_SLACK_MS = 60 * 60 * 1000
/** บิลที่ไม่ได้ใส่เลขออเดอร์ จับคู่ด้วย SKU ได้ถ้าเปิดภายในกี่วันหลังออเดอร์ */
const BILL_LATE_WINDOW_MS = 7 * 86_400_000

export interface UnbilledOrder {
  orderNumber: string
  createdAt: string
  status: string
  items: { sku: string; name: string; qty: number; itemPrice: number; paidPrice: number }[]
}

export interface UnbilledResult {
  checked: number
  unbilled: UnbilledOrder[]
}

/** พนักงานอาจพิมพ์เลขออเดอร์มีช่องว่าง/ขีด — เทียบกันแค่ตัวเลข */
const digits = (s: string | number | null | undefined) => String(s ?? '').replace(/\D/g, '')

function countSkus(skus: string[]) {
  const m = new Map<string, number>()
  for (const s of skus) m.set(s, (m.get(s) ?? 0) + 1)
  return m
}

/** บิลมีของครบทุก SKU ตามจำนวนในออเดอร์ไหม (บิลมีของอื่นเพิ่มได้) */
function billCovers(bill: Map<string, number>, order: Map<string, number>) {
  for (const [sku, qty] of order) if ((bill.get(sku) ?? 0) < qty) return false
  return true
}

export async function findUnbilledLazadaOrders(): Promise<UnbilledResult> {
  const ch = await loadChannel()
  const accessToken = await ensureFreshToken(ch)
  const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000)

  const orders = await getOrders(creds(ch), accessToken, since)
  if (orders.length === 0) return { checked: 0, unbilled: [] }

  const items = await getOrderItems(creds(ch), accessToken, orders.map((o) => o.order_id))
  const liveByOrder = new Map<string, LazadaOrderItem[]>()
  for (const it of items) {
    if (NO_BILL_STATUSES.has(it.status)) continue
    const key = digits(it.order_id)
    liveByOrder.set(key, [...(liveByOrder.get(key) ?? []), it])
  }

  // บิลออนไลน์ทุกแพลตฟอร์มที่ยังไม่ยกเลิก — ย้อนเผื่อไปอีกวันกันออเดอร์ที่ขอบช่วงเวลา
  // ดึง Shopee/TikTok มาด้วยเพราะพนักงานเคยคีย์ออเดอร์ Lazada รวมไปในบิล Shopee (10 ธ.ค. 2026: DNK013)
  // สต็อคถูกตัดไปแล้ว ถ้าบิลนั้นใส่เลขออเดอร์ Lazada ไว้ก็ถือว่าเปิดบิลแล้ว
  const admin = createAdminClient()
  const { data: bills, error } = await admin
    .from('transactions')
    .select('id, created_at, external_order_no, sales_channel, status, transaction_items(base_quantity, quantity, products(sku))')
    .in('sales_channel', PLATFORM_CHANNELS)
    .neq('status', 'cancelled')
    .gte('created_at', new Date(since.getTime() - 86_400_000).toISOString())
  if (error) throw new Error(`อ่านบิล Lazada ไม่สำเร็จ: ${error.message}`)

  type BillRow = {
    id: string
    created_at: string
    external_order_no: string | null
    sales_channel: string
    transaction_items: { base_quantity: number | null; quantity: number; products: { sku: string | null } | null }[]
  }
  const billRows = (bills ?? []) as unknown as BillRow[]

  const orderNos = new Set(orders.map((o) => digits(o.order_number)))
  const billedNos = new Set(billRows.map((b) => digits(b.external_order_no)).filter(Boolean))

  // บิลที่ไม่ได้ใส่เลขออเดอร์ (หรือพิมพ์ผิดจนไม่ตรงออเดอร์ไหน) — ใช้จับคู่ด้วย SKU แทน
  // เฉพาะบิลช่องทาง Lazada — ของตัวเดียวกันขายบน Shopee ทุกวัน ถ้าเดาจาก SKU ข้ามช่องทางจะเงียบทั้งที่ลืมเปิดบิลจริง
  const spare = billRows
    .filter((b) => b.sales_channel === 'lazada' && !orderNos.has(digits(b.external_order_no)))
    .map((b) => ({
      time: new Date(b.created_at).getTime(),
      skus: countSkus(
        b.transaction_items.flatMap((ti) =>
          Array(Math.max(0, Math.round(ti.base_quantity ?? ti.quantity))).fill(ti.products?.sku ?? '')
        )
      ),
      used: false,
    }))
    .sort((a, b) => a.time - b.time)

  const unbilled: UnbilledOrder[] = []
  let checked = 0

  for (const order of orders) {
    const no = digits(order.order_number)
    const live = liveByOrder.get(digits(order.order_id)) ?? []
    if (live.length === 0) continue
    checked++
    if (billedNos.has(no)) continue

    const created = parseLazadaTime(order.created_at).getTime()
    const need = countSkus(live.map((i) => i.sku))
    const match = spare.find(
      (b) =>
        !b.used &&
        b.time >= created - BILL_EARLY_SLACK_MS &&
        b.time <= created + BILL_LATE_WINDOW_MS &&
        billCovers(b.skus, need)
    )
    if (match) {
      match.used = true
      continue
    }

    const grouped = new Map<string, UnbilledOrder['items'][number]>()
    for (const it of live) {
      const g = grouped.get(it.sku) ?? { sku: it.sku, name: it.name, qty: 0, itemPrice: 0, paidPrice: 0 }
      g.qty++
      g.itemPrice += Number(it.item_price) || 0
      g.paidPrice += Number(it.paid_price) || 0
      grouped.set(it.sku, g)
    }
    unbilled.push({
      orderNumber: String(order.order_number),
      createdAt: parseLazadaTime(order.created_at).toISOString(),
      status: live[0].status,
      items: [...grouped.values()],
    })
  }

  return { checked, unbilled }
}

const baht = (n: number) =>
  `฿${n.toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`

const whenThai = (iso: string) =>
  new Date(iso).toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })

export function buildUnbilledMessage(orders: UnbilledOrder[]): string | null {
  if (orders.length === 0) return null
  const lines = orders.map((o) => {
    const status = STATUS_LABEL[o.status] ?? o.status
    const items = o.items
      .map((i) => {
        const paid = Math.abs(i.paidPrice - i.itemPrice) >= 0.01 ? ` (ลูกค้าจ่าย ${baht(i.paidPrice)})` : ''
        return `   ${i.sku} ${i.name} ×${i.qty} · ${baht(i.itemPrice)}${paid}`
      })
      .join('\n')
    return `• ${whenThai(o.createdAt)} · ${status}\n   เลขออเดอร์ ${o.orderNumber}\n${items}`
  })
  return (
    `⚠️ ออเดอร์ Lazada ยังไม่ได้เปิดบิลใน POS (${orders.length})\n\n` +
    lines.join('\n\n') +
    `\n\nเปิดบิลช่องทาง Lazada แล้วใส่เลขออเดอร์ด้วย สต็อคใน POS กับบน Lazada จะได้ตรงกัน`
  )
}

/** รอบตั้งเวลา — เตือนวันละครั้งจนกว่าจะเปิดบิล (dedupe ต่อวัน กัน worker ยิงซ้ำ) */
export async function notifyUnbilledLazadaOrders() {
  const result = await findUnbilledLazadaOrders()
  const message = buildUnbilledMessage(result.unbilled)
  if (message) {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
    await notifyEvent('lazada_unbilled', message, { dedupeKey: `lazada_unbilled:${today}` })
  }
  return {
    checked: result.checked,
    unbilled: result.unbilled.map((o) => o.orderNumber),
    notified: !!message,
  }
}
