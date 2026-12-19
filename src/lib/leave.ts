// วันลาพนักงาน — รอบปีนับจากวันเริ่มงาน (ครบรอบ = รีเซต) ไม่มีวันเริ่มงาน = ปีปฏิทิน

export interface LeaveType {
  id: string
  name: string
  days_per_year: number
  /** สิทธิ์ในปีแรกของการทำงาน (null = เท่ากับ days_per_year) เช่น ลาพักร้อนปีแรก = 0 */
  first_year_days?: number | null
  sort_order: number
  active: boolean
}

export interface LeaveRecord {
  id: string
  employee_id: string
  leave_type_id: string
  leave_date: string // YYYY-MM-DD
  days: number
  note: string | null
  created_at: string
}

/** แถวของ leave_records ที่มีสถานะ — pending = พนักงานขอมา รอเจ้าของ */
export interface LeaveRequest extends LeaveRecord {
  status?: 'pending' | 'approved' | 'rejected'
  created_by?: string | null
}

const pad = (n: number) => String(n).padStart(2, '0')

/** วันครบรอบในปี y — เริ่มงาน 29 ก.พ. ปีที่ไม่มี 29 ใช้ 28 ก.พ. */
function anniversary(startDate: string, y: number) {
  const [, m, d] = startDate.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${y}-${pad(m)}-${pad(Math.min(d, last))}`
}

/**
 * รอบวันลาที่ `date` ตกอยู่ → { start, end } แบบ [start, end) เป็น 'YYYY-MM-DD'
 * เริ่มงาน 15 ต.ค. 2568 → วันที่ 20 ธ.ค. 2569 อยู่ในรอบ 15 ต.ค. 2569 – 14 ต.ค. 2570
 */
export function leaveYear(startDate: string | null, date: string) {
  const y = Number(date.slice(0, 4))
  if (!startDate) return { start: `${y}-01-01`, end: `${y + 1}-01-01` }
  const thisYear = anniversary(startDate, y)
  return date >= thisYear
    ? { start: thisYear, end: anniversary(startDate, y + 1) }
    : { start: anniversary(startDate, y - 1), end: thisYear }
}

/** รอบนี้เป็นปีแรกของการทำงานไหม (ไม่มีวันเริ่มงาน = ไม่รู้ → ถือว่าไม่ใช่) */
export function isFirstLeaveYear(startDate: string | null, range: { start: string }) {
  return !!startDate && range.start <= startDate
}

/** สิทธิ์ของประเภทนี้ในรอบนั้น — ปีแรกใช้ first_year_days ถ้าตั้งไว้ */
export function quotaFor(
  type: { days_per_year: number; first_year_days?: number | null },
  startDate: string | null,
  range: { start: string },
) {
  if (type.first_year_days != null && isFirstLeaveYear(startDate, range)) return Number(type.first_year_days)
  return Number(type.days_per_year)
}

/** วันลาที่ใช้ไปในรอบนั้น แยกตามประเภท */
export function usedByType(records: LeaveRecord[], employeeId: string, range: { start: string; end: string }) {
  const map = new Map<string, number>()
  for (const r of records) {
    if (r.employee_id === employeeId && r.leave_date >= range.start && r.leave_date < range.end) {
      map.set(r.leave_type_id, (map.get(r.leave_type_id) ?? 0) + Number(r.days))
    }
  }
  return map
}

/** วันสุดท้ายของรอบ (end เป็นปลายเปิด) */
export function lastDay(end: string) {
  const d = new Date(end + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

/** '2026-10-15' → '15 ต.ค. 69' */
export function shortDate(date: string) {
  return new Date(date + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })
}

/** อายุงาน เช่น "1 ปี 2 เดือน" */
export function serviceLength(startDate: string, today: string) {
  const [y1, m1, d1] = startDate.split('-').map(Number)
  const [y2, m2, d2] = today.split('-').map(Number)
  let months = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0)
  if (months < 0) return 'ยังไม่เริ่มงาน'
  const years = Math.floor(months / 12)
  months %= 12
  if (!years && !months) return 'ไม่ถึงเดือน'
  return [years && `${years} ปี`, months && `${months} เดือน`].filter(Boolean).join(' ')
}

/** สรุปการลาเป็นข้อความแบบในชีต: "ลาป่วย 4, 5 · ลากิจ 12" (วันที่ของเดือนนั้น) */
export function leaveNote(records: LeaveRecord[], types: LeaveType[]) {
  const byType = new Map<string, string[]>()
  for (const r of [...records].sort((a, b) => a.leave_date.localeCompare(b.leave_date))) {
    const day = String(Number(r.leave_date.slice(8, 10)))
    const label = Number(r.days) === 1 ? day : `${day} (${Number(r.days)} วัน)`
    byType.set(r.leave_type_id, [...(byType.get(r.leave_type_id) ?? []), label])
  }
  return [...byType.entries()]
    .map(([id, days]) => `${types.find((t) => t.id === id)?.name ?? 'ลา'} ${days.join(', ')}`)
    .join(' · ')
}
