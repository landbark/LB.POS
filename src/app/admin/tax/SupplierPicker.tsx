'use client'

import { useState } from 'react'
import toast from 'react-hot-toast'
import { createSupplier } from './actions'
import type { SupplierOption } from '@/lib/tax/types'

// ชื่อบริษัทหน้าตาต่างกันมากสำหรับเจ้าเดียวกัน ("vet agritech co., ltd." กับ
// "บริษัท เวท อะกริเทค จำกัด (vet agritech co., ltd.)") — จัดอันดับตามจำนวนคำเด่นที่ตรงกัน
// แทนการหาข้อความตรงตัว คำที่ทุกบริษัทมีไม่นับ
const GENERIC_WORDS = new Set([
  'บริษัท', 'จำกัด', 'มหาชน', 'หจก', 'ห้างหุ้นส่วนจำกัด',
  'co', 'ltd', 'company', 'limited', 'inc', 'corp', 'group', 'the', 'thailand', 'ประเทศไทย',
])

function tokens(name: string) {
  return name
    .toLowerCase()
    .replace(/[()[\],./&'"+-]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !GENERIC_WORDS.has(t))
}

export default function SupplierPicker({
  suppliers,
  value,
  onChange,
  placeholder = 'พิมพ์ค้นหา หรือแตะเพื่อเลือก',
}: {
  suppliers: SupplierOption[]
  value: SupplierOption | null
  onChange: (supplier: SupplierOption | null) => void
  placeholder?: string
}) {
  const [list, setList] = useState(suppliers)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)

  const q = query.trim().toLowerCase()
  const qTokens = tokens(q)
  const matches = list
    .map((s) => {
      const lower = s.name.toLowerCase()
      if (!q) return { s, score: 0 }
      if (lower.includes(q)) return { s, score: 100 }
      const t = tokens(lower)
      return { s, score: qTokens.filter((x) => t.some((y) => y === x || y.includes(x) || x.includes(y))).length }
    })
    .filter((m) => !q || m.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((m) => m.s)
  const exact = list.some((s) => s.name.toLowerCase() === q)

  function pick(s: SupplierOption | null) {
    onChange(s)
    setQuery('')
    setOpen(false)
  }

  async function add() {
    setCreating(true)
    try {
      const s = await createSupplier(query)
      setList((prev) => (prev.some((p) => p.id === s.id) ? prev : [...prev, s]))
      toast.success(`เพิ่มซัพพลายเออร์ "${s.name}" แล้ว`)
      pick(s)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'เพิ่มไม่สำเร็จ')
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="relative">
      <div className="flex items-center gap-2">
        <input
          value={open ? query : value?.name ?? ''}
          onChange={(e) => { setQuery(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          placeholder={value && open ? value.name : placeholder}
          className={`w-full border rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#C4865A]/40 ${value ? 'border-gray-200' : 'border-amber-300'}`}
        />
        {value && !open && (
          <button type="button" onClick={() => pick(null)} className="shrink-0 text-xs text-gray-400 hover:text-gray-700 px-1" aria-label="ล้างบริษัท">
            ✕
          </button>
        )}
      </div>
      {open && (
        <ul className="absolute z-20 mt-1 w-full max-h-64 overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg">
          {matches.slice(0, 30).map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onMouseDown={() => pick(s)}
                className={`w-full text-left px-3 py-2 text-sm hover:bg-[#FDF6EE] break-words ${s.id === value?.id ? 'font-semibold text-[#7A4E2D]' : 'text-gray-700'}`}
              >
                {s.name}
              </button>
            </li>
          ))}
          {matches.length === 0 && !q && <li className="px-3 py-2 text-sm text-gray-400">ยังไม่มีซัพพลายเออร์</li>}
          {q && !exact && (
            <li className="border-t border-gray-100">
              <button
                type="button"
                disabled={creating}
                onMouseDown={(e) => { e.preventDefault(); add() }}
                className="w-full text-left px-3 py-2 text-sm font-semibold text-[#C4865A] hover:bg-[#FDF6EE] disabled:opacity-50 break-words"
              >
                {creating ? 'กำลังเพิ่ม...' : `+ เพิ่ม "${query.trim()}" เป็นซัพพลายเออร์ใหม่`}
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
