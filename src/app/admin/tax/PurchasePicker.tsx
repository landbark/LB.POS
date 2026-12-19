'use client'

import { useEffect, useState } from 'react'
import { getPurchaseOptions } from './actions'
import { formatBaht, type LinkedPurchase, type PurchaseDocStatus } from '@/lib/tax/types'

const thDate = (iso: string) => new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })

// ยอดใบนำเข้าคิดจากทุนสินค้าใน POS — มักต่างจากบิลจริงนิดหน่อย (เศษ/ส่วนลด) จึงจับแบบใกล้เคียง
function close(a: number, b: number) {
  return Math.abs(a - b) <= Math.max(5, b * 0.02)
}

export function DocFlags({ hasTaxInvoice, hasReceipt }: { hasTaxInvoice: boolean; hasReceipt: boolean }) {
  const flag = (ok: boolean, label: string) => (
    <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded ${ok ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
      {ok ? '✓' : '✗'} {label}
    </span>
  )
  return (
    <span className="inline-flex gap-1">
      {flag(hasTaxInvoice, 'ใบกำกับภาษี')}
      {flag(hasReceipt, 'ใบเสร็จ')}
    </span>
  )
}

export default function PurchasePicker({
  supplierId,
  date,
  amount,
  transactionId,
  value,
  onChange,
}: {
  supplierId: string | null
  date: string
  amount: number
  transactionId?: string
  value: LinkedPurchase | null
  onChange: (p: LinkedPurchase | null) => void
}) {
  const [options, setOptions] = useState<PurchaseDocStatus[] | null>(null)

  useEffect(() => {
    let alive = true
    if (!supplierId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      Promise.resolve().then(() => alive && setOptions([]))
      return () => { alive = false }
    }
    getPurchaseOptions(supplierId, date)
      .then((o) => alive && setOptions(o))
      .catch(() => alive && setOptions([]))
    return () => { alive = false }
  }, [supplierId, date])

  if (!supplierId) return <p className="text-xs text-gray-400">เลือกบริษัทก่อน แล้วจะแสดงใบนำเข้าของบริษัทนั้น</p>
  if (options === null) return <p className="text-xs text-gray-400">กำลังโหลดใบนำเข้า...</p>

  // ใบที่ผูกอยู่แต่อยู่นอกช่วงวัน ยังต้องเห็น
  const list = value && !options.some((o) => o.id === value.id)
    ? [{ ...value, status: 'received', received_at: null, supplier: null, docs: [], hasTaxInvoice: false, hasReceipt: false, docTotal: 0 } as PurchaseDocStatus, ...options]
    : options

  if (list.length === 0) return <p className="text-xs text-gray-400">ไม่มีใบนำเข้าของบริษัทนี้ช่วงวันที่เอกสาร (±2 เดือน)</p>

  return (
    <div className="rounded-lg border border-gray-200 divide-y divide-gray-100 max-h-64 overflow-y-auto">
      <label className="flex items-center gap-2 px-3 py-2 text-sm text-gray-500 cursor-pointer">
        <input type="radio" checked={!value} onChange={() => onChange(null)} className="accent-[#C4865A]" />
        ไม่ผูกใบนำเข้า
      </label>
      {list.map((p) => {
        // ยอดเอกสารอื่นที่ผูกใบนี้แล้ว (ไม่รวมใบที่กำลังแก้)
        const others = p.docs.filter((d) => d.id !== transactionId && d.status !== 'attached').reduce((s, d) => s + Number(d.amount), 0)
        const match = close(amount, p.total_cost) || (others > 0 && close(amount + others, p.total_cost))
        return (
          <label key={p.id} className={`flex items-start gap-2 px-3 py-2 text-sm cursor-pointer ${value?.id === p.id ? 'bg-[#FDF6EE]' : ''}`}>
            <input
              type="radio"
              checked={value?.id === p.id}
              onChange={() => onChange({ id: p.id, purchase_number: p.purchase_number, total_cost: p.total_cost, created_at: p.created_at })}
              className="mt-1 accent-[#C4865A]"
            />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-medium text-gray-900">{p.purchase_number}</span>
                <span className="text-gray-500">{thDate(p.created_at)}</span>
                <span className="font-semibold text-gray-800">฿{formatBaht(p.total_cost, 2)}</span>
                {match && <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-[#F0E4D4] text-[#7A4E2D]">ยอดใกล้เคียง</span>}
              </span>
              {others > 0 && (
                <span className="block text-[11px] text-gray-500 mt-0.5">มีเอกสารผูกแล้ว ฿{formatBaht(others, 2)}</span>
              )}
            </span>
          </label>
        )
      })}
    </div>
  )
}
