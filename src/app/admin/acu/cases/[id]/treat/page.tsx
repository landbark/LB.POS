import { notFound, redirect } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { getCase, requireAcuUser } from '@/lib/acu/server'
import type { AcuRecord } from '@/lib/acu/types'
import type { Diagnosis, Visit, VisitAttachment } from '@/lib/types'
import TreatForm, { type HistoryRow } from './TreatForm'

export default async function AcuTreatPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAcuUser()
  const { id } = await params
  const c = await getCase(user, id)
  if (!c) notFound()
  if (!c.visit_id) redirect(`/admin/acu/cases/${id}`)

  const admin = createAdminClient()
  const [{ data: visit }, { data: acu }, { data: history }, { data: files }, catalog] = await Promise.all([
    admin.from('visits').select('*, visit_diagnoses(diagnoses(*))').eq('id', c.visit_id).single(),
    admin.from('visit_acupuncture').select('*').eq('visit_id', c.visit_id).maybeSingle(),
    admin.from('visits')
      .select('id, visit_date, kind, weight, healthy, diagnosis, treatment, visit_diagnoses(diagnoses(*)), visit_acupuncture(points, pattern, response)')
      .eq('pet_id', c.pet_id).neq('id', c.visit_id).neq('status', 'cancelled')
      .order('visit_date', { ascending: false }).limit(10),
    admin.from('visit_attachments').select('*').eq('visit_id', c.visit_id).order('created_at'),
    fetchAll<Diagnosis>((from, to) => admin.from('diagnoses').select('*').order('name').order('id').range(from, to)),
  ])
  if (!visit) notFound()

  let attachments = (files ?? []) as VisitAttachment[]
  if (attachments.length > 0) {
    const { data: signed } = await admin.storage.from('visit-attachments').createSignedUrls(attachments.map((a) => a.path), 60 * 60 * 2)
    const byPath = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]))
    attachments = attachments.map((a) => ({ ...a, url: byPath.get(a.path) ?? null }))
  }

  return (
    <TreatForm
      c={c} visit={visit as Visit} acu={(acu as AcuRecord | null) ?? null}
      history={(history ?? []) as unknown as HistoryRow[]} attachments={attachments} catalog={catalog}
      userId={user.userId} role={user.role} readOnly={!user.isVet || c.status === 'cancelled'}
    />
  )
}
