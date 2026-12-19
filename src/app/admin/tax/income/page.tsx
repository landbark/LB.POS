import { getMonthlyIncome } from '../actions'
import MonthlyIncomeForm from '../MonthlyIncomeForm'
import YearTabs, { parseYear } from '../YearTabs'

export default async function TaxIncomePage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const year = parseYear((await searchParams).year)
  const monthly = await getMonthlyIncome(year)
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-gray-900">ยอดขายรายเดือน</h2>
        <YearTabs base="/admin/tax/income" year={year} />
      </div>
      <p className="text-xs text-gray-500">
        ตั้งแต่ พ.ย. 2569 เงินสด / โอน / คิวอาร์ / บัตร ดึงจากบิลใน POS อัตโนมัติ (หน้าร้าน + ออกบูธ + เว็บร้าน ไม่รวมบิลที่ยกเลิก
        และหักเงินคืนลูกค้า) — Shopee / Lazada กรอกเองจากเอกสารของแพลตฟอร์ม เดือนก่อนหน้ากรอกเองทั้งหมด
        ยอดนี้ใช้เป็นรายได้ในหน้าสรุปภาษี
      </p>
      <MonthlyIncomeForm key={year} year={year} initial={monthly} />
    </div>
  )
}
