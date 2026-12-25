import { notFound } from 'next/navigation'
import { getCase, publicLink, requireAcuUser, signedUrls } from '@/lib/acu/server'
import CaseDetail from './CaseDetail'

export default async function AcuCasePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAcuUser()
  const c = await getCase(user, (await params).id)
  if (!c) notFound()
  const urls = await signedUrls([c.deposit_slip_path])
  // ส่วนแบ่งเป็นเรื่องระหว่างหมอกับเจ้าของร้าน พนักงานอื่นไม่ต้องเห็น
  const showShare = user.isVet || user.isAdmin
  return (
    <CaseDetail
      c={showShare ? c : { ...c, share_pct: 0, share_amount: 0 }}
      isVet={user.isVet} isAdmin={user.isAdmin} showShare={showShare}
      slipUrl={c.deposit_slip_path ? urls.get(c.deposit_slip_path) ?? null : null}
      link={publicLink(c.public_token)}
    />
  )
}
