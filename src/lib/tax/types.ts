// ภาษีร้าน (เดิมคือแอป petshop-tax) — ชนิดข้อมูลและค่าคงที่
// ไฟล์นี้ต้องไม่มี 'use client' — server component อ่านค่าคงที่จากไฟล์ client จะได้ proxy ไม่ใช่ค่าจริง

export type TaxTransactionType = 'income' | 'expense'
export type TaxTransactionSource = 'manual' | 'telegram'
// 'duplicate' = บอทบันทึกแล้วแต่ยอด+วันที่ชนกับรายการเดิม พักไว้ให้เจ้าของตัดสินก่อน ยังไม่นับเป็นรายจ่าย
export type TaxTransactionStatus = 'pending' | 'confirmed' | 'duplicate'

export interface TaxTransaction {
  id: string
  type: TaxTransactionType
  amount: number
  /** ชื่อตามที่อ่านได้จากหน้าเอกสาร — อาจไม่ตรงซัพพลายเออร์ (เช่น ซิลลิค ฟาร์มา ส่งของแทน BI/Elanco) */
  vendor: string | null
  supplier_id: string | null
  supplier: { id: string; name: string } | null
  transaction_date: string
  category: string | null
  description: string | null
  receipt_image_url: string | null
  source: TaxTransactionSource
  status: TaxTransactionStatus
  ai_raw: Record<string, unknown> | null
  telegram_message_id: number | null
  duplicate_of: string | null
  created_at: string
  confirmed_at: string | null
}

/** คอลัมน์ที่หน้าเว็บใช้ (ไม่ดึง items/ai_raw ที่ใหญ่และไม่ได้แสดงแล้ว) */
export const TAX_TX_COLUMNS =
  'id, type, amount, vendor, supplier_id, supplier:suppliers(id, name), transaction_date, category, description, receipt_image_url, source, status, telegram_message_id, duplicate_of, created_at, confirmed_at'

export interface TaxSettings {
  id: number
  deduction_method: 'flat60' | 'actual'
  personal_allowance: number
  other_deductions: number
  updated_at: string
}

// ยอดขายรายเดือน: 4 ช่องแรก (เงินที่ร้านรับเอง) ดึงจาก POS ตั้งแต่ POS_SALES_FROM
// Shopee/Lazada กรอกเองเสมอจากเอกสารของแพลตฟอร์ม (มีค่าธรรมเนียม ยอดไม่เท่าบิลใน POS)
export const PAYMENT_METHODS = [
  { key: 'cash_amount', label: 'เงินสด', pos: true },
  { key: 'transfer_amount', label: 'เงินโอน', pos: true },
  { key: 'qr_amount', label: 'คิวอาร์/พร้อมเพย์', pos: true },
  { key: 'credit_amount', label: 'บัตรเครดิต', pos: true },
  { key: 'shopee_amount', label: 'Shopee', pos: false },
  { key: 'lazada_amount', label: 'Lazada', pos: false },
] as const

export type PaymentMethodKey = (typeof PAYMENT_METHODS)[number]['key']

/** เดือนแรกที่ POS มีบิลทั้งเดือน (เปิดบิลแรก 11 ต.ค. 2026 — ต.ค. ยังต้องรวมยอดระบบเก่า จึงกรอกเอง) */
export const POS_SALES_FROM = { year: 2026, month: 11 }

export function monthFromPos(year: number, month: number) {
  return year > POS_SALES_FROM.year || (year === POS_SALES_FROM.year && month >= POS_SALES_FROM.month)
}

export type MonthlyIncome = {
  year: number
  month: number
  /** true = 4 ช่องแรกมาจาก POS แก้ในหน้านี้ไม่ได้ */
  fromPos: boolean
  /** เงินคืนลูกค้า (สด/โอน) จากการคืนของใน POS — หักออกจากยอดเดือนนั้น */
  refund: number
} & Record<PaymentMethodKey, number>

export function monthlyIncomeTotal(m: MonthlyIncome) {
  return PAYMENT_METHODS.reduce((s, pm) => s + Number(m[pm.key]), 0) - m.refund
}

/** เงินเดือนจากหน้าเงินเดือนของ POS (ยอดรวมก่อนหัก ประกันสังคม/เบิกล่วงหน้า) */
export interface MonthlySalary {
  year: number
  month: number
  amount: number
  /** null = เดือนนั้นยังไม่ได้ทำเงินเดือนใน POS */
  status: 'draft' | 'paid' | null
}

/** ชื่อที่แสดง: ซัพพลายเออร์ที่ผูกไว้ ไม่งั้นชื่อที่อ่านจากเอกสาร */
export function displayVendor(t: Pick<TaxTransaction, 'vendor' | 'supplier'>) {
  return t.supplier?.name ?? t.vendor ?? null
}

export interface SupplierOption {
  id: string
  name: string
}

/**
 * แถวในหน้าแยกตามบริษัท — key: `s:<supplier id>` = ผูกแล้ว, `v:<ชื่อในเอกสาร>` = ยังไม่ผูก
 * (รวมยอดตามซัพพลายเออร์ ชื่อที่ AI อ่านมาต่างกันจะไม่แตกเป็นหลายบรรทัดอีก)
 */
export interface VendorSummary {
  key: string
  vendor: string
  linked: boolean
  total: number
  count: number
}

export function vendorFilterHref(key: string) {
  return key.startsWith('s:') ? `supplier=${encodeURIComponent(key.slice(2))}` : `vendor=${encodeURIComponent(key.slice(2))}`
}

export const EXPENSE_CATEGORIES = [
  'สต๊อกสินค้า/อาหารสัตว์',
  'ค่าเช่าร้าน',
  'ค่าน้ำค่าไฟ',
  'เงินเดือนพนักงาน',
  'ค่าขนส่ง/logistics',
  'ค่าการตลาด/โฆษณา',
  'ค่าอุปกรณ์/ซ่อมแซม',
  'อื่นๆ',
] as const

export const INCOME_CATEGORIES = [
  'ขายสินค้า',
  'ค่าบริการ (อาบน้ำ/ตัดขน/ฝากเลี้ยง)',
  'อื่นๆ',
] as const

export const NO_VENDOR = '(ไม่ระบุบริษัท)'

export const MONTH_NAMES = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
]

export function formatBaht(n: number, decimals: 0 | 2 = 0) {
  return Number(n).toLocaleString('th-TH', { minimumFractionDigits: decimals, maximumFractionDigits: 2 })
}

/** วันที่เอกสารที่ดูผิดปกติ — ปี พ.ศ. ที่ไม่ได้แปลง / อนาคต / เก่าเกินไป ต้องให้คนตรวจก่อนยืนยัน */
export function suspiciousDate(isoDate: string, reference = new Date()): string | null {
  const d = new Date(`${isoDate}T00:00:00+07:00`)
  if (Number.isNaN(d.getTime())) return 'อ่านวันที่ไม่ออก'
  const year = d.getFullYear()
  if (year > 2400) return `ปี ${year} น่าจะเป็นปี พ.ศ. ที่ยังไม่ได้แปลงเป็น ค.ศ.`
  const days = (d.getTime() - reference.getTime()) / 86_400_000
  if (days > 7) return 'วันที่อยู่ในอนาคต'
  if (days < -400) return 'วันที่เก่ากว่า 1 ปี'
  return null
}
