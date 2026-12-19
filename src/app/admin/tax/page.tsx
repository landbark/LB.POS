import Link from 'next/link'
import { countByStatus, getYearTotals } from './actions'
import { formatBaht } from '@/lib/tax/types'

export default async function TaxOverviewPage() {
  const year = new Date().getFullYear()
  const [pending, duplicates, { income, expense }] = await Promise.all([
    countByStatus('pending'),
    countByStatus('duplicate'),
    getYearTotals(year),
  ])

  const cards = [
    { label: 'รายรับสะสม', value: income, color: 'text-[#7A4E2D]' },
    { label: 'รายจ่ายสะสม', value: expense, color: 'text-red-600' },
    { label: 'กำไรสุทธิ', value: income - expense, color: 'text-gray-900' },
  ]

  return (
    <div className="space-y-5">
      <h2 className="text-lg font-semibold text-gray-900">ภาพรวมปี {year + 543}</h2>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {cards.map((c) => (
          <div key={c.label} className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
            <div className="text-xs font-medium text-gray-500">{c.label}</div>
            <div className={`text-xl font-bold mt-0.5 ${c.color}`}>฿{formatBaht(c.value)}</div>
          </div>
        ))}
      </div>

      {pending > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <div className="font-semibold text-amber-900">มีรายการรอตรวจสอบ {pending} รายการ (จากรูปบิลที่ส่งเข้าบอท)</div>
          <Link href="/admin/tax/transactions" className="text-sm font-semibold text-[#C4865A] hover:underline">ไปตรวจสอบ →</Link>
        </div>
      )}

      {duplicates > 0 && (
        <div className="rounded-xl border border-orange-200 bg-orange-50 p-4">
          <div className="font-semibold text-orange-900">
            มีเอกสาร {duplicates} ใบที่ยอดและวันที่ตรงกับรายการเดิม (อาจเป็นเอกสารของบิลเดียวกัน) — ยังไม่นับเป็นรายจ่าย
          </div>
          <Link href="/admin/tax/transactions?status=duplicate" className="text-sm font-semibold text-[#C4865A] hover:underline">ไปเทียบเอกสาร →</Link>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Link href="/admin/tax/transactions/new" className="rounded-lg bg-[#C4865A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#b0754c]">
          + บันทึกรายการเอง
        </Link>
        <Link href="/admin/tax/income" className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">
          กรอกยอดขายรายเดือน
        </Link>
        <Link href="/admin/tax/summary" className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">
          ดูสรุปภาษี
        </Link>
      </div>
    </div>
  )
}
