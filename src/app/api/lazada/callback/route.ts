import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAdmin } from '@/lib/require-staff'
import { createToken } from '@/lib/lazada'

// Lazada เด้งกลับมาที่นี่หลังร้านกดอนุญาตแอปของเรา (?code=...)
// ต่างจาก Shopee ตรงที่ไม่มี shop_id ติดมาใน query — seller_id อยู่ในผลลัพธ์ตอนแลก token
export async function GET(request: Request) {
  // แอดมินที่ยังใช้งานอยู่เท่านั้น
  if (!(await getAdmin())) return NextResponse.redirect(new URL('/login', request.url))

  const { searchParams } = new URL(request.url)
  const code = searchParams.get('code')

  if (!code) {
    const message = searchParams.get('error_description') ?? searchParams.get('error') ?? 'ไม่ได้รับ code จาก Lazada'
    return NextResponse.redirect(
      new URL(`/admin/settings?lazada=error&message=${encodeURIComponent(message)}`, request.url)
    )
  }

  const admin = createAdminClient()
  const { data: channel } = await admin
    .from('marketplace_channels')
    .select('id, partner_id, partner_key')
    .eq('platform', 'lazada')
    .maybeSingle()

  if (!channel?.partner_id || !channel?.partner_key) {
    return NextResponse.redirect(new URL('/admin/settings?lazada=missing_credentials', request.url))
  }

  try {
    const token = await createToken({ appKey: channel.partner_id, appSecret: channel.partner_key }, code)

    // ร้านไทยจะมี country_user_info แถวเดียว — เก็บ seller_id ไว้อ้างอิง ส่วนชื่อใช้อีเมลบัญชีที่กดอนุญาต
    const seller = token.country_user_info?.find((c) => c.country === 'th') ?? token.country_user_info?.[0]

    await admin
      .from('marketplace_channels')
      .update({
        shop_id: seller?.seller_id ?? null,
        shop_name: token.account ?? null,
        access_token: token.access_token,
        refresh_token: token.refresh_token,
        token_expires_at: new Date(Date.now() + token.expires_in * 1000).toISOString(),
        refresh_expires_at: new Date(Date.now() + token.refresh_expires_in * 1000).toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', channel.id)

    return NextResponse.redirect(new URL('/admin/settings?lazada=connected', request.url))
  } catch (err) {
    return NextResponse.redirect(
      new URL(`/admin/settings?lazada=error&message=${encodeURIComponent((err as Error).message)}`, request.url)
    )
  }
}
