import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAdmin } from '@/lib/require-staff'
import { buildAuthorizeUrl, CALLBACK_URL } from '@/lib/lazada'

// เริ่มขั้นตอนเชื่อมต่อร้าน Lazada — พาไปหน้ายืนยันของ Lazada (admin กดจากหน้าตั้งค่า)
export async function GET(request: Request) {
  // แอดมินที่ยังใช้งานอยู่เท่านั้น
  if (!(await getAdmin())) return NextResponse.redirect(new URL('/login', request.url))

  const admin = createAdminClient()
  const { data: channel } = await admin
    .from('marketplace_channels')
    .select('partner_id')
    .eq('platform', 'lazada')
    .maybeSingle()

  // partner_id = App Key, partner_key = App Secret (ใช้คอลัมน์ร่วมกับ Shopee)
  if (!channel?.partner_id) {
    return NextResponse.redirect(new URL('/admin/settings?lazada=missing_credentials', request.url))
  }

  return NextResponse.redirect(buildAuthorizeUrl(channel.partner_id, CALLBACK_URL))
}
