import { redirect } from 'next/navigation'
import { listVets, requireAcuUser, signedUrls } from '@/lib/acu/server'
import VetsAdmin from './VetsAdmin'

export default async function AcuVetsPage() {
  const user = await requireAcuUser()
  if (!user.isAdmin) redirect('/admin/acu')
  const vets = await listVets()
  const urls = await signedUrls(vets.flatMap((v) => [v.bank_doc_path, v.cert_doc_path]))
  return <VetsAdmin vets={vets} urls={Object.fromEntries(urls)} />
}
