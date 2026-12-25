import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { ACU_BUCKET } from '@/lib/acu/server'
import { imageExt, MAX_IMAGE } from '@/lib/acu/image'
import { clientIp, rateLimit } from '@/lib/rate-limit'

// ลูกค้าแนบสลิปมัดจำจากลิงก์ /acu/<token> — ไม่ต้องล็อกอิน ตัวลิงก์คือกุญแจ
export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const limit = await rateLimit(`acu-slip:${clientIp(request)}`, { limit: 10, windowMs: 10 * 60_000 })
  if (!limit.ok) return NextResponse.json({ error: 'ส่งบ่อยเกินไป รอสักครู่แล้วลองใหม่' }, { status: 429 })

  const admin = createAdminClient()
  const { data: c } = /^[0-9a-f]{40}$/.test(token)
    ? await admin.from('acu_cases').select('id, status, deposit_slip_path').eq('public_token', token).maybeSingle()
    : { data: null }
  if (!c) return NextResponse.json({ error: 'ไม่พบรายการ' }, { status: 404 })
  if (c.status !== 'accepted') return NextResponse.json({ error: 'รายการนี้ไม่ได้รอสลิปแล้ว' }, { status: 400 })

  const file = (await request.formData()).get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'ไม่พบไฟล์' }, { status: 400 })
  if (file.size > MAX_IMAGE) return NextResponse.json({ error: 'ไฟล์ใหญ่เกิน 5MB' }, { status: 400 })
  const bytes = new Uint8Array(await file.arrayBuffer())
  const img = imageExt(bytes)
  if (!img) return NextResponse.json({ error: 'แนบได้เฉพาะรูปภาพ' }, { status: 400 })

  const path = `slips/${c.id}/${crypto.randomUUID()}.${img.ext}`
  const { error: uploadError } = await admin.storage.from(ACU_BUCKET).upload(path, bytes, { contentType: img.mime })
  if (uploadError) return NextResponse.json({ error: 'อัปโหลดไม่สำเร็จ ลองอีกครั้ง' }, { status: 500 })

  const { data: updated } = await admin.from('acu_cases')
    .update({ deposit_slip_path: path, deposit_submitted_at: new Date().toISOString(), deposit_note: null })
    .eq('id', c.id).eq('status', 'accepted').select('id')
  if (!updated?.length) {
    await admin.storage.from(ACU_BUCKET).remove([path])
    return NextResponse.json({ error: 'รายการนี้ไม่ได้รอสลิปแล้ว' }, { status: 400 })
  }
  if (c.deposit_slip_path) await admin.storage.from(ACU_BUCKET).remove([c.deposit_slip_path])
  return NextResponse.json({ ok: true })
}
