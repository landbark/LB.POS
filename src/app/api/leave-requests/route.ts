import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getStaff } from '@/lib/require-staff'
import { pushAppNotification } from '@/lib/appNotify'
import { adminLink, notifyEvent } from '@/lib/notify'
import { thaiToday } from '@/lib/thaiDate'
import { lastDay, leaveYear, quotaFor, shortDate, usedByType, type LeaveRecord } from '@/lib/leave'

/**
 * หน้า "ของฉัน" ของพนักงาน — ขอลา + ดูสลิปเงินเดือนของตัวเอง
 *
 * ตาราง employees / payroll_* / leave_records เป็นของเจ้าของเท่านั้น (RLS is_admin)
 * route นี้ใช้ service role แต่ "ตัวพนักงาน" มาจากบัญชีที่ล็อกอินเสมอ (employees.profile_id)
 * ไม่รับ employee_id จากเบราว์เซอร์ — ไม่งั้นใครก็เปลี่ยนไอดีดูเงินเดือนคนอื่นได้
 */

const bad = (message: string, status = 400) => NextResponse.json({ error: message }, { status })

type Admin = ReturnType<typeof createAdminClient>

const EMP_COLS = 'id, nickname, full_name, start_date'

/**
 * พนักงานของบัญชีนี้ — ถ้ายังไม่ผูก แต่เจ้าของใส่อีเมลของบัญชีนี้ไว้ในฟอร์มพนักงาน ผูกให้เลย
 * (พนักงานใหม่: เจ้าของใส่อีเมล → พนักงานสร้างบัญชี/ล็อกอิน Google → เปิดหน้านี้ครั้งแรกก็ผูกเอง)
 */
async function myEmployee(admin: Admin, profileId: string) {
  const { data, error } = await admin
    .from('employees')
    .select(EMP_COLS)
    .eq('profile_id', profileId)
    // ลาออก/เลิกจ้างแล้วยังเข้าได้จนถึงวันสุดท้ายที่ทำงาน
    .or(`active.eq.true,end_date.gte.${thaiToday()}`)
    .maybeSingle()
  if (error || data) return { emp: data, error }

  const { data: profile } = await admin.from('profiles').select('email, role').eq('id', profileId).maybeSingle()
  let email = profile?.email as string | null | undefined
  if (!email) email = (await admin.auth.admin.getUserById(profileId)).data.user?.email
  // บัญชีเจ้าของไม่ผูกกับพนักงาน
  if (!email || profile?.role === 'admin') return { emp: null, error: null }

  const { data: linked } = await admin
    .from('employees')
    .update({ profile_id: profileId })
    .eq('login_email', email.trim().toLowerCase())
    .is('profile_id', null)
    .eq('active', true)
    .select(EMP_COLS)
    .maybeSingle()
  return { emp: linked, error: null }
}

export async function GET() {
  const staff = await getStaff()
  if (!staff) return bad('ไม่มีสิทธิ์', 401)
  const admin = createAdminClient()

  const { emp, error } = await myEmployee(admin, staff.userId)
  if (error) return bad('ยังไม่ได้เปิดระบบนี้', 503)
  if (!emp) return NextResponse.json({ linked: false, accountName: staff.name })

  const today = thaiToday()
  const range = leaveYear(emp.start_date, today)
  // ประวัติคำขอ: ตั้งแต่ต้นรอบวันลา หรือย้อน 3 เดือน แล้วแต่อันไหนไกลกว่า (+ คำขอล่วงหน้าทั้งหมด)
  const since = [range.start, shiftDays(today, -90)].sort()[0]
  const monthStart = today.slice(0, 7) + '-01'

  const [{ data: types }, { data: records }, { data: items }, { data: advances }] = await Promise.all([
    admin.from('leave_types').select('id, name, days_per_year, first_year_days').eq('active', true).order('sort_order'),
    admin
      .from('leave_records')
      .select('id, employee_id, leave_type_id, leave_date, days, note, status, review_note, created_at')
      .eq('employee_id', emp.id)
      .gte('leave_date', since)
      .order('leave_date', { ascending: false }),
    // สลิป: เฉพาะเดือนที่เจ้าของกด "จ่ายแล้ว" — เดือนที่ยังทำอยู่ตัวเลขยังไม่นิ่ง
    admin
      .from('payroll_items')
      .select(`base_salary, diligence, ot_hours, ot_pay, holiday_days, holiday_pay, holiday_ot_hours, holiday_ot_pay,
        booth_days, booth_pay, booth_detail, other_income, other_deduction, leave_days, social_security, advance,
        gross, net, note, payroll_months!inner(period, status, paid_at)`)
      .eq('employee_id', emp.id)
      .eq('payroll_months.status', 'paid'),
    // เบิกล่วงหน้าเดือนนี้ (ยังไม่ได้ทำเงินเดือน) — ให้รู้ว่าสิ้นเดือนจะถูกหักเท่าไหร่
    admin
      .from('salary_advances')
      .select('advance_date, amount, note')
      .eq('employee_id', emp.id)
      .gte('advance_date', monthStart)
      .order('advance_date'),
  ])

  const all = (records ?? []) as (LeaveRecord & { status: string; review_note: string | null })[]
  const used = usedByType(all.filter((r) => r.status === 'approved'), emp.id, range)
  const waiting = usedByType(all.filter((r) => r.status === 'pending'), emp.id, range)

  type Slip = { payroll_months: { period: string; paid_at: string | null } } & Record<string, unknown>
  const payslips = ((items ?? []) as unknown as Slip[])
    .map(({ payroll_months: m, ...rest }) => ({ period: m.period, paid_at: m.paid_at, ...rest }))
    .sort((a, b) => b.period.localeCompare(a.period))

  return NextResponse.json({
    linked: true,
    name: emp.nickname || emp.full_name,
    types: types ?? [],
    cycle: { start: range.start, end: lastDay(range.end), hasStartDate: !!emp.start_date },
    balance: (types ?? []).map((t) => ({
      type_id: t.id,
      name: t.name,
      quota: quotaFor(t, emp.start_date, range),
      used: used.get(t.id) ?? 0,
      pending: waiting.get(t.id) ?? 0,
    })),
    requests: all.map((r) => ({
      id: r.id,
      leave_type_id: r.leave_type_id,
      leave_date: r.leave_date,
      days: Number(r.days),
      note: r.note,
      status: r.status,
      review_note: r.review_note,
    })),
    payslips,
    advancesThisMonth: advances ?? [],
  })
}

export async function POST(req: NextRequest) {
  const staff = await getStaff()
  if (!staff) return bad('ไม่มีสิทธิ์', 401)
  const body = (await req.json().catch(() => null)) as {
    leave_type_id?: string
    leave_date?: string
    days?: number
    note?: string
  } | null
  if (!body) return bad('ข้อมูลไม่ถูกต้อง')

  const days = Number(body.days)
  if (!Number.isFinite(days) || days <= 0 || days > 60 || (days * 2) % 1 !== 0) return bad('จำนวนวันต้องเป็น 0.5, 1, 1.5, …')
  if (!body.leave_date || !/^\d{4}-\d{2}-\d{2}$/.test(body.leave_date) || isNaN(Date.parse(body.leave_date))) {
    return bad('วันที่ไม่ถูกต้อง')
  }

  const admin = createAdminClient()
  const { emp } = await myEmployee(admin, staff.userId)
  if (!emp) return bad('บัญชีนี้ยังไม่ได้ผูกกับพนักงาน — ให้เจ้าของร้านผูกให้ก่อน', 403)
  const { data: type } = await admin
    .from('leave_types')
    .select('id, name, days_per_year, first_year_days')
    .eq('id', body.leave_type_id ?? '')
    .eq('active', true)
    .maybeSingle()
  if (!type) return bad('ไม่พบประเภทการลา')

  const note = (body.note ?? '').trim().slice(0, 300) || null
  const { data: row, error } = await admin
    .from('leave_records')
    .insert({
      employee_id: emp.id,
      leave_type_id: type.id,
      leave_date: body.leave_date,
      days,
      note,
      status: 'pending', // อนุมัติได้เฉพาะเจ้าของในหน้าเงินเดือน
      created_by: staff.userId,
    })
    .select('id')
    .single()
  if (error) return bad('ส่งคำขอไม่สำเร็จ: ' + error.message, 500)

  // สิทธิ์ที่ใช้ไปแล้วในรอบของวันที่ขอ — ให้เจ้าของเห็นในข้อความเลยว่าเกินไหม
  const range = leaveYear(emp.start_date, body.leave_date)
  const { data: approved } = await admin
    .from('leave_records')
    .select('days')
    .eq('employee_id', emp.id)
    .eq('leave_type_id', type.id)
    .eq('status', 'approved')
    .gte('leave_date', range.start)
    .lt('leave_date', range.end)
  const used = (approved ?? []).reduce((s, r) => s + Number(r.days), 0)
  const quota = quotaFor(type, emp.start_date, range)

  const who = emp.nickname || emp.full_name
  const when = `${shortDate(body.leave_date)}${days !== 1 ? ` (${days} วัน)` : ''}`
  const usage = `ใช้ไปแล้ว ${used}/${quota} วัน${used + days > quota ? ' ⚠️ ถ้าอนุมัติจะเกินสิทธิ์' : ''}`

  await pushAppNotification(admin, {
    kind: 'leave_request',
    title: `${who} ขอ${type.name} — รออนุมัติ`,
    body: `${when}${note ? ` · ${note}` : ''} · ${usage}`,
    link: '/admin/payroll?tab=leave',
  })
  await notifyEvent(
    'leave_request',
    [
      `🗓️ ${who} ขอ${type.name} ${when}`,
      ...(note ? [`📝 ${note}`] : []),
      usage,
      'รออนุมัติในหน้าเงินเดือน แท็บวันลา',
    ].join('\n') + adminLink('/admin/payroll?tab=leave'),
    { dedupeKey: `leave_request:${row.id}` },
  )

  return NextResponse.json({ ok: true, id: row.id })
}

/** ยกเลิกคำขอของตัวเองที่ยังรออนุมัติ (ตัดสินไปแล้ว ยกเลิกเองไม่ได้ ต้องให้เจ้าของแก้) */
export async function DELETE(req: NextRequest) {
  const staff = await getStaff()
  if (!staff) return bad('ไม่มีสิทธิ์', 401)
  const admin = createAdminClient()
  const { emp } = await myEmployee(admin, staff.userId)
  if (!emp) return bad('บัญชีนี้ยังไม่ได้ผูกกับพนักงาน', 403)
  const { data, error } = await admin
    .from('leave_records')
    .delete()
    .eq('id', req.nextUrl.searchParams.get('id') ?? '')
    .eq('employee_id', emp.id)
    .eq('status', 'pending')
    .select('id')
  if (error) return bad(error.message, 500)
  if (!data?.length) return bad('ยกเลิกไม่ได้ — คำขอนี้เจ้าของตัดสินไปแล้ว')
  return NextResponse.json({ ok: true })
}

function shiftDays(date: string, delta: number) {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + delta)
  return d.toISOString().slice(0, 10)
}
