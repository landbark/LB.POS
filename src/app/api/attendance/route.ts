import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getStaff } from '@/lib/require-staff'
import { myEmployee } from '@/lib/my-employee'
import { thaiToday } from '@/lib/thaiDate'
import {
  ATTENDANCE_COLS, CLOSURE_COLS, DEFAULT_RADIUS_M, SHIFTS, attendanceRange, closureOn, distanceM, firstUseDates, guessShift, summarizeMonth,
  type ApprovedLeave, type AttendanceEmployee, type AttendanceRecord, type Shift, type StoreClosure, type WorkCalendar,
} from '@/lib/attendance'

/**
 * กดเข้างาน/ออกงานจากหน้า "ของฉัน" — ตัวพนักงานมาจากบัญชีที่ล็อกอินเสมอ (employees.profile_id)
 *
 * เบราว์เซอร์ส่งแค่พิกัด GPS มา ส่วนระยะจากร้านและเวลาที่กด server คิดเอง
 * (เวลาในเครื่องมือถือแก้ได้ จึงไม่รับเวลาจากเบราว์เซอร์)
 */

const bad = (message: string, status = 400, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error: message, ...extra }, { status })

type Admin = ReturnType<typeof createAdminClient>

const EMP_COLS = 'id, nickname, full_name, days_off, start_date, end_date, active, track_attendance, booth_staff'
type Emp = AttendanceEmployee & { track_attendance: boolean }

async function context(admin: Admin, today: string) {
  const range = attendanceRange(today.slice(0, 7))
  const [{ data: team }, { data: leaves }, { data: store }, { data: closures }, { data: booths }] = await Promise.all([
    admin.from('employees').select(EMP_COLS).eq('track_attendance', true),
    admin
      .from('leave_records')
      .select('employee_id, leave_date, days')
      .eq('status', 'approved')
      // ใบลาหลายวันเริ่มก่อนหน้านี้ได้ — ย้อนไปพอครอบ
      .gte('leave_date', shiftDays(today, -45)),
    admin.from('store_settings').select('shop_lat, shop_lng, attendance_radius_m').limit(1).maybeSingle(),
    // ยังไม่รัน supabase-migration-store-closures.sql = error → ถือว่าไม่มีวันปิดร้าน
    admin.from('store_closures').select(CLOSURE_COLS).gte('end_date', range.start).lte('start_date', range.end),
    admin.from('booth_trips').select('trip_date').gte('trip_date', range.start).lte('trip_date', range.end),
  ])
  const cal: WorkCalendar = {
    leaves: (leaves ?? []) as ApprovedLeave[],
    closures: (closures ?? []) as StoreClosure[],
    boothDates: ((booths ?? []) as { trip_date: string }[]).map((b) => b.trip_date),
  }
  return {
    team: (team ?? []) as Emp[],
    cal,
    shop: store as { shop_lat: number | null; shop_lng: number | null; attendance_radius_m: number | null } | null,
  }
}

export async function GET() {
  const staff = await getStaff()
  if (!staff) return bad('ไม่มีสิทธิ์', 401)
  const admin = createAdminClient()

  const { emp, error } = await myEmployee<Emp>(admin, staff.userId, EMP_COLS)
  if (error) return bad('ยังไม่ได้เปิดระบบนี้', 503)
  if (!emp || !emp.track_attendance) return NextResponse.json({ tracked: false })

  const today = thaiToday()
  const month = today.slice(0, 7)
  const { team, cal, shop } = await context(admin, today)

  const [{ data: records }, firstUse] = await Promise.all([
    admin
      .from('attendance')
      .select(ATTENDANCE_COLS)
      .in('employee_id', team.map((e) => e.id))
      .gte('work_date', attendanceRange(month).start)
      .lte('work_date', today),
    firstUseDates(admin as never, [emp.id]),
  ])
  const closedToday = closureOn(today, cal.closures)
  const recs = (records ?? []) as AttendanceRecord[]
  const mine = recs.find((r) => r.employee_id === emp.id && r.work_date === today) ?? null
  // ใช้ทีมทั้งหมดคิด (ธงกะชน) แต่ส่งกลับแค่ของตัวเอง
  const summary = summarizeMonth(month, team, recs, cal, today, firstUse).find((s) => s.emp.id === emp.id)

  return NextResponse.json({
    tracked: true,
    name: emp.nickname || emp.full_name,
    today,
    record: mine,
    closedToday: closedToday ? { reason: closedToday.reason, end_date: closedToday.end_date } : null,
    suggestedShift: guessShift(new Date().toISOString(), emp, today, team, cal),
    boothToday: cal.boothDates.includes(today),
    shopReady: shop?.shop_lat != null && shop?.shop_lng != null,
    radius: shop?.attendance_radius_m ?? DEFAULT_RADIUS_M,
    month: summary
      ? { lateDays: summary.lateDays, lateTotal: summary.lateTotal, workedDays: summary.workedDays, days: summary.days }
      : null,
  })
}

export async function POST(request: NextRequest) {
  const staff = await getStaff()
  if (!staff) return bad('ไม่มีสิทธิ์', 401)
  const admin = createAdminClient()

  const { emp, error } = await myEmployee<Emp>(admin, staff.userId, EMP_COLS)
  if (error) return bad('ยังไม่ได้เปิดระบบนี้', 503)
  if (!emp || !emp.track_attendance) return bad('บัญชีนี้ไม่ต้องกดเข้างาน', 403)

  const body = await request.json().catch(() => ({}))
  const action = body.action === 'out' ? 'out' : body.action === 'in' ? 'in' : null
  const lat = Number(body.lat)
  const lng = Number(body.lng)
  const accuracy = Number(body.accuracy)
  if (!action) return bad('คำสั่งไม่ถูกต้อง')
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return bad('ไม่ได้รับตำแหน่งจากมือถือ')
  }

  const today = thaiToday()
  const { team, cal, shop } = await context(admin, today)
  if (shop?.shop_lat == null || shop?.shop_lng == null) {
    return bad('ร้านยังไม่ได้ตั้งพิกัด — ให้เจ้าของร้านตั้งที่หน้าเงินเดือน แท็บเวลาเข้างาน', 503)
  }

  const radius = shop.attendance_radius_m ?? DEFAULT_RADIUS_M
  const distance = Math.round(distanceM(lat, lng, shop.shop_lat, shop.shop_lng))
  const acc = Number.isFinite(accuracy) ? Math.round(accuracy) : null

  const now = new Date().toISOString()
  const { data: existing } = await admin
    .from('attendance')
    .select(ATTENDANCE_COLS)
    .eq('employee_id', emp.id)
    .eq('work_date', today)
    .maybeSingle()
  const rec = existing as AttendanceRecord | null
  const shift: Shift = action === 'out' && rec ? rec.shift : body.shift in SHIFTS ? body.shift : guessShift(now, emp, today, team, cal)
  if (action === 'in' && shift === 'booth' && !cal.boothDates.includes(today)) {
    return bad('วันนี้ยังไม่มีรอบออกบูธ — เปิดรอบที่เมนูงานออกบูธก่อน แล้วกดใหม่')
  }

  // ไปบูธไม่ได้อยู่ที่ร้าน — ไม่บังคับระยะ แต่เก็บไว้ให้เจ้าของเห็นว่ากดห่างจากร้านแค่ไหน
  if (shift !== 'booth' && distance > radius) {
    return bad(
      `อยู่ห่างจากร้าน ${distance.toLocaleString('th-TH')} เมตร (กดได้ภายใน ${radius} เมตร)` +
        (acc && acc > 50 ? ` · GPS คลาดได้ถึง ${acc} เมตร ลองออกมาใกล้ประตู/หน้าต่างแล้วกดใหม่` : ''),
      403,
      { distance, accuracy: acc },
    )
  }

  if (action === 'in') {
    if (rec?.clock_in_at) return bad('วันนี้กดเข้างานไปแล้ว', 409)
    const row = {
      employee_id: emp.id,
      work_date: today,
      shift,
      clock_in_at: now,
      clock_in_lat: lat,
      clock_in_lng: lng,
      clock_in_accuracy: acc,
      clock_in_distance: distance,
    }
    // เจ้าของอาจสร้างแถวไว้ก่อน (เช่นตั้งเป็นวันหยุดแลก) — มีแถวแล้วให้เติมเวลาเข้าไป
    const { error: writeErr } = rec
      ? await admin.from('attendance').update(row).eq('id', rec.id)
      : await admin.from('attendance').insert(row)
    if (writeErr) return bad('บันทึกไม่สำเร็จ: ' + writeErr.message, 500)
    return NextResponse.json({ ok: true, at: now, distance })
  }

  if (!rec?.clock_in_at) return bad('วันนี้ยังไม่ได้กดเข้างาน', 409)
  if (rec.clock_out_at) return bad('วันนี้กดออกงานไปแล้ว', 409)
  const { error: writeErr } = await admin
    .from('attendance')
    .update({ clock_out_at: now, clock_out_lat: lat, clock_out_lng: lng, clock_out_accuracy: acc, clock_out_distance: distance })
    .eq('id', rec.id)
  if (writeErr) return bad('บันทึกไม่สำเร็จ: ' + writeErr.message, 500)
  return NextResponse.json({ ok: true, at: now, distance })
}

function shiftDays(date: string, delta: number) {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + delta)
  return d.toISOString().slice(0, 10)
}
