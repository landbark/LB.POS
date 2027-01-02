import { getPurchaseDocStatuses, getUnlinkedDocs } from '../actions'
import PurchaseStatusList from '../PurchaseStatusList'

export default async function TaxPurchasesPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { show } = await searchParams
  const [purchases, unlinked] = await Promise.all([getPurchaseDocStatuses(), getUnlinkedDocs()])
  const filter = show === 'complete' || show === 'all' ? show : 'missing'
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold text-gray-900">เอกสารของใบนำเข้า</h2>
      <p className="text-xs text-gray-500">
        ใบนำเข้าใน POS แต่ละใบได้ใบกำกับภาษี / ใบเสร็จ ครบตามยอดแล้วหรือยัง — นับจากเอกสารที่ผูกไว้ (ส่งรูปเข้าบอท แล้วเลือกใบนำเข้าตอนตรวจ หรือกด &ldquo;ผูก&rdquo; จากรายการแนะนำด้านล่าง)
      </p>
      <PurchaseStatusList purchases={purchases} unlinked={unlinked} filter={filter} />
    </div>
  )
}
