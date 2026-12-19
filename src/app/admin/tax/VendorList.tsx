'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'
import { assignSupplier } from './actions'
import SupplierPicker from './SupplierPicker'
import { formatBaht, vendorFilterHref, type SupplierOption, type VendorSummary } from '@/lib/tax/types'

export default function VendorList({ vendors, suppliers, year }: { vendors: VendorSummary[]; suppliers: SupplierOption[]; year: number }) {
  const router = useRouter()
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [target, setTarget] = useState<SupplierOption | null>(null)
  const [loading, setLoading] = useState(false)
  const unlinked = vendors.filter((v) => !v.linked)

  function toggle(v: VendorSummary) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(v.key)) next.delete(v.key)
      else {
        next.add(v.key)
        // เลือกแถวที่ผูกแล้วก่อน = จะรวมแถวอื่นเข้าซัพพลายเออร์นั้น
        if (!target && v.linked) setTarget(suppliers.find((s) => `s:${s.id}` === v.key) ?? null)
      }
      return next
    })
  }

  function exit() {
    setSelectMode(false)
    setSelected(new Set())
    setTarget(null)
  }

  async function save() {
    if (!target) return toast.error('กรุณาเลือกซัพพลายเออร์')
    if (selected.size === 0) return toast.error('ยังไม่ได้เลือกแถว')
    setLoading(true)
    try {
      const count = await assignSupplier([...selected], target.id)
      toast.success(`ผูกกับ ${target.name} แล้ว (${count} รายการ)`)
      exit()
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'เกิดข้อผิดพลาด')
    } finally {
      setLoading(false)
    }
  }

  const row = (v: VendorSummary) => (
    <>
      <span className="block font-medium text-gray-900 break-words">{v.vendor}</span>
      <span className="flex items-center gap-1.5 text-xs text-gray-500 mt-0.5">
        {v.count} รายการ
        {!v.linked && <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">ยังไม่ผูกซัพพลายเออร์</span>}
      </span>
    </>
  )

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-gray-500">
          {selectMode
            ? 'แตะเลือกแถวที่เป็นบริษัทเดียวกัน แล้วเลือกซัพพลายเออร์ด้านล่าง'
            : unlinked.length > 0
              ? `มี ${unlinked.length} ชื่อที่ยังไม่ผูกซัพพลายเออร์`
              : 'ทุกรายการผูกซัพพลายเออร์แล้ว'}
        </span>
        <button
          type="button"
          onClick={() => (selectMode ? exit() : setSelectMode(true))}
          className={`shrink-0 px-3 py-1.5 rounded-lg text-sm font-semibold ${selectMode ? 'bg-white border border-gray-200 text-gray-600' : 'bg-[#C4865A] text-white hover:bg-[#b0754c]'}`}
        >
          {selectMode ? 'ยกเลิก' : 'ผูก / รวมบริษัท'}
        </button>
      </div>

      {selectMode && (
        <div className="rounded-lg border border-[#F0E4D4] bg-[#FDF6EE] p-3 space-y-2">
          <div className="text-xs font-semibold text-[#7A4E2D]">เลือกแล้ว {selected.size} แถว → ผูกกับซัพพลายเออร์:</div>
          <div className="flex items-start gap-2">
            <div className="flex-1 min-w-0">
              <SupplierPicker suppliers={suppliers} value={target} onChange={setTarget} />
            </div>
            <button type="button" onClick={save} disabled={loading || selected.size === 0 || !target} className="shrink-0 rounded-lg bg-[#C4865A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#b0754c] disabled:opacity-50">
              {loading ? 'กำลังบันทึก...' : 'บันทึก'}
            </button>
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 divide-y divide-gray-50">
        {vendors.map((v) =>
          selectMode ? (
            <button key={v.key} type="button" onClick={() => toggle(v)} className={`w-full flex items-start gap-3 px-4 py-3 text-left ${selected.has(v.key) ? 'bg-[#FDF6EE]' : ''}`}>
              <span className={`mt-0.5 shrink-0 w-5 h-5 rounded border flex items-center justify-center text-xs font-bold ${selected.has(v.key) ? 'bg-[#C4865A] border-[#C4865A] text-white' : 'border-gray-300 text-transparent'}`}>✓</span>
              <span className="min-w-0 flex-1">{row(v)}</span>
              <span className="shrink-0 whitespace-nowrap font-semibold text-red-600">฿{formatBaht(v.total)}</span>
            </button>
          ) : (
            <Link
              key={v.key}
              href={`/admin/tax/transactions?${vendorFilterHref(v.key)}&from=${encodeURIComponent(`/admin/tax/vendors?year=${year}`)}`}
              className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-[#FDF6EE]"
            >
              <span className="min-w-0 flex-1">{row(v)}</span>
              <span className="shrink-0 whitespace-nowrap font-semibold text-red-600">฿{formatBaht(v.total)}</span>
            </Link>
          ),
        )}
      </div>
    </div>
  )
}
