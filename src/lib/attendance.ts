// เวลาเข้างาน/ออกงานของพนักงาน — กดเองจากมือถือ ด้วย GPS (ดู supabase-migration-attendance.sql)
//
// ตัวเลขทั้งหมดในนี้เป็น "ข้อแนะนำ" ให้เจ้าของดูตอนทำเงินเดือน ไม่ได้หักเงินเอง
//
// กะ: เช้า 9–17 · บ่าย 12–20 · วันที่อีกคนหยุด/ลา คนที่มาอยู่ยาว 9–20
// วันออกบูธ (มีรอบใน booth_trips): คนไปบูธ 6–17 · คนเฝ้าร้าน 9–20
// สลับวันหยุด: ขาดวันทำงาน + มาทำวันหยุดประจำของตัวเองในสัปดาห์เดียวกัน (จ.–อา.) = จับคู่ให้เอง 1 ต่อ 1
// พนักงานเลือกกะเองตอนกดเข้างาน (สลับกะกันได้) ระบบเดาให้ก่อน แล้วติดธงถ้าข้อมูลไม่เข้ากัน

import { weekday } from '@/lib/payroll'

export type Shift = 'morning' | 'afternoon' | 'full' | 'booth'

export const SHIFTS: Record<Shift, { label: string; start: string; end: string }> = {
  morning: { label: 'กะเช้า', start: '09:00', end: '17:00' },
  afternoon: { label: 'กะบ่าย', start: '12:00', end: '20:00' },
  full: { label: 'ทั้งวัน', start: '09:00', end: '20:00' },
  booth: { label: 'ออกบูธ', start: '06:00', end: '17:00' },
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
  /** ทำงานวันออกบูธ */
  booth_staff?: boolean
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

/** สิ่งที่กำหนดว่าวันไหนใครต้องมา นอกจากวันหยุดประจำของแต่ละคน */
export interface WorkCalendar {
  leaves: ApprovedLeave[]
  closures: StoreClosure[]
  /** วันที่มีรอบออกบูธ */
  boothDates: string[]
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

/** ช่วงวันที่ต้องดึงมาคิดเดือนนี้ [start, end] — เผื่อหัวท้ายให้ครบสัปดาห์ เพราะสลับวันหยุดคร่อมเดือนได้ */
export function attendanceRange(month: string) {
  const start = `${month}-01`
  return { start: addDays(start, -6), end: addDays(start, 37) }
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

/** วันหยุดประจำสัปดาห์ของคนนี้ */
const isDayOff = (emp: AttendanceEmployee, date: string) => (emp.days_off ?? []).includes(weekday(date))

/** วันออกบูธใช้สองคน (คนไปบูธ + คนเฝ้าร้าน) — คนที่ตั้งให้ทำงานวันบูธต้องมาแม้ตรงวันหยุดประจำ (ได้ค่าทำงานวันหยุดในเงินบูธ) */
const boothDuty = (emp: AttendanceEmployee, date: string, cal: WorkCalendar) =>
  !!emp.booth_staff && cal.boothDates.includes(date)

/** วันนั้นคนนี้ไม่ต้องมาทำงาน (วันหยุดประจำ หรือลา หรือยังไม่เริ่ม/ออกไปแล้ว) */
export function isOff(emp: AttendanceEmployee, date: string, cal: WorkCalendar) {
  return !employed(emp, date) || onLeave(emp.id, date, cal.leaves) || (isDayOff(emp, date) && !boothDuty(emp, date, cal))
}

/** คนอื่นที่ต้องกดเข้างานหยุดหมดวันนั้น → คนที่มาต้องอยู่ทั้งวัน */
export function othersOff(empId: string, date: string, team: AttendanceEmployee[], cal: WorkCalendar) {
  return team.filter((e) => e.id !== empId).every((e) => isOff(e, date, cal))
}

/** กะที่ระบบเลือกไว้ให้ตอนกดเข้างาน — พนักงานเปลี่ยนเองได้ */
export function guessShift(nowIso: string, emp: AttendanceEmployee, date: string, team: AttendanceEmployee[], cal: WorkCalendar): Shift {
  // วันออกบูธ: คนไปบูธเข้า 6:00 คนเฝ้าร้านเข้า 9:00 — แบ่งที่ 7:30
  if (cal.boothDates.includes(date)) return bkkMinutes(nowIso) < hm('07:30') ? 'booth' : 'full'
  // มาทำวันหยุดของตัวเอง = สลับวันหยุดกับอีกคน → วันนี้อยู่คนเดียว
  if (isDayOff(emp, date) || othersOff(emp.id, date, team, cal)) return 'full'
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

// ---------- สลับวันหยุด ----------

/**
 * จับคู่สลับวันหยุดของคนคนหนึ่ง: วันที่ขาด ↔ วันหยุดประจำที่มาทำแทน ในสัปดาห์เดียวกัน (จ.–อา.)
 * คืน map สองทาง (วันที่ขาด → วันที่มาแทน และกลับกัน)
 *
 * วันหยุดที่ตรงวันออกบูธไม่เอามาแลก เพราะได้ค่าทำงานวันหยุดในเงินบูธไปแล้ว
 */
export function pairSwaps(
  emp: AttendanceEmployee,
  recs: Map<string, AttendanceRecord>, // วันที่ → บันทึกของคนนี้
  dates: string[],
  cal: WorkCalendar,
  today: string,
) {
  const weeks = new Map<string, { absent: string[]; extra: string[] }>()
  for (const date of dates) {
    if (date > today || !employed(emp, date) || closureOn(date, cal.closures) || onLeave(emp.id, date, cal.leaves)) continue
    const monday = addDays(date, -((weekday(date) + 6) % 7))
    const week = weeks.get(monday) ?? { absent: [], extra: [] }
    weeks.set(monday, week)
    const came = !!recs.get(date)?.clock_in_at
    if (isDayOff(emp, date)) {
      if (came && !boothDuty(emp, date, cal)) week.extra.push(date)
    } else if (!came && date < today) week.absent.push(date)
  }

  const pairs = new Map<string, string>()
  for (const { absent, extra } of weeks.values()) {
    // วันที่เจ้าของตรวจให้แล้วใช้สิทธิ์แลกก่อน — ไม่งั้นวันเดียวจะไปล้างธงให้วันขาดอื่นได้อีก
    const order = [...absent].sort((a, b) => Number(!!recs.get(b)?.excused) - Number(!!recs.get(a)?.excused) || a.localeCompare(b))
    order.slice(0, extra.length).forEach((d, i) => {
      pairs.set(d, extra[i])
      pairs.set(extra[i], d)
    })
  }
  return pairs
}

// ---------- สรุปรายเดือน ----------

export type DayStatus = 'worked' | 'off' | 'missing' | 'pending' | 'excused'

export interface DayRow {
  date: string
  status: DayStatus
  rec: AttendanceRecord | null
  /** ร้านปิด ลา วันหยุดประจำ หรือสลับวันหยุดกับวันอื่น */
  offReason: 'closed' | 'leave' | 'day-off' | 'swap' | null
  /** สลับกับวันไหน (ทั้งวันที่หยุดแทนและวันที่มาทำแทน) */
  swapWith: string | null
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
  /** ดึงมาทั้งช่วง attendanceRange(month) ไม่ใช่แค่ในเดือน */
  records: AttendanceRecord[],
  cal: WorkCalendar,
  today: string,
  /** วันแรกที่แต่ละคนเริ่มกด (ดู firstUseDates) */
  firstUse: Record<string, string>,
): EmployeeMonth<E>[] {
  const first = `${month}-01`
  const dates: string[] = []
  for (let d = first; d.slice(0, 7) === month && d <= today; d = addDays(d, 1)) dates.push(d)

  const byKey = new Map(records.map((r) => [`${r.employee_id}|${r.work_date}`, r]))

  const range = attendanceRange(month)
  const spanDates: string[] = []
  for (let d = range.start; d <= range.end; d = addDays(d, 1)) spanDates.push(d)
  const swaps = new Map(team.map((e) => {
    const mine = new Map(records.filter((r) => r.employee_id === e.id).map((r) => [r.work_date, r]))
    const from = firstUse[e.id]
    return [e.id, from ? pairSwaps(e, mine, spanDates.filter((d) => d >= from), cal, today) : new Map<string, string>()]
  }))

  return team.map((emp) => {
    const start = firstUse[emp.id]
    const days: DayRow[] = []

    for (const date of dates) {
      if (!start || date < start || !employed(emp, date)) continue
      const rec = byKey.get(`${emp.id}|${date}`) ?? null
      const boothDay = cal.boothDates.includes(date)
      const dayOff = isDayOff(emp, date) && !boothDuty(emp, date, cal)
      const leave = onLeave(emp.id, date, cal.leaves)
      const closure = closureOn(date, cal.closures)
      const swapWith = swaps.get(emp.id)?.get(date) ?? null
      const offReason = closure ? 'closed' : leave ? 'leave' : dayOff ? 'day-off' : swapWith ? 'swap' : null
      const closedReason = closure?.reason ?? null
      const flags: string[] = []

      if (rec?.excused) {
        days.push({ date, status: rec.clock_in_at ? 'worked' : 'excused', rec, offReason, swapWith, closedReason, late: 0, earlyOut: 0, flags })
        continue
      }

      if (!rec?.clock_in_at) {
        if (offReason) days.push({ date, status: 'off', rec, offReason, swapWith, closedReason, late: 0, earlyOut: 0, flags })
        else if (date < today) days.push({ date, status: 'missing', rec, offReason, swapWith, closedReason, late: 0, earlyOut: 0, flags: ['ไม่มีบันทึกเข้างาน'] })
        else days.push({ date, status: 'pending', rec, offReason, swapWith, closedReason, late: 0, earlyOut: 0, flags })
        continue
      }

      // ร้านปิดแต่มีคนเข้ามา (เช่นนับสต็อค) — ไม่มีกะให้เทียบ บอกแค่ว่ามา ไม่คิดสาย/ออกก่อน/กะชน
      if (closure) {
        flags.push('เข้างานวันที่ร้านปิด')
        if (!rec.clock_out_at && date < today) flags.push('ไม่ได้กดออกงาน')
        days.push({ date, status: 'worked', rec, offReason, swapWith, closedReason, late: 0, earlyOut: 0, flags })
        continue
      }

      const late = lateMinutes(rec)
      const earlyOut = earlyOutMinutes(rec)
      if (offReason === 'leave') flags.push('เข้างานวันที่ลา')
      else if (offReason === 'day-off' && !swapWith) flags.push('เข้างานวันหยุดประจำ (ยังไม่มีวันหยุดแทน)')
      if (!rec.clock_out_at && date < today) flags.push('ไม่ได้กดออกงาน')
      if (earlyOut) flags.push(`ออกก่อนเวลา ${earlyOut} นาที`)

      // เทียบกับเพื่อนร่วมกะในวันเดียวกัน
      const mates = team
        .filter((e) => e.id !== emp.id)
        .map((e) => byKey.get(`${e.id}|${date}`))
        .filter((r): r is AttendanceRecord => !!r?.clock_in_at)
      const shopMates = mates.filter((m) => m.shift !== 'booth')
      if (rec.shift === 'booth') {
        if (!boothDay) flags.push('กดออกบูธ แต่วันนี้ไม่มีรอบออกบูธ')
        if (mates.length > shopMates.length) flags.push('กดออกบูธทั้งคู่')
      } else if (shopMates.length > 0) {
        if (rec.shift === 'full' || shopMates.some((m) => m.shift === rec.shift || m.shift === 'full')) flags.push('กะชนกับอีกคน')
      } else if (rec.shift !== 'full') {
        const alone = team.every((e) => e.id === emp.id || isOff(e, date, cal) || swaps.get(e.id)?.has(date))
        if (mates.length > 0) flags.push('อีกคนไปบูธ ควรอยู่ทั้งวัน')
        else if (alone) flags.push('อีกคนหยุด ควรอยู่ทั้งวัน')
      }

      days.push({ date, status: 'worked', rec, offReason, swapWith, closedReason, late, earlyOut, flags })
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
