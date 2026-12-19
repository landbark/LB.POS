import Link from 'next/link'
import { getMonthlySalary } from '../actions'
import YearTabs, { parseYear } from '../YearTabs'
import { formatBaht, MONTH_NAMES } from '@/lib/tax/types'

export default async function TaxSalaryPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const year = parseYear((await searchParams).year)
  const salary = await getMonthlySalary(year)
  const total = salary.reduce((s, m) => s + m.amount, 0)
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-gray-900">เงินเดือนพนักงาน (สำหรับภาษี)</h2>
        <YearTabs base="/admin/tax/salary" year={year} />
      </div>
      <p className="text-xs text-gray-500">
        ดึงจาก{' '}
        <Link href="/admin/payroll" className="font-semibold text-[#C4865A] underline">หน้าเงินเดือน</Link>{' '}
        ของ POS — ยอดรวมก่อนหักประกันสังคม/เบิกล่วงหน้า นับรวมในรายจ่ายและการคำนวณภาษี (แบบหักตามจริง) อัตโนมัติ
        จะแก้ยอดให้แก้ที่หน้าเงินเดือน
      </p>
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 divide-y divide-gray-50">
        {salary.map((m) => (
          <div key={m.month} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
            <span className="text-gray-700">
              {MONTH_NAMES[m.month - 1]}
              {m.status === 'draft' && <span className="ml-2 text-[11px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">ยังไม่จ่าย</span>}
            </span>
            <span className={m.status ? 'font-semibold text-red-600' : 'text-gray-300'}>{m.status ? `฿${formatBaht(m.amount, 2)}` : '—'}</span>
          </div>
        ))}
        <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm font-semibold">
          <span className="text-gray-700">รวมทั้งปี</span>
          <span className="text-red-600">฿{formatBaht(total, 2)}</span>
        </div>
      </div>
    </div>
  )
}
