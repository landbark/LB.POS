'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'
import { saveMonthlyIncome } from './actions'
import { formatBaht, MONTH_NAMES, PAYMENT_METHODS, type MonthlyIncome, type PaymentMethodKey } from '@/lib/tax/types'

const num = (v: string) => Number(v) || 0

type MonthValues = Record<PaymentMethodKey, string>

export default function MonthlyIncomeForm({ year, initial }: { year: number; initial: MonthlyIncome[] }) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [values, setValues] = useState<MonthValues[]>(
    initial.map((m) => Object.fromEntries(PAYMENT_METHODS.map((pm) => [pm.key, m[pm.key] ? String(m[pm.key]) : ''])) as MonthValues),
  )

  function set(i: number, key: PaymentMethodKey, value: string) {
    setValues((prev) => prev.map((row, j) => (j === i ? { ...row, [key]: value } : row)))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    try {
      await saveMonthlyIncome(year, values.map((row, i) => ({
        month: i + 1,
        ...(Object.fromEntries(PAYMENT_METHODS.map((pm) => [pm.key, Number(row[pm.key]) || 0])) as Record<PaymentMethodKey, number>),
      })))
      toast.success('บันทึกยอดขายรายเดือนแล้ว')
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'เกิดข้อผิดพลาด')
    } finally {
      setLoading(false)
    }
  }

  const monthTotals = values.map((row, i) => PAYMENT_METHODS.reduce((s, pm) => s + num(row[pm.key]), 0) - initial[i].refund)
  const refundTotal = initial.reduce((s, m) => s + m.refund, 0)
  const anyPos = initial.some((m) => m.fromPos)
  const grand = monthTotals.reduce((s, v) => s + v, 0)

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-x-auto">
        <table className="w-full text-sm whitespace-nowrap">
          <thead>
            <tr className="text-xs text-gray-500 border-b border-gray-100">
              <th className="text-left font-medium py-2 px-3">เดือน</th>
              {PAYMENT_METHODS.map((pm) => <th key={pm.key} className="text-right font-medium py-2 px-2">{pm.label}</th>)}
              {anyPos && <th className="text-right font-medium py-2 px-2">คืนเงินลูกค้า</th>}
              <th className="text-right font-medium py-2 px-3">รวม</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {MONTH_NAMES.map((name, i) => (
              <tr key={name}>
                <td className="py-1.5 px-3 text-gray-700">
                  {name}
                  {initial[i].fromPos && <span className="ml-1.5 text-[10px] font-semibold px-1 py-0.5 rounded bg-[#F0E4D4] text-[#7A4E2D]">POS</span>}
                </td>
                {PAYMENT_METHODS.map((pm) => initial[i].fromPos && pm.pos ? (
                  <td key={pm.key} className="py-1.5 px-2 text-right text-gray-700" title="ดึงจากบิลใน POS">
                    {formatBaht(initial[i][pm.key], 2)}
                  </td>
                ) : (
                  <td key={pm.key} className="py-1.5 px-1">
                    <input
                      type="number" step="0.01" min="0" inputMode="decimal"
                      value={values[i][pm.key]}
                      onChange={(e) => set(i, pm.key, e.target.value)}
                      placeholder="0"
                      className="w-28 border border-gray-200 rounded-lg px-2 py-1 text-sm text-right focus:outline-none focus:ring-2 focus:ring-[#C4865A]/40"
                    />
                  </td>
                ))}
                {anyPos && (
                  <td className="py-1.5 px-2 text-right text-red-600">{initial[i].refund ? `-${formatBaht(initial[i].refund, 2)}` : ''}</td>
                )}
                <td className="py-1.5 px-3 text-right font-semibold text-[#7A4E2D]">{formatBaht(monthTotals[i], 2)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-gray-200 font-semibold">
              <td className="py-2 px-3 text-gray-700">รวมทั้งปี</td>
              {PAYMENT_METHODS.map((pm) => (
                <td key={pm.key} className="py-2 px-2 text-right text-gray-700">
                  {formatBaht(values.reduce((s, row) => s + num(row[pm.key]), 0), 2)}
                </td>
              ))}
              {anyPos && <td className="py-2 px-2 text-right text-red-600">{refundTotal ? `-${formatBaht(refundTotal, 2)}` : ''}</td>}
              <td className="py-2 px-3 text-right font-bold text-[#7A4E2D]">{formatBaht(grand, 2)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <button type="submit" disabled={loading} className="rounded-lg bg-[#C4865A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#b0754c] disabled:opacity-50">
        {loading ? 'กำลังบันทึก...' : 'บันทึกยอดขาย'}
      </button>
    </form>
  )
}
