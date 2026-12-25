import { createAdminClient } from '@/lib/supabase/admin'
import { getOwnVet, listVets, requireAcuUser, vetHasCustomer } from '@/lib/acu/server'
import { docsApproved, isReady, type AcuVet } from '@/lib/acu/types'
import type { PetOption } from '../../actions'
import NewCaseForm, { type VetOption } from './NewCaseForm'

export default async function NewAcuCasePage({ searchParams }: { searchParams: Promise<{ pet?: string; date?: string }> }) {
  const user = await requireAcuUser()
  const { pet: petId, date } = await searchParams

  const option = (v: AcuVet, name: string): VetOption => ({
    user_id: v.user_id, name, fee: Number(v.fee), travel_mode: v.travel_mode,
    travel_fixed_fee: v.travel_fixed_fee === null ? null : Number(v.travel_fixed_fee),
  })
  let vets: VetOption[]
  let blocked: string | null = null
  if (user.isVet) {
    const own = await getOwnVet(user)
    vets = [option(own, own.display_name ?? '')]
    if (!docsApproved(own)) blocked = 'เปิดงานได้หลังเจ้าของร้านอนุมัติบัญชีรับเงินและใบ certificate ของคุณ'
  } else {
    vets = (await listVets()).filter(isReady).map((v) => option(v, v.profile_name))
    if (vets.length === 0) blocked = 'ยังไม่มีหมอที่พร้อมรับงาน (ต้องอนุมัติบัญชี + ใบ certificate แล้ว และหมอเปิดรับงานอยู่)'
  }

  // มาจากปุ่ม "นัดครั้งถัดไป" / หน้าสัตว์ — เลือกสัตว์ไว้ให้เลย
  let initialPet: PetOption | null = null
  if (petId && /^[0-9a-f-]{36}$/i.test(petId)) {
    const { data } = await createAdminClient().from('pets')
      .select('id, name, hn, species, breed, customer_id, customers(id, name, full_name, phone, address)').eq('id', petId).maybeSingle()
    if (data && (!user.isVet || (await vetHasCustomer(user.userId, data.customer_id)))) {
      const c = data.customers as unknown as { id: string; name: string; full_name: string | null; phone: string; address: string | null }
      initialPet = { id: data.id, name: data.name, hn: data.hn, species: data.species, breed: data.breed, customer: { id: c.id, name: c.full_name || c.name, phone: c.phone, address: c.address } }
    }
  }

  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-bold text-gray-900 mb-4">เปิดงานฝังเข็มตามบ้าน</h1>
      {blocked
        ? <p className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-xl px-4 py-3">{blocked}</p>
        : <NewCaseForm vets={vets} isVet={user.isVet} initialPet={initialPet} initialDate={/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ? date! : ''} />}
    </div>
  )
}
