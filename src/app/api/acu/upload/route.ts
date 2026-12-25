import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { ACU_BUCKET, getAcuUser } from '@/lib/acu/server'
import { imageExt, MAX_IMAGE } from '@/lib/acu/image'

const KINDS = ['photo', 'bank', 'cert', 'payout']

// หมออัปโหลดรูป/book bank/certificate/สลิปโอนส่วนแบ่ง — คืน path ไปให้ action ผูกกับข้อมูลอีกที
export async function POST(request: NextRequest) {
  const user = await getAcuUser()
  if (!user?.isVet) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const form = await request.formData()
  const file = form.get('file')
  const kind = String(form.get('kind') ?? '')
  if (!KINDS.includes(kind)) return NextResponse.json({ error: 'ชนิดไฟล์ไม่ถูกต้อง' }, { status: 400 })
  if (!(file instanceof File)) return NextResponse.json({ error: 'ไม่พบไฟล์' }, { status: 400 })
  if (file.size > MAX_IMAGE) return NextResponse.json({ error: 'ไฟล์ใหญ่เกิน 5MB' }, { status: 400 })
  const bytes = new Uint8Array(await file.arrayBuffer())
  const img = imageExt(bytes)
  if (!img) return NextResponse.json({ error: 'แนบได้เฉพาะรูปภาพ JPG / PNG / WebP' }, { status: 400 })

  const path = `${user.userId}/${kind}-${crypto.randomUUID()}.${img.ext}`
  const { error } = await createAdminClient().storage.from(ACU_BUCKET).upload(path, bytes, { contentType: img.mime })
  if (error) return NextResponse.json({ error: 'อัปโหลดไม่สำเร็จ: ' + error.message }, { status: 500 })
  return NextResponse.json({ path })
}
