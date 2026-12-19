// พนักงานลาออก / เลิกจ้าง — ยอดที่ระบบ "เสนอ" ให้ (เจ้าของแก้ได้ก่อนบันทึก)
// อิง พ.ร.บ.คุ้มครองแรงงาน: ค่าชดเชย ม.118 · บอกกล่าวล่วงหน้า ป.พ.พ. ม.582 / ม.17 · วันหยุดพักผ่อน ม.67
// เป็นค่าประมาณให้ตั้งต้น ไม่ใช่คำวินิจฉัยทางกฎหมาย

import { leaveYear, quotaFor, shortDate, type LeaveRecord, type LeaveType } from './leave'

export type SeparationKind = 'resign' | 'terminate'

export interface Separation {
  id: string
  employee_id: string
  kind: SeparationKind
  notice_date: string
  last_day: string
  reason: string | null
  serious_fault: boolean
  severance: number
  notice_pay: number
  unused_leave_days: number
  leave_pay: number
  other_pay: number
  note: string | null
  created_at: string
}

export const KIND_LABEL: Record<SeparationKind, string> = { resign: 'ลาออก', terminate: 'เลิกจ้าง' }

const pad = (n: number) => String(n).padStart(2, '0')
const toDate = (s: string) => new Date(s + 'T00:00:00Z')
const iso = (d: Date) => d.toISOString().slice(0, 10)

/** จำนวนวันจาก a ถึง b นับทั้งสองวัน */
export function daysInclusive(a: string, b: string) {
  return Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86400000) + 1
}

/** ปีเต็มที่ทำงานครบ ณ วันสุดท้าย (นับครบรอบวันเริ่มงาน — วันสุดท้ายคือวันก่อนครบรอบ = ยังไม่ครบ) */
export function fullYears(start: string, lastDay: string) {
  const [y1, m1, d1] = start.split('-').map(Number)
  // วันถัดจากวันสุดท้าย = วันที่พ้นสภาพ ครบรอบตรงวันนั้นถือว่าครบปี
  const after = toDate(lastDay)
  after.setUTCDate(after.getUTCDate() + 1)
  const [y2, m2, d2] = [after.getUTCFullYear(), after.getUTCMonth() + 1, after.getUTCDate()]
  // 29 ก.พ. ปีที่ไม่มี → ครบรอบ 28 ก.พ. (แบบเดียวกับ leaveYear)
  const lastOfMonth = new Date(Date.UTC(y2, m1, 0)).getUTCDate()
  const anniv = Math.min(d1, lastOfMonth)
  return y2 - y1 - (m2 < m1 || (m2 === m1 && d2 < anniv) ? 1 : 0)
}

/** ค่าชดเชยตามอายุงาน (มาตรา 118) → จำนวนวันค่าจ้าง */
export function severanceDays(start: string, lastDay: string) {
  if (daysInclusive(start, lastDay) < 120) return 0
  const y = fullYears(start, lastDay)
  if (y < 1) return 30
  if (y < 3) return 90
  if (y < 6) return 180
  if (y < 10) return 240
  if (y < 20) return 300
  return 400
}

export const SEVERANCE_TIERS = [
  ['ไม่ถึง 120 วัน', 0],
  ['120 วัน – ไม่ถึง 1 ปี', 30],
  ['1 – ไม่ถึง 3 ปี', 90],
  ['3 – ไม่ถึง 6 ปี', 180],
  ['6 – ไม่ถึง 10 ปี', 240],
  ['10 – ไม่ถึง 20 ปี', 300],
  ['20 ปีขึ้นไป', 400],
] as const

/** ค่าจ้างรายวันของคนรายเดือน = เงินเดือน ÷ 30 */
export const dailyWage = (salary: number) => Number(salary) / 30

const endOfMonth = (y: number, m: number) => `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`

/**
 * บอกกล่าวล่วงหน้า: ร้านจ่ายเงินเดือนทุกสิ้นเดือน — บอก ณ หรือก่อนวันจ่ายงวดนี้ มีผลวันจ่ายงวดถัดไป
 * บอกวันที่ 19 ธ.ค. → เลิกจ้างได้เร็วสุดสิ้น ม.ค.
 */
export function earliestEndByNotice(noticeDate: string) {
  const [y, m] = noticeDate.split('-').map(Number)
  return m === 12 ? endOfMonth(y + 1, 1) : endOfMonth(y, m + 1)
}

/** ค่าจ้างแทนการบอกกล่าวล่วงหน้า: ให้ออกก่อนกำหนด → จ่ายวันที่ขาด × ค่าจ้างรายวัน */
export function noticeShortDays(noticeDate: string, lastDay: string) {
  const required = earliestEndByNotice(noticeDate)
  return lastDay >= required ? 0 : daysInclusive(lastDay, required) - 1
}

/** ประเภทวันลาพักผ่อนประจำปี (ชื่อขึ้นต้นด้วย "ลาพัก") */
export const isAnnualLeave = (t: Pick<LeaveType, 'name'>) => t.name.startsWith('ลาพัก')

/**
 * วันลาพักผ่อนที่ยังไม่ได้ใช้ในรอบที่วันสุดท้ายตกอยู่ — คิด "ตามส่วน" ของรอบที่ทำงานไป
 * ปัดลงทีละครึ่งวัน
 */
export function unusedAnnualLeave(
  start: string | null,
  lastDay: string,
  types: LeaveType[],
  approved: LeaveRecord[],
  employeeId: string,
) {
  const type = types.find((t) => t.active && isAnnualLeave(t))
  if (!type) return { days: 0, detail: 'ไม่มีประเภทลาพักผ่อน' }
  const range = leaveYear(start, lastDay)
  const quota = quotaFor(type, start, range)
  const cycle = daysInclusive(range.start, range.end) - 1
  const worked = daysInclusive(range.start, lastDay)
  const entitled = Math.floor(((quota * worked) / cycle) * 2) / 2
  const used = approved
    .filter((r) => r.employee_id === employeeId && r.leave_type_id === type.id && r.leave_date >= range.start && r.leave_date <= lastDay)
    .reduce((s, r) => s + Number(r.days), 0)
  const days = Math.max(0, entitled - used)
  return {
    days,
    detail: `${type.name}รอบนี้ ${quota} วัน × ทำงาน ${worked}/${cycle} วัน = ${entitled} วัน − ใช้ไป ${used} = ${days} วัน`,
  }
}

const money = (n: number) => Math.round(n * 100) / 100

/** ยอดที่ระบบเสนอ + คำอธิบายที่มา */
export function suggestSeparation(input: {
  kind: SeparationKind
  seriousFault: boolean
  salary: number
  start: string | null
  noticeDate: string
  lastDay: string
  leaveTypes: LeaveType[]
  approvedLeave: LeaveRecord[]
  employeeId: string
}) {
  const daily = dailyWage(input.salary)
  const why: Record<'severance' | 'notice' | 'leave', string> = { severance: '', notice: '', leave: '' }
  let severance = 0
  let noticePay = 0
  let leaveDays = 0

  if (input.kind === 'resign') {
    why.severance = 'ลาออกเอง ไม่มีค่าชดเชย'
    why.notice = 'ลาออกเอง ร้านไม่ต้องจ่ายค่าบอกกล่าวล่วงหน้า'
    why.leave = 'ลาออกเอง — วันลาพักผ่อนไม่สะสมข้ามปี จึงไม่มีที่ต้องจ่าย'
  } else if (input.seriousFault) {
    why.severance = 'เลิกจ้างเพราะทำผิดร้ายแรง (ต้องเขียนเหตุผลในหนังสือ) — ไม่จ่ายค่าชดเชย'
    why.notice = 'ทำผิดร้ายแรง — ไม่ต้องบอกกล่าวล่วงหน้า'
    why.leave = 'ทำผิดร้ายแรง — ไม่ต้องจ่ายวันลาพักผ่อนที่เหลือ'
  } else {
    if (!input.start) {
      why.severance = 'ยังไม่ได้ใส่วันเริ่มงาน คำนวณอายุงานไม่ได้'
    } else {
      const d = severanceDays(input.start, input.lastDay)
      const y = fullYears(input.start, input.lastDay)
      severance = money(d * daily)
      why.severance = `อายุงาน ${daysInclusive(input.start, input.lastDay)} วัน (ครบ ${y} ปี) → ค่าจ้าง ${d} วัน × ${money(daily)} บาท`
    }
    const short = noticeShortDays(input.noticeDate, input.lastDay)
    noticePay = money(short * daily)
    why.notice = short
      ? `แจ้ง ${shortDate(input.noticeDate)} ต้องให้ทำงานถึง ${shortDate(earliestEndByNotice(input.noticeDate))} — ขาด ${short} วัน × ${money(daily)} บาท`
      : 'แจ้งล่วงหน้าครบ 1 งวดเงินเดือนแล้ว'
    const leave = unusedAnnualLeave(input.start, input.lastDay, input.leaveTypes, input.approvedLeave, input.employeeId)
    leaveDays = leave.days
    why.leave = `${leave.detail} × ${money(daily)} บาท`
  }

  return { severance, noticePay, leaveDays, leavePay: money(leaveDays * daily), why }
}

/** วันที่ต้องจ่ายเงินที่ค้างให้ครบ: ภายใน 3 วันนับจากวันที่ออก */
export function payDeadline(lastDay: string) {
  const d = toDate(lastDay)
  d.setUTCDate(d.getUTCDate() + 3)
  return iso(d)
}

/** ยังทำงานอยู่ ณ วันนั้นไหม (ยังไม่เลยวันสุดท้าย) */
export const stillWorking = (e: { active: boolean; end_date?: string | null }, today: string) =>
  e.active || (!!e.end_date && e.end_date >= today)
