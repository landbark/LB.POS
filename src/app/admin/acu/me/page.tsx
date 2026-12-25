import { redirect } from 'next/navigation'
import { getOwnVet, requireAcuUser, signedUrls } from '@/lib/acu/server'
import VetSettings from './VetSettings'

export default async function AcuMePage() {
  const user = await requireAcuUser()
  if (!user.isVet) redirect('/admin/acu')
  const vet = await getOwnVet(user)
  const urls = await signedUrls([vet.photo_path, vet.bank_doc_path, vet.cert_doc_path])
  const url = (p: string | null) => (p ? urls.get(p) ?? null : null)
  return <VetSettings vet={vet} photoUrl={url(vet.photo_path)} bankUrl={url(vet.bank_doc_path)} certUrl={url(vet.cert_doc_path)} />
}
