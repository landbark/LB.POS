import Link from 'next/link'
import { Gift, LogIn } from 'lucide-react'
import { getCustomerSession } from '@/lib/customer-session'
import { createAdminClient } from '@/lib/supabase/admin'
import { CLAIM_WINDOW_DAYS, claimBlock, claimPath } from '@/lib/pointsClaim'
import ClaimButton from './ClaimButton'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const money = (n: number) => Number(n).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// หน้าที่ลูกค้ามาถึงหลังสแกน QR รับแต้มบนจอสอง/ใบเสร็จ — ดู lib/pointsClaim.ts
export default async function ClaimPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  const tx = UUID.test(id)
    ? (
        await createAdminClient()
          .from('transactions')
          .select('id, transaction_number, status, sales_channel, points_earned, created_at, customer_id, total')
          .eq('id', id)
          .maybeSingle()
      ).data
    : null

  const session = await getCustomerSession()

  if (!tx) return <Card title="ไม่พบบิลนี้" body="QR อาจไม่ครบ ลองสแกนใหม่อีกครั้ง หรือแจ้งพนักงานที่ร้าน" />

  const date = new Date(tx.created_at).toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit',
  })
  const summary = (
    <div className="mt-4 rounded-lg bg-brand-cream/60 border border-brand-muted/30 px-4 py-3 text-sm text-brand-dark">
      <div className="flex justify-between"><span>เลขที่บิล</span><span className="font-medium">{tx.transaction_number}</span></div>
      <div className="flex justify-between mt-1"><span>วันที่</span><span>{date}</span></div>
      <div className="flex justify-between mt-1"><span>ยอดชำระ</span><span>฿{money(tx.total)}</span></div>
    </div>
  )

  if (session && tx.customer_id === session.id) {
    return (
      <Card
        title={`รับ ${tx.points_earned.toLocaleString('th-TH')} แต้มแล้ว`}
        icon
        // บัญชีที่ร้านยังไม่ยืนยันเห็นยอดแต้มไม่ได้ — บอกไว้ ไม่งั้นจะคิดว่าแต้มหาย
        body={session.verified ? undefined : 'แต้มเข้าบัญชีแล้ว จะเห็นยอดแต้มเมื่อร้านยืนยันบัญชีสมาชิกของคุณ'}
      >
        {summary}
        {session.verified && <AccountLink />}
      </Card>
    )
  }

  const block = claimBlock(tx)
  if (block) {
    const text: Record<string, string> = {
      cancelled: 'บิลนี้ถูกยกเลิกแล้ว',
      'not-store': 'บิลนี้ไม่ได้ซื้อที่หน้าร้าน',
      'no-points': 'สินค้าในบิลนี้ไม่ได้สะสมแต้ม (ค่ารักษา ค่าบริการ และยา ไม่สะสมแต้ม)',
      expired: `รับแต้มได้ภายใน ${CLAIM_WINDOW_DAYS} วันหลังซื้อ บิลนี้เลยเวลาแล้ว — แจ้งพนักงานที่ร้านได้`,
      taken: 'บิลนี้รับแต้มไปแล้ว',
    }
    return <Card title="รับแต้มไม่ได้" body={text[block]}>{summary}</Card>
  }

  const points = tx.points_earned.toLocaleString('th-TH')

  if (!session) {
    return (
      <Card title={`รับ ${points} แต้มจากบิลนี้`} icon body="เข้าสู่ระบบด้วย LINE ครั้งเดียว แต้มจะเข้าบัญชีสมาชิกของคุณทันที ครั้งแรกจะขอเบอร์โทรเพื่อสมัครหรือผูกกับสมาชิกเดิม">
        {summary}
        <Link
          href={`/api/shop/login?next=${encodeURIComponent(claimPath(tx.id))}`}
          className="mt-5 w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-[#06C755] text-white font-medium hover:opacity-90"
        >
          <LogIn size={18} /> เข้าสู่ระบบด้วย LINE
        </Link>
      </Card>
    )
  }

  return (
    <Card title={`รับ ${points} แต้มจากบิลนี้`} icon>
      {summary}
      <ClaimButton txId={tx.id} points={tx.points_earned} />
    </Card>
  )
}

function Card({ title, body, icon, children }: { title: string; body?: string; icon?: boolean; children?: React.ReactNode }) {
  return (
    <div className="max-w-lg mx-auto rounded-xl bg-white border border-brand-muted/30 p-6 text-center">
      {icon && <Gift className="mx-auto mb-2 text-brand-brown" size={36} />}
      <h1 className="text-lg font-bold text-brand-dark">{title}</h1>
      {body && <p className="mt-2 text-sm text-gray-600 leading-relaxed">{body}</p>}
      <div className="text-left">{children}</div>
    </div>
  )
}

function AccountLink() {
  return (
    <Link
      href="/account"
      className="mt-5 block w-full text-center py-3 rounded-xl bg-white border border-brand-muted/30 text-sm font-medium text-brand-dark hover:border-brand-brown"
    >
      ดูแต้มทั้งหมดของฉัน
    </Link>
  )
}
