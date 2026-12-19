import Link from 'next/link'
import { listTransactions, countByStatus, getSuppliers } from '../actions'
import { displayVendor, formatBaht, suspiciousDate, type TaxTransactionStatus } from '@/lib/tax/types'

function safeFrom(from?: string) {
  return from && from.startsWith('/admin/tax') ? from : null
}

export default async function TaxTransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; supplier?: string; vendor?: string; from?: string }>
}) {
  const { status, supplier, vendor, from } = await searchParams
  const byCompany = !!supplier || !!vendor
  // ค่าเริ่มต้น = คิวรอตรวจ · ?status=all ทั้งหมด · ?status=duplicate กองอาจซ้ำ · กรองบริษัท = ทุกสถานะของบริษัทนั้น
  const showAll = status === 'all' || (byCompany && status !== 'pending' && status !== 'duplicate')
  const filterStatus: TaxTransactionStatus | undefined = showAll ? undefined : status === 'duplicate' ? 'duplicate' : 'pending'

  // ส่งหน้าที่มาให้ฟอร์ม เพื่อบันทึกแล้วกลับมาที่เดิม — คิวรอตรวจปกติไม่ส่ง เพราะยืนยันแล้วควรไปใบถัดไปเลย
  const params = new URLSearchParams()
  if (status) params.set('status', status)
  if (supplier) params.set('supplier', supplier)
  else if (vendor) params.set('vendor', vendor)
  if (from) params.set('from', from)
  const filtered = byCompany || status === 'all' || status === 'duplicate'
  const detailQuery = filtered ? `?from=${encodeURIComponent(`/admin/tax/transactions?${params}`)}` : ''
  const backHref = safeFrom(from)

  const [transactions, duplicateCount, suppliers] = await Promise.all([
    listTransactions({
      ...(filterStatus ? { status: filterStatus } : {}),
      ...(supplier ? { supplier } : vendor ? { vendor } : {}),
    }),
    countByStatus('duplicate'),
    supplier ? getSuppliers() : Promise.resolve([]),
  ])
  const companyLabel = supplier ? suppliers.find((s) => s.id === supplier)?.name ?? '(ซัพพลายเออร์ถูกลบแล้ว)' : vendor ? `${vendor} (ยังไม่ผูกซัพพลายเออร์)` : null

  const tab = (active: boolean) =>
    `px-3 py-1.5 rounded-lg ${active ? 'bg-[#C4865A] text-white' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`

  return (
    <div className="space-y-4">
      {companyLabel && (
        <div className="space-y-2">
          <div className="flex items-center justify-between rounded-lg border border-[#F0E4D4] bg-[#FDF6EE] px-4 py-2 text-sm">
            <span className="text-[#7A4E2D]">กรองตามบริษัท: <span className="font-semibold">{companyLabel}</span></span>
            <Link href="/admin/tax/transactions" className="text-gray-500 hover:text-gray-900">ล้างตัวกรอง ✕</Link>
          </div>
          {backHref && (
            <Link href={backHref} className="inline-block text-sm font-medium text-gray-500 hover:text-gray-900">← กลับไปหน้าแยกตามบริษัท</Link>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2 text-sm font-medium">
          <Link href="/admin/tax/transactions" className={tab(filterStatus === 'pending')}>รอตรวจสอบ</Link>
          <Link href="/admin/tax/transactions?status=duplicate" className={tab(filterStatus === 'duplicate')}>
            อาจซ้ำ{duplicateCount > 0 ? ` (${duplicateCount})` : ''}
          </Link>
          <Link href="/admin/tax/transactions?status=all" className={tab(showAll && !byCompany)}>ทั้งหมด</Link>
        </div>
        <Link href="/admin/tax/transactions/new" className="rounded-lg bg-[#C4865A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#b0754c]">
          + เพิ่มรายการ
        </Link>
      </div>

      {filterStatus === 'duplicate' && (
        <p className="text-xs text-gray-500">
          เอกสารที่ยอดและวันที่ตรงกับรายการเดิมจะพักไว้ที่นี่ ยังไม่นับเป็นรายจ่าย — เปิดแต่ละรายการเพื่อเทียบกับรายการเดิม
        </p>
      )}

      {transactions.length === 0 ? (
        <div className="text-sm text-gray-400 py-10 text-center">
          {filterStatus === 'duplicate' ? 'ไม่มีรายการที่ต้องตรวจว่าซ้ำ' : filterStatus === 'pending' ? 'ไม่มีรายการรอตรวจสอบ' : 'ยังไม่มีรายการ'}
        </div>
      ) : (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 divide-y divide-gray-50">
          {transactions.map((t) => {
            const dateWarn = t.status !== 'duplicate' ? suspiciousDate(t.transaction_date) : null
            return (
              <Link
                key={t.id}
                href={`/admin/tax/transactions/${t.id}${detailQuery}`}
                className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-[#FDF6EE]"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-gray-900 break-words">{displayVendor(t) || t.category || '(ไม่ระบุ)'}</div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    {t.status === 'pending' && <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">รอตรวจสอบ</span>}
                    {t.status === 'duplicate' && <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-orange-100 text-orange-800">อาจซ้ำ</span>}
                    {t.status === 'attached' && <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">เอกสารประกอบ ไม่นับยอด</span>}
                    {t.purchase && <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-[#F0E4D4] text-[#7A4E2D]">{t.purchase.purchase_number}</span>}
                    {t.type === 'expense' && !t.supplier && t.status !== 'duplicate' && t.status !== 'attached' && <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">ยังไม่ผูกบริษัท</span>}
                    {t.source === 'telegram' && <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-sky-50 text-sky-700">Telegram</span>}
                    {dateWarn && <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-red-50 text-red-700">⚠ {dateWarn}</span>}
                  </div>
                  <div className="text-xs text-gray-500 mt-1">
                    {new Date(t.transaction_date).toLocaleDateString('th-TH')} · {t.category || '-'}
                  </div>
                </div>
                <div className={`shrink-0 whitespace-nowrap font-semibold ${t.status === 'duplicate' || t.status === 'attached' ? 'text-gray-400 line-through' : t.type === 'income' ? 'text-[#7A4E2D]' : 'text-red-600'}`}>
                  {t.type === 'income' ? '+' : '-'}฿{formatBaht(t.amount)}
                </div>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
