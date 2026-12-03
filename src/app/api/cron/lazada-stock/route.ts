import { NextResponse, type NextRequest } from 'next/server'
import { syncLazadaStock, LazadaNotConnected } from '@/lib/lazada-sync'

// ยิงโดย worker ตั้งเวลา (ดู workers/cron/) — รอบกวาดเต็มวันละครั้ง
//
// ตอนปิดบิลมีการดันสต็อกให้อยู่แล้ว (ดู /api/marketplace/sync-stock) แต่ของเข้า/ปรับสต็อค/
// นับสต็อค/คืนของ ไม่ได้ผ่านทางนั้น รอบนี้จึงเทียบใหม่ทั้งร้านกันตัวเลขค้าง
// และเป็นที่ที่ต่ออายุ access_token ให้เองก่อนหมด (ensureFreshToken ทำให้ในตัว)
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  try {
    const result = await syncLazadaStock()
    return NextResponse.json({ lazada: result })
  } catch (err) {
    // ยังไม่ได้เชื่อมร้าน / ปิดซิงค์ไว้ ไม่ใช่ความผิดพลาด ไม่ต้องให้ขึ้นแดงใน observability
    if (err instanceof LazadaNotConnected) {
      return NextResponse.json({ lazada: { skipped: err.message } })
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'unknown error' },
      { status: 500 }
    )
  }
}
