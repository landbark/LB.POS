// เงินเดือนพนักงาน — ตรรกะคำนวณใช้ร่วมกันระหว่างหน้าจอกับสคริปต์
// สูตรตามชีต "LB Salary" ที่เจ้าของทำมือมาตลอด:
//   รวม  = เงินเดือน + เบี้ยขยัน + เงิน OT + เงินวันหยุด + เพิ่มอื่นๆ − หักอื่นๆ
//   สุทธิ = รวม − ประกันสังคม − เบิกล่วงหน้า
// (DB คิด gross/net เป็น generated column สูตรเดียวกัน — แก้ที่หนึ่งต้องแก้อีกที่)

export interface Employee {
  id: string
  national_id: string | null
  full_name: string
  nickname: string | null
  base_salary: number
  diligence_default: number
  ot_rate: number
  holiday_rate: number | null
  social_security: boolean
  social_security_rate: number
  leave_quota: number
  start_date: string | null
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
  | 'other_income' | 'other_deduction' | 'leave_days' | 'social_security' | 'advance' | 'note'
>

const r2 = (n: number) => Math.round(n * 100) / 100

/** ค่าแรงวันหยุดต่อวัน — ไม่ได้ตั้งไว้ = เงินเดือน ÷ 30 (13,125 → 437.50 ตามชีต ต.ค. 69) */
export function holidayRate(emp: Pick<Employee, 'holiday_rate' | 'base_salary'>) {
  return emp.holiday_rate ?? r2(Number(emp.base_salary) / 30)
}

export function grossOf(f: Pick<PayrollItemFields, 'base_salary' | 'diligence' | 'ot_pay' | 'holiday_pay' | 'other_income' | 'other_deduction'>) {
  return r2(
    Number(f.base_salary) + Number(f.diligence) + Number(f.ot_pay) + Number(f.holiday_pay)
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
export function defaultItem(emp: Employee, advanceTotal: number): PayrollItemFields {
  const f: PayrollItemFields = {
    base_salary: Number(emp.base_salary),
    diligence: Number(emp.diligence_default),
    ot_hours: 0,
    ot_pay: 0,
    holiday_days: 0,
    holiday_pay: 0,
    other_income: 0,
    other_deduction: 0,
    leave_days: 0,
    social_security: 0,
    advance: r2(advanceTotal),
    note: null,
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
