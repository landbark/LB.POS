'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'
import { renameVendors } from './actions'
import { formatBaht, NO_VENDOR, type VendorSummary } from '@/lib/tax/types'

export default function VendorList({ vendors, year }: { vendors: VendorSummary[]; year: number }) {
  const router = useRouter()
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [newName, setNewName] = useState('')
  const [loading, setLoading] = useState(false)

  function toggle(vendor: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(vendor)) next.delete(vendor)
      else {
        next.add(vendor)
        // เติมชื่อแรกที่เลือกให้ — กรณีปกติคือรวมชื่อที่อ่านผิดเข้าชื่อที่ถูก กดทีเดียวจบ
        if (!newName.trim() && vendor !== NO_VENDOR) setNewName(vendor)
      }
      return next
    })
  }

  function exit() {
    setSelectMode(false)
    setSelected(new Set())
    setNewName('')
  }

  async function save() {
    if (!newName.trim()) return toast.error('กรุณาใส่ชื่อบริษัท')
    if (selected.size === 0) return toast.error('ยังไม่ได้เลือกบริษัท')
    setLoading(true)
    try {
      const count = await renameVendors([...selected], newName)
      toast.success(`แก้ชื่อบริษัทแล้ว (${count} รายการ)`)
      exit()
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'เกิดข้อผิดพลาด')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-gray-500">
          {selectMode ? 'แตะเลือกบริษัทที่ต้องการรวมเป็นชื่อเดียว' : 'AI อ่านชื่อบริษัทมาไม่ตรงกัน? เลือกหลายรายการแล้วแก้ทีเดียวได้'}
        </span>
        <button
          type="button"
          onClick={() => (selectMode ? exit() : setSelectMode(true))}
          className={`shrink-0 px-3 py-1.5 rounded-lg text-sm font-semibold ${selectMode ? 'bg-white border border-gray-200 text-gray-600' : 'bg-[#C4865A] text-white hover:bg-[#b0754c]'}`}
        >
          {selectMode ? 'ยกเลิก' : 'รวมชื่อบริษัท'}
        </button>
      </div>

      {selectMode && (
        <div className="rounded-lg border border-[#F0E4D4] bg-[#FDF6EE] p-3 space-y-2">
          <div className="text-xs font-semibold text-[#7A4E2D]">เลือกแล้ว {selected.size} บริษัท → แก้เป็นชื่อ:</div>
          <div className="flex items-center gap-2">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save() } }}
              placeholder="ชื่อบริษัทที่ถูกต้อง"
              className="flex-1 min-w-0 border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#C4865A]/40"
            />
            <button type="button" onClick={save} disabled={loading || selected.size === 0} className="shrink-0 rounded-lg bg-[#C4865A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#b0754c] disabled:opacity-50">
              {loading ? 'กำลังบันทึก...' : 'บันทึก'}
            </button>
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 divide-y divide-gray-50">
        {vendors.map((v) =>
          selectMode ? (
            <button key={v.vendor} type="button" onClick={() => toggle(v.vendor)} className={`w-full flex items-start gap-3 px-4 py-3 text-left ${selected.has(v.vendor) ? 'bg-[#FDF6EE]' : ''}`}>
              <span className={`mt-0.5 shrink-0 w-5 h-5 rounded border flex items-center justify-center text-xs font-bold ${selected.has(v.vendor) ? 'bg-[#C4865A] border-[#C4865A] text-white' : 'border-gray-300 text-transparent'}`}>✓</span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-gray-900 break-words">{v.vendor}</span>
                <span className="block text-xs text-gray-500 mt-0.5">{v.count} รายการ</span>
              </span>
              <span className="shrink-0 whitespace-nowrap font-semibold text-red-600">฿{formatBaht(v.total)}</span>
            </button>
          ) : (
            <Link
              key={v.vendor}
              href={`/admin/tax/transactions?vendor=${encodeURIComponent(v.vendor)}&from=${encodeURIComponent(`/admin/tax/vendors?year=${year}`)}`}
              className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-[#FDF6EE]"
            >
              <div className="min-w-0 flex-1">
                <div className="font-medium text-gray-900 break-words">{v.vendor}</div>
                <div className="text-xs text-gray-500 mt-0.5">{v.count} รายการ</div>
              </div>
              <div className="shrink-0 whitespace-nowrap font-semibold text-red-600">฿{formatBaht(v.total)}</div>
            </Link>
          ),
        )}
      </div>
    </div>
  )
}
