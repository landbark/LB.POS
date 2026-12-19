import { getMonthlySalary } from '../actions'
import MonthlySalaryForm from '../MonthlySalaryForm'
import YearTabs, { parseYear } from '../YearTabs'

export default async function TaxSalaryPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const year = parseYear((await searchParams).year)
  const salary = await getMonthlySalary(year)
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-gray-900">เงินเดือนพนักงาน (สำหรับภาษี)</h2>
        <YearTabs base="/admin/tax/salary" year={year} />
      </div>
      <p className="text-xs text-gray-500">
        ยอดเงินเดือนพนักงานรวมแต่ละเดือน — นับรวมในรายจ่ายและการคำนวณภาษี (แบบหักตามจริง) อัตโนมัติ
      </p>
      <MonthlySalaryForm key={year} year={year} initial={salary} />
    </div>
  )
}
