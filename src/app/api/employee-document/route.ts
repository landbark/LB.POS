import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAdmin } from '@/lib/require-staff'

/**
 * ไฟล์แนบของพนักงาน (สำเนาบัตรประชาชน / สัญญา ฯลฯ) — เจ้าของร้านเท่านั้น
 * ดู supabase-migration-employee-documents.sql
 *
 *   GET  ?employee_id=  รายการไฟล์ (ไม่มีลิงก์)
 *   GET  ?open=<id>     เด้งไปลิงก์ชั่วคราว 5 นาที — ไม่ส่งลิงก์ค้างไว้ในหน้าเว็บ
 *   POST form-data      file, employee_id, label
 *   DELETE { id }
 */

const BUCKET = 'employee-documents'
const MAX_SIZE = 10 * 1024 * 1024
const OPEN_TTL = 60 * 5
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

export async function GET(request: NextRequest) {
  if (!(await getAdmin())) return bad('ไม่มีสิทธิ์', 403)
  const admin = createAdminClient()
  const params = request.nextUrl.searchParams

  const open = params.get('open')
  if (open) {
    if (!UUID.test(open)) return bad('ไม่พบไฟล์', 404)
    const { data: row } = await admin.from('employee_documents').select('path').eq('id', open).maybeSingle()
    if (!row) return bad('ไม่พบไฟล์', 404)
    const { data: signed, error } = await admin.storage.from(BUCKET).createSignedUrl(row.path, OPEN_TTL)
    if (error || !signed) return bad('เปิดไฟล์ไม่สำเร็จ', 500)
    return NextResponse.redirect(signed.signedUrl)
  }

  const employeeId = params.get('employee_id') ?? ''
  if (!UUID.test(employeeId)) return bad('ไม่พบพนักงาน', 404)
  const { data, error } = await admin
    .from('employee_documents')
    .select('id, file_name, label, mime, size, created_at')
    .eq('employee_id', employeeId)
    .order('created_at', { ascending: false })
  if (error) return bad('ยังไม่ได้รัน supabase-migration-employee-documents.sql', 503)
  return NextResponse.json({ documents: data ?? [] })
}

export async function POST(request: NextRequest) {
  const owner = await getAdmin()
  if (!owner) return bad('ไม่มีสิทธิ์', 403)

  const form = await request.formData()
  const file = form.get('file')
  const employeeId = String(form.get('employee_id') ?? '')
  const label = String(form.get('label') ?? '').trim() || null
  const originalName = String(form.get('file_name') ?? '').trim()

  if (!(file instanceof File)) return bad('ไม่พบไฟล์')
  if (!UUID.test(employeeId)) return bad('ไม่พบพนักงาน')
  if (!ALLOWED.includes(file.type)) return bad('แนบได้เฉพาะรูปภาพหรือ PDF')
  if (file.size > MAX_SIZE) return bad('ไฟล์ใหญ่เกิน 10MB')

  const admin = createAdminClient()
  const { data: emp } = await admin.from('employees').select('id').eq('id', employeeId).maybeSingle()
  if (!emp) return bad('ไม่พบพนักงาน', 404)

  const ext = file.type === 'application/pdf' ? 'pdf' : file.type.split('/')[1].replace('jpeg', 'jpg')
  const path = `${employeeId}/${crypto.randomUUID()}.${ext}`
  const { error: upErr } = await admin.storage.from(BUCKET).upload(path, file, { contentType: file.type })
  if (upErr) return bad('อัปโหลดไม่สำเร็จ: ' + upErr.message, 500)

  const { data: row, error } = await admin
    .from('employee_documents')
    .insert({
      employee_id: employeeId,
      path,
      file_name: originalName || file.name || `ไฟล์.${ext}`,
      label,
      mime: file.type,
      size: file.size,
      uploaded_by: owner.userId,
    })
    .select('id, file_name, label, mime, size, created_at')
    .single()
  if (error) {
    // แถวลงไม่ได้ ไฟล์ที่อัปไปแล้วไม่มีใครอ้างถึง — เก็บกวาดทิ้ง
    await admin.storage.from(BUCKET).remove([path])
    return bad('บันทึกไม่สำเร็จ: ' + error.message, 500)
  }
  return NextResponse.json({ document: row })
}

export async function DELETE(request: NextRequest) {
  if (!(await getAdmin())) return bad('ไม่มีสิทธิ์', 403)
  const { id } = await request.json().catch(() => ({}))
  if (typeof id !== 'string' || !UUID.test(id)) return bad('ไม่พบไฟล์')

  const admin = createAdminClient()
  const { data: row } = await admin.from('employee_documents').select('path').eq('id', id).maybeSingle()
  if (!row) return NextResponse.json({ ok: true })
  const { error } = await admin.from('employee_documents').delete().eq('id', id)
  if (error) return bad('ลบไม่สำเร็จ: ' + error.message, 500)
  await admin.storage.from(BUCKET).remove([row.path])
  return NextResponse.json({ ok: true })
}
