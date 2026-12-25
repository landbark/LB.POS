import { redirect } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireAcuUser, vetCustomerIds } from '@/lib/acu/server'
import type { Pet } from '@/lib/types'
import PetsClient from './PetsClient'

export default async function AcuPetsPage({ searchParams }: { searchParams: Promise<{ add?: string }> }) {
  const user = await requireAcuUser()
  if (!user.isVet) redirect('/admin/pets')
  const { add } = await searchParams
  const admin = createAdminClient()
  const ids = await vetCustomerIds(user.userId)
  const [{ data: pets }, { data: owners }, { data: breeds }] = await Promise.all([
    ids.length ? admin.from('pets').select('*, customers(id, name, full_name, phone)').in('customer_id', ids).eq('active', true).order('name') : { data: [] },
    ids.length ? admin.from('customers').select('id, name, full_name').in('id', ids).order('name') : { data: [] },
    admin.from('breeds').select('species, name').order('name'),
  ])
  return (
    <PetsClient
      key={add ?? ''} pets={(pets ?? []) as unknown as Pet[]} breeds={breeds ?? []}
      owners={(owners ?? []).map((o) => ({ id: o.id, name: o.full_name || o.name }))}
      addFor={add && ids.includes(add) ? add : null}
    />
  )
}
