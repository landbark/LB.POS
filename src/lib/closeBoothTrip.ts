import type { SupabaseClient } from '@supabase/supabase-js'
import type { CartItem, Product } from '@/lib/types'
import { deductStock } from '@/lib/deductStock'
import { boothPrice } from '@/lib/booth'
import { isVatApplicable } from '@/lib/vat'

export interface MissingLine {
  product_id: string
  /** จำนวนที่หายไป = (เอาไป − ขายได้) − คืนจริง */
  quantity: number
}

export interface CloseBoothTripInput {
  tripId: string
  tripNumber: string
  /** ของที่หายจากรอบนี้ — ส่งเฉพาะแถวที่ quantity > 0 */
  missing: MissingLine[]
  cashCounted: number | null
  closedBy: string | null
  /**
   * พนักงานขายไปแต่ไม่ได้คีย์บิล — ของที่ "หาย" ทั้งหมดคือของที่ขายไปแล้ว
   * ส่งมา = ออกบิลบูธใบเดียวรวมของพวกนั้นแทนการตัดเป็นของหาย
   */
  unbilled?: UnbilledSale | null
}

export interface UnbilledSale {
  /** เงินที่ได้จากของที่ไม่ได้คีย์บิล (ไม่รวมบิลที่คีย์ไปแล้ว) */
  cash: number
  transfer: number
  /** เวลาที่ลงบนบิล — null = ตอนนี้ (ปิดรอบวันเดียวกับวันงาน) */
  soldAt: string | null
}

/** มูลค่าของที่หายตามราคาบูธ — ใช้ทั้งหน้าจอ (โชว์ส่วนลด) และตอนออกบิล ต้องคิดเหมือนกัน */
export function unbilledValue(lines: { quantity: number; price: number }[]): number {
  return Math.round(lines.reduce((s, l) => s + l.quantity * l.price, 0) * 100) / 100
}

/**
 * เวลาที่จะลงบนบิลขายตามหลัง: ปิดรอบวันงาน = ตอนนี้, ปิดวันหลัง = 18:00 ของวันงาน (เวลาไทย)
 * ระบบคีย์ย้อนหลังได้ไม่เกิน 7 วัน (trigger stamp_backdated_transaction) — เกินนั้นคืน error
 */
export function unbilledSoldAt(tripDate: string, now: Date = new Date()): { soldAt: string | null } | { error: string } {
  const today = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
  if (tripDate >= today) return { soldAt: null }
  const at = new Date(`${tripDate}T18:00:00+07:00`)
  if (at.getTime() < now.getTime() - 7 * 86_400_000 + 60_000) {
    return { error: 'วันงานผ่านมาเกิน 7 วันแล้ว ระบบคีย์บิลย้อนหลังให้ไม่ได้ ปิดรอบแบบตัดเป็นของหายแทน' }
  }
  return { soldAt: at.toISOString() }
}

/**
 * ปิดรอบออกบูธ
 *
 * ของที่ยกไปไม่ได้ถูกตัดสต็อกตอนเบิก (ขายได้ค่อยตัดแบบ FEFO เหมือนขายหน้าร้าน) ตอนปิดรอบจึง
 * เหลือแค่ส่วนที่หายระหว่างงาน — ตัดออกเป็น adjust_out ให้ยอดในระบบตรงกับของที่ขนกลับมาจริง
 *
 * จองสิทธิ์ปิดรอบก่อน (update ... WHERE status='open') แล้วค่อยตัดของหาย — กดปิดซ้ำ/สองเครื่อง
 * พร้อมกันจะมีแค่ครั้งแรกที่ได้ตัด ตัดซ้ำสองรอบแก้ยากกว่าตัดไม่ครบมาก
 */
export async function closeBoothTrip(
  supabase: SupabaseClient,
  { tripId, tripNumber, missing, cashCounted, closedBy, unbilled }: CloseBoothTripInput,
): Promise<{ error?: string; transactionNumber?: string }> {
  const lines = missing.filter((m) => m.quantity > 0)
  const selling = unbilled != null && lines.length > 0

  const { data: claimed, error: claimError } = await supabase
    .from('booth_trips')
    .update({
      status: 'closed',
      closed_at: new Date().toISOString(),
      closed_by: closedBy,
      cash_counted: cashCounted,
    })
    .eq('id', tripId)
    .eq('status', 'open')
    .select('id')
  if (claimError) return { error: claimError.message }
  if (!claimed || claimed.length === 0) return { error: 'รอบนี้ถูกปิดไปแล้ว — ลองรีเฟรชหน้า' }

  // ออกบิลไม่สำเร็จ = เปิดรอบคืน ให้กดปิดใหม่ได้ ดีกว่าปล่อยรอบปิดค้างโดยไม่มีทั้งบิลและการตัดสต็อก
  async function reopen(message: string) {
    await supabase
      .from('booth_trips')
      .update({ status: 'open', closed_at: null, closed_by: null })
      .eq('id', tripId)
    return { error: `ยังไม่ได้ปิดรอบ — ${message}` }
  }

  if (lines.length > 0) {
    // ดึงล็อตสดตอนนี้ ไม่ใช้ของที่โหลดมาตอนเปิดหน้า — ระหว่างนั้นหน้าร้านขายไปอีกหลายบิลแล้ว
    const { data: products, error } = await supabase
      .from('products')
      .select('*, categories(*), product_lots(id, quantity, expiry_date)')
      .in('id', lines.map((m) => m.product_id))
    if (error) {
      if (selling) return reopen(`โหลดสินค้าไม่สำเร็จ: ${error.message}`)
      // ปิดรอบไปแล้ว บอกให้ไปตัดเองดีกว่าปล่อยเงียบ
      return { error: `ปิดรอบแล้ว แต่ตัดของหายไม่สำเร็จ: ${error.message}` }
    }

    const byId = new Map((products ?? []).map((p) => [p.id, p as Product]))
    const cart = lines.flatMap<CartItem>((m) => {
      const product = byId.get(m.product_id)
      if (!product) return []  // สินค้าถูกลบไปแล้ว — ข้าม ปิดรอบต่อได้
      const price = selling ? boothPrice(product) : 0
      return [{
        product,
        // ของหายที่บูธนับเป็นหน่วยฐานตามใบเบิก
        unit: null,
        quantity: m.quantity,
        unit_price: price,
        discount: 0,
        manual_discount: 0,
        discount_mode: 'amount',
        discount_value: 0,
        subtotal: price * m.quantity,
        lot_id: null,
      }]
    })

    if (selling && unbilled) {
      const sale = await recordUnbilledSale(supabase, {
        tripId, tripNumber, cart, sale: unbilled, cashierId: closedBy,
      })
      if ('error' in sale) return reopen(sale.error)
      return { transactionNumber: sale.transactionNumber, error: sale.warning }
    }

    await deductStock(supabase, cart, {
      transactionId: null,
      type: 'adjust_out',
      reason: `ของหายจากงานออกบูธ ${tripNumber}`,
      createdBy: closedBy,
    })
  }

  return {}
}

/**
 * บิลบูธใบเดียวสำหรับของที่ขายไปแต่ไม่ได้คีย์ — รายการตามราคาบูธ ส่วนที่เงินจริงน้อยกว่าลงเป็นส่วนลดท้ายบิล
 * (แบบเดียวกับส่วนลดเพิ่มเติมที่หน้าขาย: ยอดรายการไม่แตะ ส่วนลดอยู่ที่ตัวบิล)
 *
 * ตัดสต็อกเป็น type 'sale' ผูกบิล แทน adjust_out — ของออกจากชั้นเท่ากัน แต่รายงานเห็นเป็นการขาย
 */
async function recordUnbilledSale(
  supabase: SupabaseClient,
  { tripId, tripNumber, cart, sale, cashierId }: {
    tripId: string
    tripNumber: string
    cart: CartItem[]
    sale: UnbilledSale
    cashierId: string | null
  },
): Promise<{ transactionNumber: string; warning?: string } | { error: string }> {
  const subtotal = unbilledValue(cart.map((c) => ({ quantity: c.quantity, price: c.unit_price })))
  const total = Math.round((sale.cash + sale.transfer) * 100) / 100
  const discount = Math.round((subtotal - total) * 100) / 100
  if (total <= 0) return { error: 'ใส่ยอดเงินที่ได้จากของที่ไม่ได้คีย์บิลก่อน' }
  if (discount < 0) return { error: `เงินที่ได้ (฿${total}) มากกว่ามูลค่าของตามราคาบูธ (฿${subtotal}) — เช็คช่อง "คืน" อีกที` }

  const stamp = sale.soldAt ? { created_at: sale.soldAt } : {}
  const { data: txNumber, error: numError } = await supabase.rpc(
    'next_transaction_number',
    sale.soldAt ? { p_at: sale.soldAt } : {},
  )
  if (numError || !txNumber) return { error: `สร้างเลขที่บิลไม่สำเร็จ: ${numError?.message}` }

  const primary = sale.cash >= sale.transfer ? 'cash' : 'transfer'
  const { data: tx, error: txError } = await supabase
    .from('transactions')
    .insert({
      transaction_number: txNumber,
      cashier_id: cashierId,
      customer_id: null,
      subtotal,
      discount,
      total,
      rounding: 0,
      payment_method: primary,
      sales_channel: 'booth',
      booth_trip_id: tripId,
      cash_received: sale.cash > 0 ? sale.cash : null,
      change_given: sale.cash > 0 ? 0 : null,
      points_earned: 0,
      points_used: 0,
      points_used_reward: 0,
      credit_used: 0,
      notes: `ขายที่บูธ ${tripNumber} แต่ไม่ได้คีย์บิลหน้างาน — ออกบิลตอนปิดรอบตามของที่ไม่ได้กลับมา`
        + (discount > 0 ? ` · ส่วนลดเพิ่มเติม ฿${discount.toFixed(2)} (ราคาบูธ ฿${subtotal.toFixed(2)} ต่างจากเงินที่รับจริง)` : ''),
      ...(sale.soldAt ? { backdate_reason: `ไม่ได้คีย์บิลที่บูธ ${tripNumber}` } : {}),
      ...stamp,
    })
    .select('id, transaction_number')
    .single()
  if (txError || !tx) return { error: `ออกบิลไม่สำเร็จ: ${txError?.message}` }

  // บิลลงแล้ว — จากนี้ห้ามเปิดรอบคืน (กดปิดใหม่จะได้บิลซ้ำ) error ที่เหลือแค่แจ้งให้ไปตามแก้
  const problems: string[] = []
  const { error: itemsError } = await supabase.from('transaction_items').insert(cart.map((c) => ({
    transaction_id: tx.id,
    product_id: c.product.id,
    product_lot_id: null,
    product_unit_id: null,
    unit_factor: 1,
    unit_name: null,
    quantity: c.quantity,
    unit_price: c.unit_price,
    discount: 0,
    subtotal: c.subtotal,
    vat_applicable: isVatApplicable(c.product),
    is_reward: false,
    reward_points: 0,
    ...stamp,
  })))
  if (itemsError) problems.push(`บันทึกรายการสินค้าไม่สำเร็จ (${itemsError.message})`)

  if (sale.cash > 0 && sale.transfer > 0) {
    const { error: payError } = await supabase.from('transaction_payments').insert([
      { transaction_id: tx.id, method: 'cash', amount: sale.cash, ...stamp },
      { transaction_id: tx.id, method: 'transfer', amount: sale.transfer, ...stamp },
    ])
    if (payError) problems.push(`เก็บรายละเอียดแยกจ่ายไม่สำเร็จ (${payError.message})`)
  }

  await deductStock(supabase, cart, {
    transactionId: tx.id,
    type: 'sale',
    reason: tx.transaction_number,
    createdBy: cashierId,
    occurredAt: sale.soldAt,
  })

  if (problems.length > 0) {
    return {
      transactionNumber: tx.transaction_number,
      warning: `ปิดรอบและออกบิล ${tx.transaction_number} แล้ว แต่${problems.join(' และ ')} — แจ้งเจ้าของให้ตามแก้`,
    }
  }
  return { transactionNumber: tx.transaction_number }
}
