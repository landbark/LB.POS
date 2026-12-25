import { notFound, redirect } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { listCases, requireAcuUser, vetHasCustomer } from '@/lib/acu/server'
import type { Pet } from '@/lib/types'
import PetView, { type PetVisit } from './PetView'

export default async function AcuPetPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAcuUser()
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  if (!user.isVet) redirect(`/admin/pets/${id}`)
  const admin = createAdminClient()
  const { data: pet } = await admin.from('pets').select('*, customers(id, name, full_name, phone)').eq('id', id).maybeSingle()
  if (!pet || !(await vetHasCustomer(user.userId, pet.customer_id))) notFound()
  const [{ data: visits }, cases, { data: breeds }] = await Promise.all([
    admin.from('visits').select('id, visit_number, visit_date, kind, weight, healthy, diagnosis, treatment, visit_diagnoses(diagnoses(*)), visit_acupuncture(points, response)')
      .eq('pet_id', id).neq('status', 'cancelled').order('visit_date', { ascending: false }).limit(50),
    listCases(user, { petId: id }),
    admin.from('breeds').select('species, name').order('name'),
  ])
  const caseByVisit = Object.fromEntries(cases.filter((c) => c.visit_id).map((c) => [c.visit_id!, c.id]))
  return <PetView pet={pet as unknown as Pet} visits={(visits ?? []) as unknown as PetVisit[]} caseByVisit={caseByVisit} breeds={breeds ?? []} />
}
