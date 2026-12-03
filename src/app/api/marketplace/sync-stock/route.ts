import { NextResponse } from 'next/server'
import { getStaff, getAdmin } from '@/lib/require-staff'
import { syncLazadaStock, LazadaNotConnected } from '@/lib/lazada-sync'

// ดันสต็อกขึ้นมาร์เก็ตเพลสทันที
//
// แยกเป็น route ของตัวเองเพราะหน้าขายตัดสต็อกจากเบราว์เซอร์ (PaymentModal) แต่การคุยกับ
// Lazada ต้องใช้ App Secret + service role ซึ่งอยู่ฝั่งเซิร์ฟเวอร์เท่านั้น
// หน้าขายเรียกแบบไม่รอผล — ถ้าตรงนี้พลาด รอบกวาดตอนเช้าตามเก็บให้เอง บิลไม่ควรค้างเพราะ Lazada
//
// { productIds: [...] } = เฉพาะสินค้าที่เพิ่งขาย (พนักงานเรียกได้)
// { all: true }         = เทียบใหม่ทั้งร้าน ใช้เวลานาน จึงให้แอดมินกดจากหน้าตั้งค่าเท่านั้น
export async function POST(request: Request) {
  const staff = await getStaff()
  if (!staff) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  let body: { productIds?: unknown; all?: unknown }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return NextResponse.json({ error: 'body ไม่ใช่ JSON' }, { status: 400 })
  }

  let productIds: string[] | undefined
  if (body.all === true) {
    if (!(await getAdmin())) {
      return NextResponse.json({ error: 'ซิงค์ทั้งร้านได้เฉพาะแอดมิน' }, { status: 403 })
    }
  } else {
    productIds = Array.isArray(body.productIds)
      ? body.productIds.filter((id): id is string => typeof id === 'string')
      : []
    if (productIds.length === 0) {
      return NextResponse.json({ error: 'ไม่มี productIds' }, { status: 400 })
    }
  }

  try {
    return NextResponse.json(await syncLazadaStock(productIds))
  } catch (err) {
    if (err instanceof LazadaNotConnected) return NextResponse.json({ skipped: err.message })
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'unknown error' },
      { status: 500 }
    )
  }
}
