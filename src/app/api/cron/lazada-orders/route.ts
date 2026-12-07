import { NextResponse, type NextRequest } from 'next/server'
import { LazadaNotConnected } from '@/lib/lazada-sync'
import { notifyUnbilledLazadaOrders } from '@/lib/lazada-orders'

// ยิงโดย worker ตั้งเวลา (ดู workers/cron/) วันละครั้งก่อนนับส่งเวร 17.00
// เทียบออเดอร์ Lazada กับบิลช่องทาง Lazada ใน POS แล้วเตือนทาง Telegram ถ้ามีออเดอร์ที่ยังไม่เปิดบิล
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  try {
    return NextResponse.json({ lazada: await notifyUnbilledLazadaOrders() })
  } catch (err) {
    if (err instanceof LazadaNotConnected) {
      return NextResponse.json({ lazada: { skipped: err.message } })
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'unknown error' },
      { status: 500 }
    )
  }
}
