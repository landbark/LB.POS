import { notFound } from 'next/navigation'
import { getCase, publicLink, requireAcuUser, signedUrls } from '@/lib/acu/server'
import CaseDetail from './CaseDetail'

export default async function AcuCasePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAcuUser()
  const c = await getCase(user, (await params).id)
  if (!c) notFound()
  const urls = await signedUrls([c.deposit_slip_path])
  return (
    <CaseDetail
      c={c}
      isVet={user.isVet} isAdmin={user.isAdmin}
      slipUrl={c.deposit_slip_path ? urls.get(c.deposit_slip_path) ?? null : null}
      link={publicLink(c.public_token)}
    />
  )
}
