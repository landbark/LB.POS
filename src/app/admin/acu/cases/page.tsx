import Link from '@/components/ProgressLink'
import { listCases, requireAcuUser } from '@/lib/acu/server'
import CaseList from '../CaseList'

const TABS = [
  { key: 'open', label: 'กำลังดำเนินการ', status: ['offered', 'accepted', 'confirmed'] },
  { key: 'done', label: 'เสร็จแล้ว', status: ['done'] },
  { key: 'off', label: 'ไม่รับ / ยกเลิก', status: ['declined', 'cancelled'] },
]

export default async function AcuCasesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireAcuUser()
  const { tab } = await searchParams
  const current = TABS.find((t) => t.key === tab) ?? TABS[0]
  const cases = await listCases(user, { status: current.status, ascending: current.key === 'open' })
  return (
    <div className="max-w-4xl">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h1 className="text-2xl font-bold text-gray-900">{user.isVet ? 'งานนัด / รักษา' : 'งานฝังเข็มตามบ้าน'}</h1>
        <Link href="/admin/acu/cases/new" className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-lg">+ เปิดงานใหม่</Link>
      </div>
      <div className="flex gap-1 mb-3 overflow-x-auto">
        {TABS.map((t) => (
          <Link key={t.key} href={`/admin/acu/cases?tab=${t.key}`}
            className={`text-sm px-3 py-1.5 rounded-lg whitespace-nowrap ${t.key === current.key ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>{t.label}</Link>
        ))}
      </div>
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 px-4 py-1">
        <CaseList cases={cases} showVet={!user.isVet} empty="ไม่มีรายการ" />
      </div>
    </div>
  )
}
