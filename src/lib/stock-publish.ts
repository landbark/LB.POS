// ─────────────────────────────────────────────────────────────────────────────
// กฎเดียวที่ใช้ตัดสินว่า "จะโชว์ของกี่ชิ้นบนช่องทางออนไลน์"
//
// สต็อคมีกองเดียว ใช้ร่วมกับหน้าร้าน ไม่แบ่ง — แต่ไม่ดันขึ้นทั้งหมด เพราะหน้าร้านตัดสต็อค
// ได้ทันทีที่ลูกค้ายื่นเงิน ขณะที่ออเดอร์ออนไลน์เข้ามาช้ากว่า ถ้าโชว์ตัวเลขจริงเป๊ะๆ จะเจอกรณี
// รับออเดอร์ของที่เพิ่งขายหน้าร้านไป — ทั้ง Lazada และ Shopee ตัดคะแนนร้านหนักเวลาผู้ขายยกเลิกออเดอร์
//
// Lazada ยิง API ให้อัตโนมัติ ส่วน Shopee ยังต้องผ่านไฟล์ Mass Update ที่ร้านอัปโหลดเอง
// แต่ตัวเลขที่ได้ต้องมาจากกฎเดียวกัน ไม่งั้นสองช่องทางจะเพี้ยนกันเอง
// ─────────────────────────────────────────────────────────────────────────────

export interface StockRule {
  /** กันไว้ให้หน้าร้านกี่ชิ้น — หักออกจากที่โชว์ออนไลน์ */
  stock_buffer: number
  /** เหลือน้อยกว่านี้ไม่ต้องขึ้นขายเลย (โชว์ 0) */
  min_stock_to_list: number
}

export const DEFAULT_STOCK_RULE: StockRule = { stock_buffer: 2, min_stock_to_list: 3 }

export interface StockLot {
  quantity: number | null
  expiry_date?: string | null
}

/**
 * ของที่หยิบขายได้จริงวันนี้
 * ล็อตที่หมดอายุแล้วไม่นับ — หน้าร้านมีคนหยิบดูวันหมดอายุก่อนส่ง แต่ออเดอร์ออนไลน์ไม่มี
 */
export function sellableOnHand(lots: StockLot[] | null | undefined, today = todayISO()) {
  return (lots ?? []).reduce(
    (sum, l) => (l.expiry_date && l.expiry_date < today ? sum : sum + (l.quantity ?? 0)),
    0
  )
}

/** จำนวนที่ควรโชว์บนช่องทางออนไลน์ — ของจริงหักกันชน ปัดเป็น 0 ถ้าต่ำกว่าเกณฑ์ */
export function publishableStock(lots: StockLot[] | null | undefined, rule: StockRule) {
  const onHand = sellableOnHand(lots)
  if (onHand < rule.min_stock_to_list) return 0
  return Math.max(0, Math.round(onHand - rule.stock_buffer))
}

function todayISO() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
}
