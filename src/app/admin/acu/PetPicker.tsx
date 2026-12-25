'use client'

import { useEffect, useState } from 'react'
import { SPECIES_LABELS } from '@/lib/types'
import { searchPets, type PetOption } from './actions'
import { inputClass, plainBtn } from './ui'

export default function PetPicker({ value, onChange, isVet }: { value: PetOption | null; onChange: (p: PetOption | null) => void; isVet: boolean }) {
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<{ q: string; list: PetOption[] } | null>(null)

  useEffect(() => {
    if (value) return
    let stale = false
    // หน่วงไว้หน่อย ไม่ยิงทุกตัวอักษร
    const t = setTimeout(async () => {
      const list = await searchPets(query).catch(() => [])
      if (!stale) setResult({ q: query, list })
    }, 300)
    return () => { stale = true; clearTimeout(t) }
  }, [query, value])

  if (value) {
    return (
      <div className="flex items-center gap-3 border border-gray-200 rounded-lg px-3 py-2">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-gray-900">{value.name} <span className="font-normal text-gray-500">{SPECIES_LABELS[value.species]}{value.hn && ` · HN ${value.hn}`}</span></p>
          <p className="text-xs text-gray-500">{value.customer.name} · {value.customer.phone}</p>
        </div>
        <button type="button" onClick={() => onChange(null)} className={plainBtn}>เปลี่ยน</button>
      </div>
    )
  }
  return (
    <div>
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ค้นชื่อสัตว์ / HN / ชื่อเจ้าของ / เบอร์โทร" className={inputClass} />
      <ul className="mt-1 border border-gray-200 rounded-lg divide-y divide-gray-100 max-h-64 overflow-y-auto">
        {(result?.list ?? []).map((p) => (
          <li key={p.id}>
            <button type="button" onClick={() => onChange(p)} className="w-full text-left px-3 py-2 hover:bg-gray-50">
              <span className="text-sm text-gray-900">{p.name}</span>
              <span className="text-xs text-gray-500"> {SPECIES_LABELS[p.species]} · {p.customer.name} · {p.customer.phone}</span>
            </button>
          </li>
        ))}
        {result === null && <li className="px-3 py-2 text-sm text-gray-400">กำลังโหลด...</li>}
        {result?.list.length === 0 && (
          <li className="px-3 py-2 text-sm text-gray-400">{isVet ? 'ไม่เจอในรายชื่อของคุณ — เพิ่มที่เมนู "เจ้าของ" ก่อน' : 'ไม่เจอ — ลงทะเบียนที่เมนู "ลูกค้า / เจ้าของสัตว์" ก่อน'}</li>
        )}
      </ul>
    </div>
  )
}
