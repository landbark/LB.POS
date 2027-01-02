'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'
import { linkDocument } from './actions'
import { DocFlags } from './PurchasePicker'
import { DOCUMENT_TYPE_LABEL, formatBaht, purchaseTolerance, type PurchaseDoc, type PurchaseDocStatus } from '@/lib/tax/types'

type Unlinked = PurchaseDoc & { supplier_id: string | null }

const thDate = (iso: string) => new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })
const DAY = 864e5

// เอกสารที่น่าจะเป็นของใบนำเข้านี้: บริษัทเดียวกัน วันที่เอกสาร 10 วันก่อน ถึง 45 วันหลังเปิดใบนำเข้า
// (ใบเสร็จออกตอนจ่ายเงิน เครดิต 30 วัน) — ยอดใกล้เคียงขึ้นก่อน
function candidates(p: PurchaseDocStatus, unlinked: Unlinked[]) {
  if (!p.supplier) return []
  const opened = new Date(p.created_at).getTime()
  return unlinked
    // เอกสารประกอบตามใบหลักไปเอง ไม่ต้องเสนอแยก
    .filter((d) => d.supplier_id === p.supplier!.id && d.status !== 'attached')
    .filter((d) => {
      const t = new Date(`${d.transaction_date}T00:00:00+07:00`).getTime()
      return t >= opened - 10 * DAY && t <= opened + 45 * DAY
    })
    .sort((a, b) => Math.abs(Number(a.amount) - p.total_cost) - Math.abs(Number(b.amount) - p.total_cost))
    .slice(0, 4)
}

function typeLabels(d: PurchaseDoc) {
  return d.document_types.filter((t) => t !== 'other').map((t) => DOCUMENT_TYPE_LABEL[t]).join(' / ') || 'ยังไม่ระบุชนิด'
}

export default function PurchaseStatusList({ purchases, unlinked, filter }: {
  purchases: PurchaseDocStatus[]
  unlinked: Unlinked[]
  filter: 'missing' | 'complete' | 'all'
}) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)

  const complete = (p: PurchaseDocStatus) => p.hasTaxInvoice && p.hasReceipt && p.amountCovered
  const missingCount = purchases.filter((p) => !complete(p)).length
  const shown = purchases.filter((p) => (filter === 'all' ? true : filter === 'complete' ? complete(p) : !complete(p)))

  async function link(docId: string, purchaseId: string | null) {
    setBusy(docId)
    try {
      await linkDocument(docId, purchaseId)
      toast.success(purchaseId ? 'ผูกเอกสารแล้ว' : 'ยกเลิกการผูกแล้ว')
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'เกิดข้อผิดพลาด')
    } finally {
      setBusy(null)
    }
  }

  const tab = (active: boolean) =>
    `px-3 py-1.5 rounded-lg ${active ? 'bg-[#C4865A] text-white' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 text-sm font-medium">
        <Link href="/admin/tax/purchases" className={tab(filter === 'missing')}>ยังไม่ครบ ({missingCount})</Link>
        <Link href="/admin/tax/purchases?show=complete" className={tab(filter === 'complete')}>ครบแล้ว ({purchases.length - missingCount})</Link>
        <Link href="/admin/tax/purchases?show=all" className={tab(filter === 'all')}>ทั้งหมด ({purchases.length})</Link>
      </div>

      {shown.length === 0 ? (
        <div className="text-sm text-gray-400 py-10 text-center">ไม่มีใบนำเข้าในกลุ่มนี้</div>
      ) : (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 divide-y divide-gray-100">
          {shown.map((p) => {
            const sugg = p.docs.length === 0 || !complete(p) ? candidates(p, unlinked) : []
            const diff = p.docTotal - p.total_cost
            return (
              <div key={p.id} className="px-4 py-3 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-gray-900 break-words">{p.supplier?.name ?? '(ไม่ระบุซัพพลายเออร์)'}</div>
                    <div className="text-xs text-gray-500 mt-0.5">
                      <Link href={`/print/purchase/${p.id}`} target="_blank" className="underline">{p.purchase_number}</Link>
                      {' · '}{thDate(p.created_at)}{p.status === 'pending' ? ' · ยังไม่รับของ' : ''}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-semibold text-gray-900">฿{formatBaht(p.total_cost, 2)}</div>
                    <div className="mt-1"><DocFlags hasTaxInvoice={p.hasTaxInvoice} hasReceipt={p.hasReceipt} /></div>
                  </div>
                </div>

                {p.docs.length > 0 && (
                  <ul className="space-y-1">
                    {p.docs.map((d) => (
                      <li key={d.id} className="flex items-center justify-between gap-2 text-xs rounded-lg bg-gray-50 px-2.5 py-1.5">
                        <Link href={`/admin/tax/transactions/${d.id}`} className="min-w-0 hover:underline">
                          <span className="text-gray-800">{typeLabels(d)}</span>
                          <span className="text-gray-500"> · {thDate(d.transaction_date)} · ฿{formatBaht(Number(d.amount), 2)}</span>
                          {d.status === 'pending' && <span className="text-amber-700"> · รอตรวจ</span>}
                          {d.status === 'attached' && <span className="text-gray-500"> · เอกสารประกอบ</span>}
                        </Link>
                        <button type="button" disabled={busy === d.id} onClick={() => link(d.id, null)} className="shrink-0 text-gray-400 hover:text-red-600 disabled:opacity-50" aria-label="ยกเลิกการผูก">✕</button>
                      </li>
                    ))}
                    {Math.abs(diff) > purchaseTolerance(p.total_cost) && (
                      <li className="text-[11px] text-amber-700 px-1">
                        ยอดเอกสาร ฿{formatBaht(p.docTotal, 2)} {diff > 0 ? 'มากกว่า' : 'น้อยกว่า'}ใบนำเข้า ฿{formatBaht(Math.abs(diff), 2)}
                        {diff < 0 ? ' — อาจยังมีบิลอีกใบ' : ''}
                      </li>
                    )}
                  </ul>
                )}

                {sugg.length > 0 && (
                  <div className="rounded-lg border border-dashed border-[#E5D3BD] px-2.5 py-2 space-y-1">
                    <div className="text-[11px] font-semibold text-[#7A4E2D]">เอกสารที่ยังไม่ผูก ของบริษัทนี้ช่วงเดียวกัน</div>
                    {sugg.map((d) => (
                      <div key={d.id} className="flex items-center justify-between gap-2 text-xs">
                        <Link href={`/admin/tax/transactions/${d.id}`} className="min-w-0 hover:underline text-gray-700">
                          {typeLabels(d)} · {thDate(d.transaction_date)} · <span className="font-semibold">฿{formatBaht(Number(d.amount), 2)}</span>
                        </Link>
                        <button
                          type="button"
                          disabled={busy === d.id}
                          onClick={() => link(d.id, p.id)}
                          className="shrink-0 rounded-md bg-[#C4865A] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#b0754c] disabled:opacity-50"
                        >
                          {busy === d.id ? '...' : 'ผูก'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {p.docs.length === 0 && sugg.length === 0 && (
                  <div className="text-[11px] text-gray-400">ยังไม่มีเอกสาร — ถ่ายรูปส่งเข้าบอทภาษี</div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
