import type { CartItem, Product, ProductUnit } from '@/lib/types'

/**
 * หน่วยขายของสินค้า — สต็อคอยู่ที่หน่วยฐานกองเดียว (products.unit) ส่วนกล่อง/ลัง
 * เป็นแค่ "หยิบทีละเท่าไหร่" ที่มีราคาของตัวเอง
 *
 * ทุกที่ที่คิดสต็อคต้องผ่าน baseQty() — ห้ามใช้ quantity ตรงๆ
 * ไม่งั้นขาย 1 กล่องจะตัดสต็อคไปซองเดียว
 */

/** ตัวเลือกหน่วยในรูปแบบเดียวกันทั้งหน่วยฐานและแพ็ก — หน่วยฐานคือ unit = null */
export interface UnitChoice {
  unit: ProductUnit | null
  name: string
  factor: number
  price: number
  cost: number | null
}

/** จำนวนหน่วยฐานของแพ็กหนึ่งแพ็ก (หน่วยฐาน = 1) */
export const factorOf = (unit: ProductUnit | null | undefined) => unit?.factor ?? 1

/** ชื่อหน่วยที่เอาไปโชว์/พิมพ์บนใบเสร็จ */
export const unitNameOf = (product: Product, unit: ProductUnit | null | undefined) =>
  unit?.unit_name ?? product.unit

/** ราคาต่อแพ็ก — ไม่ได้ตั้งราคาแพ็กไว้ = factor × ราคาฐาน (เท่ากับไม่ลดราคา) */
export const unitPriceOf = (product: Product, unit: ProductUnit | null | undefined) =>
  unit ? (unit.price ?? product.price * unit.factor) : product.price

/** ทุนต่อแพ็ก — ไม่ได้ตั้ง = factor × ทุนฐาน */
export const unitCostOf = (product: Product, unit: ProductUnit | null | undefined) => {
  if (!unit) return product.cost
  if (unit.cost != null) return unit.cost
  return product.cost == null ? null : product.cost * unit.factor
}

/** จำนวนหน่วยฐานที่ต้องตัดสต็อคของบรรทัดในตะกร้า */
export const baseQty = (item: Pick<CartItem, 'unit' | 'quantity'>) =>
  item.quantity * factorOf(item.unit)

const sortUnits = (units: ProductUnit[]) =>
  [...units].sort((a, b) => a.sort_order - b.sort_order || a.factor - b.factor)

/** หน่วยที่ยังใช้งานอยู่ทั้งหมดของสินค้า (เรียงเล็ก→ใหญ่) */
export const unitsOf = (product: { product_units?: ProductUnit[] | null }) =>
  sortUnits((product.product_units ?? []).filter((u) => u.active))

/** ตัวเลือกหน่วยในหน้าขาย — หน่วยฐานมาก่อน แล้วค่อยแพ็กที่เปิดขายหน้าร้าน */
export function posUnitChoices(product: Product): UnitChoice[] {
  const base: UnitChoice = {
    unit: null,
    name: product.unit,
    factor: 1,
    price: product.price,
    cost: product.cost,
  }
  const packs = unitsOf(product)
    .filter((u) => u.sellable_pos)
    .map((u) => ({
      unit: u,
      name: u.unit_name,
      factor: u.factor,
      price: unitPriceOf(product, u),
      cost: unitCostOf(product, u),
    }))
  return [base, ...packs]
}

/** หาตัวคูณของหน่วยที่เลือกจากรายการตัวเลือก ('' = หน่วยฐาน) */
export const factorOfChoice = (choices: UnitChoice[], unitId: string) =>
  choices.find((c) => (c.unit?.id ?? '') === unitId)?.factor ?? 1

/**
 * สลับหน่วยแล้วให้ "ของที่จะได้จริง" เท่าเดิม — พิมพ์ 48 ซอง แล้วเปลี่ยนเป็นลัง ต้องได้ 1 ลัง ไม่ใช่ 48 ลัง
 * (เดิมจำนวนค้างไว้เท่าเดิม เลยสั่งเกินโดยไม่รู้ตัว ต้องไล่แก้ทีละแถว)
 * ปัดเข้าหาจำนวนที่ใกล้ที่สุด อย่างน้อย 1 — 1 ซอง → ลัง ยังได้ 1 ลัง ตามที่ตั้งใจ
 * ค่าว่าง/0/ติดลบ ไม่แตะ ปล่อยให้ช่องกรอกจัดการเอง
 */
export function convertQty(choices: UnitChoice[], prevUnitId: string, nextUnitId: string, quantity: string): string {
  const qty = parseInt(quantity)
  if (!Number.isFinite(qty) || qty <= 0) return quantity
  const from = factorOfChoice(choices, prevUnitId)
  const to = factorOfChoice(choices, nextUnitId)
  if (from === to) return quantity
  return String(Math.max(1, Math.round((qty * from) / to)))
}

/** ตัวเลือกหน่วยตอนทำใบสั่งซื้อ/รับเข้า — ลังอยู่ตรงนี้แม้จะปิดขายหน้าร้าน */
export function purchaseUnitChoices(product: {
  unit: string
  cost: number | null
  product_units?: ProductUnit[] | null
}): UnitChoice[] {
  const base: UnitChoice = { unit: null, name: product.unit, factor: 1, price: 0, cost: product.cost }
  const packs = sortUnits((product.product_units ?? []).filter((u) => u.active && u.purchasable)).map((u) => ({
    unit: u,
    name: u.unit_name,
    factor: u.factor,
    price: 0,
    cost: u.cost != null ? u.cost : product.cost == null ? null : product.cost * u.factor,
  }))
  return [base, ...packs]
}

/**
 * หาสินค้า+หน่วยจากบาร์โค้ดที่ยิงเข้ามา — บาร์โค้ดข้างกล่องคนละตัวกับข้างซอง
 * ยิงกล่องแล้วต้องได้ราคากล่องเลย ไม่ใช่ราคาซอง
 */
export function findByBarcode<T extends { barcode: string | null; product_units?: ProductUnit[] | null }>(
  products: T[],
  code: string,
): { product: T; unit: ProductUnit | null } | null {
  // ไม่สนตัวพิมพ์เล็กใหญ่ — เครื่องยิงที่ติด Caps Lock ส่งตัวอักษรกลับด้านมา
  const q = code.trim().toLowerCase()
  if (!q) return null
  const same = (barcode: string | null) => !!barcode && barcode.trim().toLowerCase() === q
  const direct = products.find((p) => same(p.barcode))
  if (direct) return { product: direct, unit: null }
  for (const p of products) {
    const hit = unitsOf(p).find((u) => same(u.barcode))
    if (hit) return { product: p, unit: hit }
  }
  return null
}
