import { redirect } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireAcuUser, vetCustomerIds } from '@/lib/acu/server'
import OwnersClient, { type OwnerRow } from './OwnersClient'

export default async function AcuOwnersPage() {
  const user = await requireAcuUser()
  if (!user.isVet) redirect('/admin/customers')
  const ids = await vetCustomerIds(user.userId)
  const { data } = ids.length
    ? await createAdminClient().from('customers').select('id, name, last_name, phone, address, hn, pets(id, name, species, active)').in('id', ids).order('name')
    : { data: [] }
  return <OwnersClient owners={(data ?? []) as OwnerRow[]} />
}
