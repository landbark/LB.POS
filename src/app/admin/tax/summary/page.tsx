import { getYearTotals, getTaxSettings } from '../actions'
import { calculateTax } from '@/lib/tax/calc'
import { formatBaht } from '@/lib/tax/types'
import TaxSettingsForm from '../TaxSettingsForm'
import YearTabs, { parseYear } from '../YearTabs'

export default async function TaxSummaryPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const year = parseYear((await searchParams).year)
  const [{ income, expense }, settings] = await Promise.all([getYearTotals(year), getTaxSettings()])
  const r = calculateTax({
    grossIncome: income,
    actualExpenses: expense,
    deductionMethod: settings.deduction_method,
    personalAllowance: Number(settings.personal_allowance),
    otherDeductions: Number(settings.other_deductions),
  })

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-gray-900">สรุปภาษีปี {year + 543}</h2>
        <YearTabs base="/admin/tax/summary" year={year} />
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 space-y-2 text-sm">
        <Row label="รายได้รวมทั้งปี" value={r.grossIncome} />
        <Row label={`หักค่าใช้จ่าย (${settings.deduction_method === 'flat60' ? 'เหมาจ่าย 60%' : 'ตามจริง'})`} value={-r.expenseDeduction} />
        <Row label="เงินได้หลังหักค่าใช้จ่าย" value={r.netAfterExpenses} bold />
        <Row label="หักค่าลดหย่อนรวม" value={-r.totalDeductions} />
        <Row label="เงินได้สุทธิที่ต้องเสียภาษี" value={r.netTaxableIncome} bold />
        <div className="border-t border-gray-100 my-2" />
        <Row label="ภาษีตามอัตราก้าวหน้า" value={r.progressiveTax} />
        {r.minimumTax > 0 && <Row label="ภาษีขั้นต่ำ 0.5% ของรายได้ (เงินได้เกิน 1 ล้าน/ปี)" value={r.minimumTax} />}
        <div className="border-t border-gray-100 my-2" />
        <Row label="ภาษีที่ต้องชำระโดยประมาณ" value={r.estimatedTax} bold big />
        {r.minimumTaxApplies && (
          <div className="text-xs text-amber-900 bg-amber-50 rounded-lg p-2 mt-1">ใช้ภาษีขั้นต่ำ 0.5% เพราะสูงกว่าภาษีตามอัตราก้าวหน้า</div>
        )}
      </div>

      <p className="text-xs text-gray-500">
        ประมาณการสำหรับบุคคลธรรมดา เงินได้ประเภท 40(8) เท่านั้น ไม่ใช่คำแนะนำทางกฎหมาย — ตรวจกับผู้เชี่ยวชาญด้านภาษีก่อนยื่นจริง
      </p>

      <TaxSettingsForm settings={settings} />
    </div>
  )
}

function Row({ label, value, bold, big }: { label: string; value: number; bold?: boolean; big?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-3 ${bold ? 'font-semibold' : ''} ${big ? 'text-lg' : ''}`}>
      <span className="text-gray-600">{label}</span>
      <span className={value < 0 ? 'text-red-600' : 'text-gray-900'}>
        {value < 0 ? '-' : ''}฿{formatBaht(Math.abs(value), 2)}
      </span>
    </div>
  )
}
