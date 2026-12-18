import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getStaff } from '@/lib/require-staff'
import { pushAppNotification } from '@/lib/appNotify'
import { adminLink, notifyEvent } from '@/lib/notify'
import { thaiToday } from '@/lib/thaiDate'
import { lastDay, leaveYear, shortDate, usedByType, type LeaveRecord } from '@/lib/leave'

/**
 * พนักงานขอลาเอง — ตาราง employees / leave_records เป็นของเจ้าของเท่านั้น (RLS is_admin)
 * route นี้จึงใช้ service role แต่คืนเฉพาะที่พนักงานควรเห็น: ชื่อเล่น, ประเภทวันลา,
 * สิทธิ์วันลาของคนที่เลือก และคำขอของคนนั้น — ไม่มีเงินเดือน/เลขบัตร
 *
 * บัญชี Cashier ใช้ร่วมกันหลายคน (ดู project memory) จึงให้เลือกชื่อตัวเองในหน้าขอลา
 * แทนการผูกกับบัญชีที่ล็อกอิน
 */

const bad = (message: string, status = 400) => NextResponse.json({ error: message }, { status })

export async function GET(req: NextRequest) {
  const staff = await getStaff()
  if (!staff) return bad('ไม่มีสิทธิ์', 401)
  const admin = createAdminClient()
  const employeeId = req.nextUrl.searchParams.get('employee')

  const [{ data: employees, error }, { data: types }] = await Promise.all([
    admin.from('employees').select('id, nickname, full_name, start_date').eq('active', true).order('sort_order'),
    admin.from('leave_types').select('id, name, days_per_year, sort_order, active').eq('active', true).order('sort_order'),
  ])
  if (error) return bad('ยังไม่ได้เปิดระบบวันลา', 503)

  const list = (employees ?? []).map((e) => ({ id: e.id, name: e.nickname || e.full_name }))
  const emp = (employees ?? []).find((e) => e.id === employeeId)
  if (!emp) return NextResponse.json({ employees: list, types: types ?? [] })

  const today = thaiToday()
  const range = leaveYear(emp.start_date, today)
  // ประวัติคำขอ: ตั้งแต่ต้นรอบวันลา หรือย้อน 3 เดือน แล้วแต่อันไหนไกลกว่า (+ คำขอล่วงหน้าทั้งหมด)
  const since = [range.start, shiftDays(today, -90)].sort()[0]
  const { data: records } = await admin
    .from('leave_records')
    .select('id, employee_id, leave_type_id, leave_date, days, note, status, review_note, created_at')
    .eq('employee_id', emp.id)
    .gte('leave_date', since)
    .order('leave_date', { ascending: false })

  const all = (records ?? []) as (LeaveRecord & { status: string; review_note: string | null })[]
  const approved = all.filter((r) => r.status === 'approved')
  const pending = all.filter((r) => r.status === 'pending')
  const used = usedByType(approved, emp.id, range)
  const waiting = usedByType(pending, emp.id, range)

  return NextResponse.json({
    employees: list,
    types: types ?? [],
    cycle: { start: range.start, end: lastDay(range.end), hasStartDate: !!emp.start_date },
    balance: (types ?? []).map((t) => ({
      type_id: t.id,
      name: t.name,
      quota: Number(t.days_per_year),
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
      created_at: r.created_at,
    })),
  })
}

export async function POST(req: NextRequest) {
  const staff = await getStaff()
  if (!staff) return bad('ไม่มีสิทธิ์', 401)
  const body = (await req.json().catch(() => null)) as {
    employee_id?: string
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
  const [{ data: emp }, { data: type }] = await Promise.all([
    admin.from('employees').select('id, nickname, full_name, start_date').eq('id', body.employee_id ?? '').eq('active', true).maybeSingle(),
    admin.from('leave_types').select('id, name, days_per_year').eq('id', body.leave_type_id ?? '').eq('active', true).maybeSingle(),
  ])
  if (!emp) return bad('ไม่พบพนักงาน')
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
    .select('employee_id, leave_type_id, leave_date, days')
    .eq('employee_id', emp.id)
    .eq('leave_type_id', type.id)
    .eq('status', 'approved')
    .gte('leave_date', range.start)
    .lt('leave_date', range.end)
  const used = (approved ?? []).reduce((s, r) => s + Number(r.days), 0)
  const quota = Number(type.days_per_year)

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

/** ยกเลิกคำขอที่ยังรออนุมัติ (อนุมัติ/ไม่อนุมัติไปแล้ว ยกเลิกเองไม่ได้ ต้องให้เจ้าของแก้) */
export async function DELETE(req: NextRequest) {
  const staff = await getStaff()
  if (!staff) return bad('ไม่มีสิทธิ์', 401)
  const id = req.nextUrl.searchParams.get('id') ?? ''
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('leave_records')
    .delete()
    .eq('id', id)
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
