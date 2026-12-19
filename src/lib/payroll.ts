// เงินเดือนพนักงาน — ตรรกะคำนวณใช้ร่วมกันระหว่างหน้าจอกับสคริปต์
// สูตรตามชีต "LB Salary" ที่เจ้าของทำมือมาตลอด:
//   รวม  = เงินเดือน + เบี้ยขยัน + เงิน OT + เงินวันหยุด + OT วันหยุด + เงินออกบูธ + เพิ่มอื่นๆ − หักอื่นๆ
//   สุทธิ = รวม − ประกันสังคม − เบิกล่วงหน้า
// (DB คิด gross/net เป็น generated column สูตรเดียวกัน — แก้ที่หนึ่งต้องแก้อีกที่)

export interface Employee {
  id: string
  national_id: string | null
  full_name: string
  nickname: string | null
  base_salary: number
  diligence_default: number
  /** บาท/ชม. OT วันทำงาน — NULL = ตามกฎหมาย (ค่าจ้างต่อชั่วโมง × 1.5) */
  ot_rate: number | null
  /** บาท/วัน ทำงานวันหยุด — NULL = เงินเดือน ÷ 30 (+1 เท่าของค่าจ้างรายวัน) */
  holiday_rate: number | null
  /** บาท/ชม. OT ในวันหยุด — NULL = ค่าจ้างต่อชั่วโมง × 3 */
  holiday_ot_rate: number | null
  /** วันหยุดประจำสัปดาห์ 0 = อาทิตย์ … 6 = เสาร์ */
  days_off: number[]
  /** บัญชีล็อกอินของคนนี้ — ใช้ขอลา/ดูสลิปของตัวเองที่หน้า "ของฉัน" */
  profile_id?: string | null
  /** อีเมลบัญชีของคนนี้ (ตัวเล็ก) — ผูก profile_id ให้เองเมื่อมีบัญชีอีเมลนี้ */
  login_email?: string | null
  /** ขึ้นในใบสัญญาจ้าง */
  position?: string | null
  address?: string | null
  /** ทำงานวันออกบูธ 8 + OT (วันบูธทำงานสองคน: คนนึงไปบูธ คนนึงอยู่ร้าน) */
  booth_staff: boolean
  social_security: boolean
  social_security_rate: number
  leave_quota: number
  start_date: string | null
  /** วันสุดท้ายที่ทำงาน (ลาออก/เลิกจ้าง) */
  end_date?: string | null
  active: boolean
  sort_order: number
  note: string | null
}

export interface PayrollMonth {
  id: string
  period: string // YYYY-MM-01
  status: 'draft' | 'paid'
  paid_at: string | null
  note: string | null
}

export interface PayrollItem {
  id: string
  month_id: string
  employee_id: string
  base_salary: number
  diligence: number
  ot_hours: number
  ot_pay: number
  holiday_days: number
  holiday_pay: number
  holiday_ot_hours: number
  holiday_ot_pay: number
  booth_days: number
  booth_pay: number
  booth_detail: string | null
  other_income: number
  other_deduction: number
  leave_days: number
  social_security: number
  advance: number
  gross: number
  net: number
  note: string | null
  sort_order: number
}

export interface SalaryAdvance {
  id: string
  employee_id: string
  advance_date: string
  amount: number
  note: string | null
  created_at: string
}

/** ช่องที่แก้ได้ของแถวเงินเดือน (ไม่รวม gross/net ที่ DB คิดให้) */
export type PayrollItemFields = Pick<
  PayrollItem,
  | 'base_salary' | 'diligence' | 'ot_hours' | 'ot_pay' | 'holiday_days' | 'holiday_pay'
  | 'holiday_ot_hours' | 'holiday_ot_pay' | 'booth_days' | 'booth_pay' | 'booth_detail'
  | 'other_income' | 'other_deduction' | 'leave_days' | 'social_security' | 'advance' | 'note'
>

const r2 = (n: number) => Math.round(n * 100) / 100

// ── อัตราตาม พ.ร.บ.คุ้มครองแรงงาน (พนักงานรายเดือน) ──────────────────────────
// ค่าจ้างต่อชั่วโมง = เงินเดือน ÷ 30 ÷ 8
export const OT_MULTIPLIER = 1.5 // OT วันทำงานปกติ
export const HOLIDAY_OT_MULTIPLIER = 3 // OT ในวันหยุด
// ทำงานวันหยุดในเวลาปกติ = +1 เท่าของค่าจ้างรายวัน (เงินเดือน ÷ 30) — วันหยุดได้ค่าจ้างอยู่แล้ว

/** วันออกบูธทำงานสองคน (คนนึงไปบูธ คนนึงอยู่ร้าน) คนละ 8 + OT 3 ชม. (แก้ได้ตอนคิดเงินบูธ) */
export const BOOTH_OT_HOURS = 3

type RateFields = Pick<Employee, 'base_salary' | 'ot_rate' | 'holiday_rate' | 'holiday_ot_rate'>

/** ค่าจ้างต่อชั่วโมง ไม่ปัด (25,000 → 104.1666…) — ปัดตอนคูณเป็นเงินแล้วเท่านั้น */
export function hourlyWage(emp: Pick<Employee, 'base_salary'>) {
  return Number(emp.base_salary) / 30 / 8
}

/** บาท/ชม. OT วันทำงาน (ไม่ปัด) */
export function otRate(emp: RateFields) {
  return emp.ot_rate ?? hourlyWage(emp) * OT_MULTIPLIER
}

/** บาท/ชม. OT ในวันหยุด (ไม่ปัด) */
export function holidayOtRate(emp: RateFields) {
  return emp.holiday_ot_rate ?? hourlyWage(emp) * HOLIDAY_OT_MULTIPLIER
}

/** ค่าแรงวันหยุดต่อวัน — ไม่ได้ตั้งไว้ = เงินเดือน ÷ 30 (13,125 → 437.50 ตามชีต ต.ค. 69) */
export function holidayRate(emp: Pick<Employee, 'holiday_rate' | 'base_salary'>) {
  return emp.holiday_rate ?? Number(emp.base_salary) / 30
}

/** จำนวน × อัตรา ปัดเป็นสตางค์ (25,000 OT 10 ชม. = 1,562.50 ตามตัวอย่าง FlowAccount) */
export const payFor = (qty: number, rate: number) => r2(qty * rate)

const DAY_TH = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์']
export const DAY_SHORT_TH = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส']

/** [0] → 'หยุดทุกวันอาทิตย์' */
export function daysOffLabel(days: number[]) {
  if (!days.length) return 'ยังไม่ได้ตั้งวันหยุด'
  return 'หยุดทุกวัน' + [...days].sort().map((d) => DAY_TH[d]).join(', ')
}

/** วันในสัปดาห์ของ 'YYYY-MM-DD' (0 = อาทิตย์) — ไม่ขึ้นกับ timezone ของเครื่อง */
export function weekday(date: string) {
  return new Date(date + 'T00:00:00Z').getUTCDay()
}

/**
 * เงินออกบูธของพนักงานหนึ่งคน
 * ตรงวันทำงาน = OT × 1.5 · ตรงวันหยุดประจำสัปดาห์ = ค่าแรงวันหยุด (+1 เท่า) + OT × 3
 */
export function boothPay(emp: Employee, dates: string[], otHours = BOOTH_OT_HOURS) {
  let pay = 0
  const parts: string[] = []
  for (const date of [...dates].sort()) {
    const dayOff = (emp.days_off ?? []).includes(weekday(date))
    const amount = dayOff
      ? payFor(1, holidayRate(emp)) + payFor(otHours, holidayOtRate(emp))
      : payFor(otHours, otRate(emp))
    pay += amount
    const d = new Date(date + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })
    parts.push(`${d}${dayOff ? ' (วันหยุด)' : ''} ฿${baht(amount)}`)
  }
  return {
    days: dates.length,
    pay: r2(pay),
    detail: dates.length ? `วันออกบูธ 8+${otHours} ชม.: ${parts.join(' · ')}` : null,
  }
}

export function grossOf(f: Pick<PayrollItemFields, 'base_salary' | 'diligence' | 'ot_pay' | 'holiday_pay' | 'holiday_ot_pay' | 'booth_pay' | 'other_income' | 'other_deduction'>) {
  return r2(
    Number(f.base_salary) + Number(f.diligence) + Number(f.ot_pay) + Number(f.holiday_pay)
    + Number(f.holiday_ot_pay) + Number(f.booth_pay)
    + Number(f.other_income) - Number(f.other_deduction)
  )
}

export function netOf(f: PayrollItemFields) {
  return r2(grossOf(f) - Number(f.social_security) - Number(f.advance))
}

/** ประกันสังคม = % ของยอดรวม (ชีตคิด 5% ของ "รวม" ไม่ปัด เช่น 13,550 → 677.50) */
export function socialSecurityOf(emp: Pick<Employee, 'social_security' | 'social_security_rate'>, gross: number) {
  if (!emp.social_security) return 0
  return r2((gross * Number(emp.social_security_rate)) / 100)
}

/**
 * ค่าตั้งต้นของแถวตอนสร้างเดือนใหม่ — ดึงเงินเดือน/เบี้ยขยันจากโปรไฟล์พนักงาน
 * และยอดเบิกล่วงหน้าที่บันทึกไว้ในเดือนนั้น
 */
export function defaultItem(
  emp: Employee,
  advanceTotal: number,
  /** ค่าที่ดึงมาจากที่อื่น (วันลา/เงินบูธ/หมายเหตุ) — ใส่ก่อนคิดประกันสังคม ไม่งั้นประกันสังคมไม่นับเงินบูธ */
  extra: Partial<PayrollItemFields> = {},
): PayrollItemFields {
  const f: PayrollItemFields = {
    base_salary: Number(emp.base_salary),
    diligence: Number(emp.diligence_default),
    ot_hours: 0,
    ot_pay: 0,
    holiday_days: 0,
    holiday_pay: 0,
    holiday_ot_hours: 0,
    holiday_ot_pay: 0,
    booth_days: 0,
    booth_pay: 0,
    booth_detail: null,
    other_income: 0,
    other_deduction: 0,
    leave_days: 0,
    social_security: 0,
    advance: r2(advanceTotal),
    note: null,
    ...extra,
  }
  f.social_security = socialSecurityOf(emp, grossOf(f))
  return f
}

/** 'YYYY-MM-01' → ช่วงวันที่ของเดือนนั้น [start, end) ไว้กรอง advance_date */
export function monthRange(period: string) {
  const [y, m] = period.split('-').map(Number)
  const next = new Date(Date.UTC(y, m, 1))
  const end = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-01`
  return { start: period, end }
}

const MONTH_FULL_TH = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
]

/** '2026-12-01' → 'ธันวาคม 2569' */
export function periodLabel(period: string) {
  const [y, m] = period.split('-').map(Number)
  return `${MONTH_FULL_TH[m - 1]} ${y + 543}`
}

/** เงินบาทแบบชีต: จำนวนเต็มมีคอมมา ถ้ามีสตางค์ค่อยโชว์ทศนิยม */
export function baht(n: number) {
  const v = Number(n)
  return v.toLocaleString('th-TH', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })
}

/** ยอดที่จ่ายจริง — ชีตปัดเป็นบาทเต็ม (9,872.50 → 9,873) */
export function payout(net: number) {
  return Math.round(Number(net))
}
