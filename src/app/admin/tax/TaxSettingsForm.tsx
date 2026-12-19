'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'
import { updateTaxSettings } from './actions'
import type { TaxSettings } from '@/lib/tax/types'

const inputClass = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#C4865A]/40'

export default function TaxSettingsForm({ settings }: { settings: TaxSettings }) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [method, setMethod] = useState(settings.deduction_method)
  const [allowance, setAllowance] = useState(String(settings.personal_allowance))
  const [other, setOther] = useState(String(settings.other_deductions))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    try {
      await updateTaxSettings({ deduction_method: method, personal_allowance: Number(allowance) || 0, other_deductions: Number(other) || 0 })
      toast.success('บันทึกการตั้งค่าแล้ว')
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'เกิดข้อผิดพลาด')
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={submit} className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 space-y-3">
      <div className="font-semibold text-gray-900">ตั้งค่าการคำนวณภาษี</div>
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">วิธีหักค่าใช้จ่าย</label>
        <div className="flex rounded-lg overflow-hidden border border-gray-200 text-sm font-semibold">
          <button type="button" onClick={() => setMethod('actual')} className={`flex-1 py-2 ${method === 'actual' ? 'bg-[#C4865A] text-white' : 'bg-white text-gray-500'}`}>
            ตามจริง (จากรายจ่ายที่บันทึก)
          </button>
          <button type="button" onClick={() => setMethod('flat60')} className={`flex-1 py-2 ${method === 'flat60' ? 'bg-[#C4865A] text-white' : 'bg-white text-gray-500'}`}>
            เหมาจ่าย 60%
          </button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">ค่าลดหย่อนส่วนตัว</label>
          <input type="number" value={allowance} onChange={(e) => setAllowance(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">ค่าลดหย่อนอื่นๆ</label>
          <input type="number" value={other} onChange={(e) => setOther(e.target.value)} className={inputClass} />
        </div>
      </div>
      <button type="submit" disabled={loading} className="rounded-lg bg-[#C4865A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#b0754c] disabled:opacity-50">
        {loading ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่า'}
      </button>
    </form>
  )
}
