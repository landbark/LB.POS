'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'
import { saveMonthlySalary } from './actions'
import { formatBaht, MONTH_NAMES, type MonthlySalary } from '@/lib/tax/types'

export default function MonthlySalaryForm({ year, initial }: { year: number; initial: MonthlySalary[] }) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [values, setValues] = useState<string[]>(initial.map((m) => (m.amount ? String(m.amount) : '')))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    try {
      await saveMonthlySalary(year, values.map((v, i) => ({ month: i + 1, amount: Number(v) || 0 })))
      toast.success('บันทึกเงินเดือนพนักงานแล้ว')
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'เกิดข้อผิดพลาด')
    } finally {
      setLoading(false)
    }
  }

  const total = values.reduce((s, v) => s + (Number(v) || 0), 0)

  return (
    <form onSubmit={submit} className="space-y-3 max-w-md">
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 space-y-2">
        {MONTH_NAMES.map((name, i) => (
          <div key={name} className="flex items-center justify-between gap-3">
            <label className="text-sm text-gray-700 w-24 shrink-0">{name}</label>
            <input
              type="number" step="0.01" min="0" inputMode="decimal"
              value={values[i]}
              onChange={(e) => setValues((prev) => prev.map((v, j) => (j === i ? e.target.value : v)))}
              placeholder="0"
              className="flex-1 max-w-48 border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-right focus:outline-none focus:ring-2 focus:ring-[#C4865A]/40"
            />
          </div>
        ))}
        <div className="flex items-center justify-between border-t border-gray-100 pt-2">
          <span className="text-sm font-medium text-gray-600">รวมทั้งปี</span>
          <span className="font-bold text-red-600">฿{formatBaht(total, 2)}</span>
        </div>
      </div>
      <button type="submit" disabled={loading} className="rounded-lg bg-[#C4865A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#b0754c] disabled:opacity-50">
        {loading ? 'กำลังบันทึก...' : 'บันทึกเงินเดือน'}
      </button>
    </form>
  )
}
