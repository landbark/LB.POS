import { NextResponse, type NextRequest } from 'next/server'
import { getCustomerSession } from '@/lib/customer-session'
import { createAdminClient } from '@/lib/supabase/admin'
import { clientIp, rateLimit } from '@/lib/rate-limit'
import { applyPoints } from '@/lib/points'
import { claimBlock } from '@/lib/pointsClaim'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const BLOCK_MESSAGE: Record<string, string> = {
  cancelled: 'บิลนี้ถูกยกเลิกแล้ว',
  'not-store': 'บิลนี้ไม่ได้ซื้อที่หน้าร้าน',
  'no-points': 'บิลนี้ไม่มีแต้มให้รับ',
  expired: 'เลยเวลารับแต้มของบิลนี้แล้ว',
  taken: 'บิลนี้รับแต้มไปแล้ว',
  returned: 'บิลนี้มีการคืนสินค้า รับแต้มผ่าน QR ไม่ได้ — แจ้งพนักงานที่ร้านได้เลย',
}

/**
 * ลูกค้ากดรับแต้มของบิลที่ไม่ได้ผูกชื่อตอนขาย (สแกน QR จากจอสอง/ใบเสร็จ) — ดู lib/pointsClaim.ts
 *
 * แต้มเข้าบัญชีที่ LINE นี้ผูกอยู่ แม้ร้านยังไม่ได้ยืนยันบัญชี (คนที่จับจองเบอร์คนอื่นไว้
 * ก็แค่เติมแต้มให้เจ้าของเบอร์ตัวจริง ไม่ได้อะไรเอง เพราะยังเห็น/ใช้แต้มไม่ได้)
 */
export async function POST(request: NextRequest) {
  const session = await getCustomerSession()
  if (!session) {
    return NextResponse.json({ error: 'กรุณาเข้าสู่ระบบด้วย LINE ก่อน' }, { status: 401 })
  }

  const limited = await rateLimit(`shop-claim:${clientIp(request)}`, { limit: 20, windowMs: 10 * 60_000 })
  if (!limited.ok) {
    return NextResponse.json(
      { error: 'ลองหลายครั้งเกินไป กรุณารอสักครู่' },
      { status: 429, headers: { 'Retry-After': String(limited.retryAfterSeconds) } }
    )
  }

  const body = await request.json().catch(() => ({}))
  const txId = String(body.txId ?? '')
  if (!UUID.test(txId)) return NextResponse.json({ error: 'ไม่พบบิลนี้' }, { status: 404 })

  const admin = createAdminClient()
  const { data: tx } = await admin
    .from('transactions')
    .select('id, transaction_number, status, sales_channel, points_earned, created_at, customer_id, total')
    .eq('id', txId)
    .maybeSingle()
  if (!tx) return NextResponse.json({ error: 'ไม่พบบิลนี้' }, { status: 404 })

  // กดซ้ำหลังรับไปแล้ว (เน็ตช้าแล้วกดสองที) — ตอบว่าสำเร็จ ไม่ใช่ error
  if (tx.customer_id === session.id) {
    return NextResponse.json({ ok: true, already: true, points: tx.points_earned })
  }

  const block = claimBlock(tx)
  if (block) return NextResponse.json({ error: BLOCK_MESSAGE[block] }, { status: 409 })

  // คืนของไปแล้วบางส่วน แต้มเต็มใบจะเกินของที่ซื้อจริง — ให้พนักงานจัดการเอง
  const { count: returns } = await admin
    .from('returns')
    .select('id', { count: 'exact', head: true })
    .eq('transaction_id', tx.id)
  if (returns) return NextResponse.json({ error: BLOCK_MESSAGE.returned }, { status: 409 })

  // ผูกแบบมีเงื่อนไข customer_id ยังว่าง — สองเครื่องสแกนพร้อมกัน มีแค่เครื่องเดียวที่ได้
  const { data: won } = await admin
    .from('transactions')
    .update({ customer_id: session.id, points_claimed_at: new Date().toISOString() })
    .eq('id', tx.id)
    .is('customer_id', null)
    .select('id')
    .maybeSingle()
  if (!won) return NextResponse.json({ error: BLOCK_MESSAGE.taken }, { status: 409 })

  // ก้อนแต้มนับอายุจากวันที่ซื้อ ไม่ใช่วันที่สแกน — เหมือนพนักงานใส่ชื่อตอนขาย
  const balance = await applyPoints(admin, session.id, {
    earn: tx.points_earned,
    transactionId: tx.id,
    at: tx.created_at,
  })
  if (balance === null) {
    // ออกแต้มไม่สำเร็จ — ปลดบิลคืน ลูกค้าจะได้สแกนใหม่ได้ ไม่ค้างเป็นบิลผูกแล้วแต่ไม่มีแต้ม
    await admin.from('transactions').update({ customer_id: null, points_claimed_at: null }).eq('id', tx.id)
    return NextResponse.json({ error: 'รับแต้มไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' }, { status: 500 })
  }

  // ยอดซื้อสะสม — ตอนขายไม่ได้บวกเพราะไม่รู้ว่าใคร
  const { data: c } = await admin.from('customers').select('total_spent').eq('id', session.id).maybeSingle()
  if (c) {
    await admin
      .from('customers')
      .update({ total_spent: Number(c.total_spent ?? 0) + Number(tx.total ?? 0) })
      .eq('id', session.id)
  }

  return NextResponse.json({ ok: true, points: tx.points_earned, balance, verified: session.verified })
}
