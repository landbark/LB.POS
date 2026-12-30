// เวลาเข้างาน/ออกงานของพนักงาน — กดเองจากมือถือ ด้วย GPS (ดู supabase-migration-attendance.sql)
//
// ตัวเลขทั้งหมดในนี้เป็น "ข้อแนะนำ" ให้เจ้าของดูตอนทำเงินเดือน ไม่ได้หักเงินเอง
//
// กะ: เช้า 9–17 · บ่าย 12–20 · วันที่อีกคนหยุด/ลา คนที่มาอยู่ยาว 9–20
// พนักงานเลือกกะเองตอนกดเข้างาน (สลับกะกันได้) ระบบเดาให้ก่อน แล้วติดธงถ้าข้อมูลไม่เข้ากัน

import { weekday } from '@/lib/payroll'

export type Shift = 'morning' | 'afternoon' | 'full'

export const SHIFTS: Record<Shift, { label: string; start: string; end: string }> = {
  morning: { label: 'กะเช้า', start: '09:00', end: '17:00' },
  afternoon: { label: 'กะบ่าย', start: '12:00', end: '20:00' },
  full: { label: 'ทั้งวัน', start: '09:00', end: '20:00' },
}

/** เข้างานเกินเวลาเริ่มกะกี่นาทีถึงนับว่าสาย (เกิน 20 = สาย, 20 พอดียังไม่สาย) */
export const LATE_GRACE_MIN = 20
/** ออกก่อนเวลาเลิกกะเกินกี่นาทีถึงติดธง */
export const EARLY_OUT_MIN = 10
export const DEFAULT_RADIUS_M = 150

export interface AttendanceRecord {
  id: string
  employee_id: string
  work_date: string
  shift: Shift
  clock_in_at: string | null
  clock_in_distance: number | null
  clock_in_accuracy: number | null
  clock_out_at: string | null
  clock_out_distance: number | null
  clock_out_accuracy: number | null
  note: string | null
  excused: boolean
  edited_at: string | null
}

export const ATTENDANCE_COLS =
  'id, employee_id, work_date, shift, clock_in_at, clock_in_distance, clock_in_accuracy, clock_out_at, clock_out_distance, clock_out_accuracy, note, excused, edited_at'

/** พนักงานเท่าที่ต้องใช้คิดวันทำงาน */
export interface AttendanceEmployee {
  id: string
  nickname: string | null
  full_name: string
  days_off: number[]
  start_date: string | null
  end_date?: string | null
  active: boolean
}

/** วันลาที่อนุมัติแล้ว */
export interface ApprovedLeave {
  employee_id: string
  leave_date: string
  days: number
}

/** ช่วงวันที่ร้านปิดทั้งร้าน (store_closures) — รวมวันแรกและวันสุดท้าย */
export interface StoreClosure {
  id: string
  start_date: string
  end_date: string
  reason: string | null
}

export const CLOSURE_COLS = 'id, start_date, end_date, reason'

// ---------- เวลา/ระยะ ----------

const hm = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

/** นาทีนับจากเที่ยงคืนตามเวลาไทย */
export function bkkMinutes(iso: string) {
  const t = new Date(new Date(iso).getTime() + 7 * 3600_000)
  return t.getUTCHours() * 60 + t.getUTCMinutes()
}

/** '08:57' ตามเวลาไทย */
export function bkkTime(iso: string) {
  return new Date(iso).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' })
}

/** ระยะระหว่างสองพิกัด (เมตร) */
export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371000
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(lat2 - lat1)
  const dLng = rad(lng2 - lng1)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}

function addDays(date: string, n: number) {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

// ---------- วันทำงาน ----------

/** วันนั้นคนนี้ลา (อนุมัติแล้ว) — ใบลาหลายวันนับต่อจากวันที่ลา */
export function onLeave(empId: string, date: string, leaves: ApprovedLeave[]) {
  return leaves.some((l) => {
    if (l.employee_id !== empId) return false
    const last = addDays(l.leave_date, Math.max(1, Math.ceil(Number(l.days))) - 1)
    return date >= l.leave_date && date <= last
  })
}

/** ร้านปิดวันนั้นไหม — คืนช่วงที่ปิด (ไว้โชว์เหตุผล) */
export function closureOn(date: string, closures: StoreClosure[]) {
  return closures.find((c) => date >= c.start_date && date <= c.end_date) ?? null
}

/** ยังเป็นพนักงานอยู่วันนั้นไหม */
function employed(emp: AttendanceEmployee, date: string) {
  if (emp.start_date && date < emp.start_date) return false
  if (emp.end_date && date > emp.end_date) return false
  return true
}

/** วันนั้นคนนี้ไม่ต้องมาทำงาน (วันหยุดประจำ หรือลา หรือยังไม่เริ่ม/ออกไปแล้ว) */
export function isOff(emp: AttendanceEmployee, date: string, leaves: ApprovedLeave[]) {
  return !employed(emp, date) || (emp.days_off ?? []).includes(weekday(date)) || onLeave(emp.id, date, leaves)
}

/** คนอื่นที่ต้องกดเข้างานหยุดหมดวันนั้น → คนที่มาต้องอยู่ทั้งวัน */
export function othersOff(empId: string, date: string, team: AttendanceEmployee[], leaves: ApprovedLeave[]) {
  return team.filter((e) => e.id !== empId).every((e) => isOff(e, date, leaves))
}

/** กะที่ระบบเลือกไว้ให้ตอนกดเข้างาน — พนักงานเปลี่ยนเองได้ */
export function guessShift(nowIso: string, aloneToday: boolean): Shift {
  if (aloneToday) return 'full'
  // ใกล้ 9:00 หรือ 12:00 มากกว่ากัน — แบ่งที่ 10:30
  return bkkMinutes(nowIso) < hm('10:30') ? 'morning' : 'afternoon'
}

/** มาสายกี่นาที (นับจากเวลาเริ่มกะ) · 0 = ไม่สาย ตามเกณฑ์ LATE_GRACE_MIN */
export function lateMinutes(rec: Pick<AttendanceRecord, 'shift' | 'clock_in_at' | 'excused'>) {
  if (!rec.clock_in_at || rec.excused) return 0
  const over = bkkMinutes(rec.clock_in_at) - hm(SHIFTS[rec.shift].start)
  return over > LATE_GRACE_MIN ? over : 0
}

/** ออกก่อนเวลาเลิกกะกี่นาที · 0 = ไม่ก่อน (หรือยังไม่ออก) */
export function earlyOutMinutes(rec: Pick<AttendanceRecord, 'shift' | 'clock_out_at' | 'excused'>) {
  if (!rec.clock_out_at || rec.excused) return 0
  const early = hm(SHIFTS[rec.shift].end) - bkkMinutes(rec.clock_out_at)
  return early > EARLY_OUT_MIN ? early : 0
}

// ---------- สรุปรายเดือน ----------

export type DayStatus = 'worked' | 'off' | 'missing' | 'pending' | 'excused'

export interface DayRow {
  date: string
  status: DayStatus
  rec: AttendanceRecord | null
  /** ร้านปิด ลา หรือวันหยุดประจำ */
  offReason: 'closed' | 'leave' | 'day-off' | null
  /** ร้านปิดเพราะอะไร (เฉพาะ offReason = closed) */
  closedReason: string | null
  late: number
  earlyOut: number
  flags: string[]
}

export interface EmployeeMonth<E extends AttendanceEmployee = AttendanceEmployee> {
  emp: E
  days: DayRow[]
  workedDays: number
  lateDays: number
  lateTotal: number
  flagCount: number
}

/**
 * สรุปเดือนของทุกคนที่ต้องกดเข้างาน
 *
 * นับตั้งแต่วันแรกที่คนนั้นเริ่มกด — วันก่อนเปิดใช้ระบบไม่ถือว่าขาด
 * วันนี้ยังไม่ติดธงว่า "ไม่มีบันทึก" (ยังไม่จบวัน)
 */
export function summarizeMonth<E extends AttendanceEmployee>(
  month: string, // 'YYYY-MM'
  team: E[],
  records: AttendanceRecord[],
  leaves: ApprovedLeave[],
  today: string,
  /** วันแรกที่แต่ละคนเริ่มกด (ดู firstUseDates) */
  firstUse: Record<string, string>,
  closures: StoreClosure[],
): EmployeeMonth<E>[] {
  const first = `${month}-01`
  const dates: string[] = []
  for (let d = first; d.slice(0, 7) === month && d <= today; d = addDays(d, 1)) dates.push(d)

  const byKey = new Map(records.map((r) => [`${r.employee_id}|${r.work_date}`, r]))

  return team.map((emp) => {
    const start = firstUse[emp.id]
    const days: DayRow[] = []

    for (const date of dates) {
      if (!start || date < start || !employed(emp, date)) continue
      const rec = byKey.get(`${emp.id}|${date}`) ?? null
      const dayOff = (emp.days_off ?? []).includes(weekday(date))
      const leave = onLeave(emp.id, date, leaves)
      const closure = closureOn(date, closures)
      const offReason = closure ? 'closed' : leave ? 'leave' : dayOff ? 'day-off' : null
      const closedReason = closure?.reason ?? null
      const flags: string[] = []

      if (rec?.excused) {
        days.push({ date, status: rec.clock_in_at ? 'worked' : 'excused', rec, offReason, closedReason, late: 0, earlyOut: 0, flags })
        continue
      }

      if (!rec?.clock_in_at) {
        if (offReason) days.push({ date, status: 'off', rec, offReason, closedReason, late: 0, earlyOut: 0, flags })
        else if (date < today) days.push({ date, status: 'missing', rec, offReason, closedReason, late: 0, earlyOut: 0, flags: ['ไม่มีบันทึกเข้างาน'] })
        else days.push({ date, status: 'pending', rec, offReason, closedReason, late: 0, earlyOut: 0, flags })
        continue
      }

      // ร้านปิดแต่มีคนเข้ามา (เช่นนับสต็อค) — ไม่มีกะให้เทียบ บอกแค่ว่ามา ไม่คิดสาย/ออกก่อน/กะชน
      if (closure) {
        flags.push('เข้างานวันที่ร้านปิด')
        if (!rec.clock_out_at && date < today) flags.push('ไม่ได้กดออกงาน')
        days.push({ date, status: 'worked', rec, offReason, closedReason, late: 0, earlyOut: 0, flags })
        continue
      }

      const late = lateMinutes(rec)
      const earlyOut = earlyOutMinutes(rec)
      if (offReason) flags.push(offReason === 'leave' ? 'เข้างานวันที่ลา' : 'เข้างานวันหยุดประจำ (แลกวันหยุด?)')
      if (!rec.clock_out_at && date < today) flags.push('ไม่ได้กดออกงาน')
      if (earlyOut) flags.push(`ออกก่อนเวลา ${earlyOut} นาที`)

      // เทียบกับเพื่อนร่วมกะในวันเดียวกัน
      const mates = team
        .filter((e) => e.id !== emp.id)
        .map((e) => byKey.get(`${e.id}|${date}`))
        .filter((r): r is AttendanceRecord => !!r?.clock_in_at)
      if (mates.length === 0) {
        if (rec.shift !== 'full' && othersOff(emp.id, date, team, leaves)) flags.push('อีกคนหยุด ควรอยู่ทั้งวัน')
      } else if (rec.shift === 'full' || mates.some((m) => m.shift === rec.shift || m.shift === 'full')) {
        flags.push('กะชนกับอีกคน')
      }

      days.push({ date, status: 'worked', rec, offReason, closedReason, late, earlyOut, flags })
    }

    const worked = days.filter((d) => d.status === 'worked')
    const lateRows = worked.filter((d) => d.late > 0)
    return {
      emp,
      days,
      workedDays: worked.length,
      lateDays: lateRows.length,
      lateTotal: lateRows.reduce((s, d) => s + d.late, 0),
      flagCount: days.reduce((s, d) => s + d.flags.length, 0),
    }
  })
}

interface Queryable {
  from(table: string): {
    select(cols: string): {
      eq(col: string, v: string): {
        order(col: string, o: { ascending: boolean }): {
          limit(n: number): PromiseLike<{ data: { work_date: string }[] | null }>
        }
      }
    }
  }
}

/** วันแรกที่แต่ละคนเริ่มกดเข้างาน — วันก่อนหน้านั้นไม่นับว่าขาด */
export async function firstUseDates(db: Queryable, employeeIds: string[]) {
  const out: Record<string, string> = {}
  await Promise.all(
    employeeIds.map(async (id) => {
      const { data } = await db.from('attendance').select('work_date').eq('employee_id', id).order('work_date', { ascending: true }).limit(1)
      if (data?.[0]) out[id] = data[0].work_date
    }),
  )
  return out
}
