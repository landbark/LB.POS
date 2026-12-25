import { redirect } from 'next/navigation'
import Link from '@/components/ProgressLink'
import { getCase, getOwnVet, listCases, requireAcuUser } from '@/lib/acu/server'
import CaseList from '../CaseList'
import Checkout from './Checkout'

export default async function AcuPosPage({ searchParams }: { searchParams: Promise<{ case?: string }> }) {
  const user = await requireAcuUser()
  if (!user.isVet) redirect('/admin/acu/cases')
  const { case: id } = await searchParams
  const c = id ? await getCase(user, id) : null

  if (c && ['accepted', 'confirmed', 'done'].includes(c.status)) {
    const vet = await getOwnVet(user)
    const bank = vet.bank_status === 'approved'
      ? { name: vet.bank_name!, no: vet.bank_account_no!, owner: vet.bank_account_name! } : null
    // key = เปิดงานอื่นต่อ ฟอร์มต้องเริ่มใหม่ ไม่ค้างยอดของงานก่อน
    return <Checkout key={c.id} c={c} bank={bank} />
  }

  const cases = await listCases(user, { status: ['accepted', 'confirmed'], ascending: true })
  return (
    <div className="max-w-2xl">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h1 className="text-2xl font-bold text-gray-900">หน้าขาย</h1>
        <Link href="/admin/acu/cases/new" className="border border-gray-300 text-gray-600 text-sm px-3 py-2 rounded-lg hover:bg-gray-50">+ เปิดงานใหม่</Link>
      </div>
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 px-4 py-2">
        <p className="text-sm text-gray-500 pt-2">เลือกงานที่จะเก็บเงิน</p>
        <CaseList cases={cases} empty="ไม่มีงานที่รอเก็บเงิน" href={(x) => `/admin/acu/pos?case=${x.id}`} />
      </div>
    </div>
  )
}
