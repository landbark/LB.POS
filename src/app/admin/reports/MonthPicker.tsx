'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { shiftMonth, thaiMonthLabel } from '@/lib/thaiDate'

function href(ym: string, current: string) {
  return ym === current ? '/admin/reports' : `/admin/reports?month=${ym}`
}

// select แทน <input type="month"> เพราะ Safari บน Mac ไม่มีตัวเลือกเดือนให้
export default function MonthPicker({ month, currentMonth }: { month: string; currentMonth: string }) {
  const router = useRouter()
  const options = Array.from({ length: 24 }, (_, i) => shiftMonth(currentMonth, -i))
  const prev = shiftMonth(month, -1)
  const next = shiftMonth(month, 1)

  return (
    <div className="flex items-center gap-2">
      <Link href={href(prev, currentMonth)} className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-sm text-gray-600 hover:bg-gray-50" aria-label="เดือนก่อน">
        ←
      </Link>
      <select
        value={month}
        onChange={(e) => router.push(href(e.target.value, currentMonth))}
        className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm bg-white"
      >
        {options.map((ym) => (
          <option key={ym} value={ym}>
            {thaiMonthLabel(ym)}{ym === currentMonth ? ' (เดือนนี้)' : ''}
          </option>
        ))}
      </select>
      {month < currentMonth ? (
        <Link href={href(next, currentMonth)} className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-sm text-gray-600 hover:bg-gray-50" aria-label="เดือนถัดไป">
          →
        </Link>
      ) : (
        <span className="px-2.5 py-1.5 rounded-lg border border-gray-100 text-sm text-gray-300">→</span>
      )}
    </div>
  )
}
