import { getSuppliers, getVendorSummary } from '../actions'
import VendorList from '../VendorList'
import YearTabs, { parseYear } from '../YearTabs'
import { formatBaht } from '@/lib/tax/types'

export default async function TaxVendorsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const year = parseYear((await searchParams).year)
  const [vendors, suppliers] = await Promise.all([getVendorSummary(year), getSuppliers()])
  const total = vendors.reduce((s, v) => s + v.total, 0)

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-gray-900">รายจ่ายแยกตามบริษัท</h2>
        <YearTabs base="/admin/tax/vendors" year={year} />
      </div>
      {vendors.length === 0 ? (
        <div className="text-sm text-gray-400 py-10 text-center">ยังไม่มีรายจ่ายที่ยืนยันแล้วในปีนี้</div>
      ) : (
        <>
          <VendorList vendors={vendors} suppliers={suppliers} year={year} />
          <div className="flex items-center justify-between bg-white rounded-xl shadow-sm border border-gray-100 px-4 py-3">
            <span className="text-sm font-medium text-gray-600">รวมทั้งหมด</span>
            <span className="font-bold text-red-600">฿{formatBaht(total)}</span>
          </div>
        </>
      )}
    </div>
  )
}
