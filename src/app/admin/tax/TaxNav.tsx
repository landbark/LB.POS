'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const LINKS = [
  { href: '/admin/tax', label: 'ภาพรวม', exact: true },
  { href: '/admin/tax/transactions', label: 'รับ-จ่าย' },
  { href: '/admin/tax/purchases', label: 'ใบนำเข้า' },
  { href: '/admin/tax/vendors', label: 'แยกตามบริษัท' },
  { href: '/admin/tax/income', label: 'ยอดขายรายเดือน' },
  { href: '/admin/tax/salary', label: 'เงินเดือน' },
  { href: '/admin/tax/summary', label: 'สรุปภาษี' },
]

export default function TaxNav({ pendingCount, duplicateCount }: { pendingCount: number; duplicateCount: number }) {
  const pathname = usePathname()
  const waiting = pendingCount + duplicateCount
  return (
    <nav className="flex gap-1 overflow-x-auto border-b border-gray-200 mb-6 -mx-1 px-1">
      {LINKS.map((l) => {
        const active = l.exact ? pathname === l.href : pathname.startsWith(l.href)
        return (
          <Link
            key={l.href}
            href={l.href}
            className={`shrink-0 px-3 py-2 text-sm font-medium border-b-2 -mb-px ${
              active ? 'border-[#C4865A] text-[#7A4E2D]' : 'border-transparent text-gray-500 hover:text-gray-900'
            }`}
          >
            {l.label}
            {l.href === '/admin/tax/transactions' && waiting > 0 && (
              <span className="ml-1.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-semibold px-1.5 py-0.5">{waiting}</span>
            )}
          </Link>
        )
      })}
    </nav>
  )
}
