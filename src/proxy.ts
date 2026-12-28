import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { homePath } from '@/lib/home-path'
import { canUseExpress, isAcuVet, isAcuVetPath, isVet, isVetPlusPath } from '@/lib/roles'
import { isCustomerHost, isStaffHost, isStaffPath, primaryStaffHost } from '@/lib/staff-host'

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  const host = request.headers.get('host')

  // หน้างานหลังร้านอยู่บนโดเมนพนักงานเท่านั้น — เข้ามาทางโดเมนลูกค้าให้ส่งข้ามไปก่อนเช็คอะไรทั้งสิ้น
  // (ลิงก์ "สำหรับพนักงาน" ท้ายหน้าร้านเป็นทางเดียวที่คนเดินมาทางนี้) เช็คก่อนคุย Supabase
  // จะได้ไม่เสียเวลาไปอีกหนึ่งรอบกับ request ที่ยังไงก็ถูกเด้ง
  if (isCustomerHost(host) && isStaffPath(pathname)) {
    const target = new URL(`https://${primaryStaffHost()}`)
    target.pathname = pathname
    target.search = request.nextUrl.search
    return NextResponse.redirect(target)
  }

  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()

  // บนโดเมนพนักงาน หน้าแรกคือหน้างานของคนนั้น ไม่ใช่หน้าร้านของลูกค้า
  // (เครื่องในร้านติดตั้งเป็นแอปโดย start_url = '/' จึงต้องเด้งตรงนี้ ไม่ใช่ที่ manifest)
  if (pathname === '/' && isStaffHost(host)) {
    if (!user) {
      return NextResponse.redirect(new URL('/login', request.url))
    }
    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()
    return NextResponse.redirect(new URL(homePath(profile?.role), request.url))
  }

  // เว็บสาธารณะ (ข่าว/ร้านค้าออนไลน์/บัญชีลูกค้า) — ลูกค้าใช้เซสชันของตัวเอง ไม่ใช่ login พนักงาน
  const publicSitePaths = ['/news', '/shop', '/cart', '/checkout', '/orders', '/account', '/api/shop',
    // ลิงก์นัดฝังเข็มตามบ้านที่ส่งให้ลูกค้าทาง LINE — ตัวลิงก์สุ่มยาว เป็นกุญแจในตัว
    '/acu', '/api/acu/public']

  // หน้าลูกค้า (ผ่าน LINE LIFF เช็คแต้มเอง) ไม่ต้อง login พนักงาน
  const isPublicPath = pathname === '/' || pathname === '/login' || pathname.startsWith('/auth')
    || publicSitePaths.some((p) => pathname === p || pathname.startsWith(p + '/'))
    || pathname === '/member' || pathname.startsWith('/api/member')
    // ทางกลับหน้าร้าน — คนที่ยังไม่ล็อกอินต้องกดได้ ไม่งั้นหน้า login จะตัน
    || pathname === '/storefront'
    || pathname.startsWith('/print/receipt')
    // favicon โหลดก่อนล็อกอิน (หน้า login ก็ต้องเห็นไอคอน)
    || pathname === '/api/favicon'
    // Chrome ดึง manifest/service worker แบบไม่ส่งคุกกี้มาด้วย — ถ้าเด้งไป /login
    // จะอ่านไม่ออกแล้วขึ้นว่า "This app cannot be installed"
    || pathname === '/manifest.webmanifest'
    || pathname === '/sw.js'
    // Vercel Cron ไม่มี session พนักงาน — route เช็ค CRON_SECRET เอง
    || pathname.startsWith('/api/cron')
    // Telegram เรียก webhook เอง (ไม่มี session) — route เช็ค secret token header เอง
    || pathname.startsWith('/api/telegram')

  if (!user && !isPublicPath) {
    return NextResponse.redirect(new URL('/login', request.url))
  }

  if (user && pathname === '/login') {
    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()
    return NextResponse.redirect(new URL(homePath(profile?.role), request.url))
  }

  if (user && pathname !== '/login' && !pathname.startsWith('/auth')) {
    // select('*') กันพังช่วงก่อนรัน migration (คอลัมน์ active อาจยังไม่มี)
    const { data: profile } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single()

    // ไม่อยู่ใน whitelist พนักงาน → กันเข้าระบบ
    if (profile?.active === false && pathname !== '/no-access') {
      return NextResponse.redirect(new URL('/no-access', request.url))
    }
    if (profile?.active !== false && pathname === '/no-access') {
      return NextResponse.redirect(new URL(homePath(profile?.role), request.url))
    }

    const role = profile?.role as string | undefined

    // หมอฝังเข็มตามบ้าน: คนนอก — ระบุเฉพาะที่เข้าได้ ที่เหลือปิดหมด (หน้าใหม่ในอนาคตจึงปิดไว้ก่อนเอง)
    if (isAcuVet(role) && !isPublicPath && pathname !== '/no-access' && !isAcuVetPath(pathname)) {
      return pathname.startsWith('/api/')
        ? NextResponse.json({ error: 'forbidden' }, { status: 403 })
        : NextResponse.redirect(new URL(homePath(role), request.url))
    }

    // สัตวแพทย์พิเศษ: หมอที่เปิดสิทธิ์ดูรายงาน / เอกสาร / สรุปรายวัน เพิ่มให้
    const vetPlusAllowed = role === 'vet_plus' && isVetPlusPath(pathname)

    // เฉพาะ admin: รายงาน / ตั้งค่า / โปรโมชั่น (RLS ก็บังคับ admin เท่านั้นอยู่แล้ว) — หน้าอื่นใต้ /admin cashier เข้าได้
    const adminOnlyPaths = ['/admin/reports', '/admin/settings', '/admin/promotions', '/admin/rewards', '/admin/announcements', '/admin/website', '/admin/merge', '/admin/payroll', '/admin/tax', '/print/contract', '/print/hr']
    if (adminOnlyPaths.some((p) => pathname.startsWith(p)) && role !== 'admin' && !vetPlusAllowed) {
      return NextResponse.redirect(new URL(homePath(role), request.url))
    }

    // LANDBARK EXPRESS: เจ้าของร้านกับหมอจัดการกันเอง แคชเชียร์ไม่ต้องเห็นหรือเก็บเงินให้ (getAcuUser() กันซ้ำอีกชั้น)
    if ((pathname === '/admin/acu' || pathname.startsWith('/admin/acu/')) && !canUseExpress(role)) {
      return NextResponse.redirect(new URL(homePath(role), request.url))
    }

    // Dashboard (ภาพรวม): admin + หมอ เข้าได้ (เป็นหน้าแรกของทั้งคู่) — แคชเชียร์ให้ไปหน้าขาย
    if (pathname.startsWith('/admin/dashboard') && role !== 'admin' && !isVet(role)) {
      return NextResponse.redirect(new URL(homePath(role), request.url))
    }

    // สัตวแพทย์: ทำงานคลินิก + ดูสินค้า/สต็อค/ลูกค้าได้ แต่ไม่ยุ่งกับการขาย/จัดซื้อ/เงิน
    // (RLS ฝั่ง DB กันการเขียนไว้อีกชั้น — ตรงนี้แค่ไม่ให้หลงเข้าหน้าที่ใช้ไม่ได้)
    const vetBlockedPaths = ['/pos', '/admin/stock-count', '/admin/receiving', '/admin/suppliers', '/admin/shift', '/admin/daily', '/admin/documents', '/admin/orders', '/admin/booth']
    if (isVet(role) && !vetPlusAllowed && vetBlockedPaths.some((p) => pathname === p || pathname.startsWith(p + '/'))) {
      return NextResponse.redirect(new URL(homePath(role), request.url))
    }
  }

  return supabaseResponse
}

export const config = {
  // ไฟล์นิ่งไม่ต้องเช็คล็อกอิน — ทุก request ที่เข้า proxy เสียเวลาไปคุยกับ Supabase Auth หนึ่งรอบ
  matcher: ['/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)'],
}
