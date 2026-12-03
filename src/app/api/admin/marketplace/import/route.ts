import { NextResponse } from 'next/server'
import { getAdmin } from '@/lib/require-staff'
import { importLazadaListings, LazadaNotConnected } from '@/lib/lazada-sync'

// ดึงประกาศจาก Lazada มาจับคู่กับสินค้าใน POS ด้วย SKU — กดจากหน้าตั้งค่า
// ต้องกดใหม่ทุกครั้งที่ลงประกาศเพิ่ม/ปิดประกาศบน Lazada เพราะลิงก์ถูกเก็บไว้ใน POS
export async function POST() {
  if (!(await getAdmin())) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  try {
    const result = await importLazadaListings()
    return NextResponse.json({
      ...result,
      // ส่งแค่ตัวอย่างกลับไป ไม่ต้องยัดรายการยาวลง response
      unmatched: result.unmatched.slice(0, 20),
      unmatchedCount: result.unmatched.length,
    })
  } catch (err) {
    if (err instanceof LazadaNotConnected) {
      return NextResponse.json({ error: err.message }, { status: 400 })
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'unknown error' },
      { status: 500 }
    )
  }
}
