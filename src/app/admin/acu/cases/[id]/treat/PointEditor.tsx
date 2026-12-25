'use client'

import { useState } from 'react'
import { X } from 'lucide-react'
import { findPoint, isMidline, searchPoints } from '@/lib/acu/points'
import { SIDES, TECHS, type AcuPoint, type PointSide, type PointTech } from '@/lib/acu/types'
import { inputClass } from '../../../ui'

/** เลือกจุดฝังเข็ม — พิมพ์รหัสหรือชื่อพินอิน ใส่ทีเดียวหลายจุดได้ (เว้นวรรคหรือคอมมา) */
export default function PointEditor({ value, onChange, disabled }: { value: AcuPoint[]; onChange: (p: AcuPoint[]) => void; disabled: boolean }) {
  const [query, setQuery] = useState('')
  const [tech, setTech] = useState<PointTech>('DN')
  const matches = searchPoints(query)

  const make = (code: string): AcuPoint => ({ code, side: isMidline(code) ? null : 'B', tech })
  function add(codes: string[]) {
    const next = [...value]
    for (const code of codes) if (!next.some((p) => p.code === code && p.tech === tech)) next.push(make(code))
    onChange(next)
    setQuery('')
  }
  function submit() {
    const typed = query.trim()
    if (!typed) return
    const whole = findPoint(typed)
    if (whole) return add([whole.code])
    // "bl23 st36 gb30" — ทุกคำเป็นรหัสที่รู้จัก ใส่ทีเดียวหมด
    const parts = typed.split(/[\s,]+/).map(findPoint)
    if (parts.length > 1 && parts.every(Boolean)) return add(parts.map((p) => p!.code))
    if (matches.length > 0) return add([matches[0].code])
    add([typed])
  }
  const patch = (i: number, p: Partial<AcuPoint>) => onChange(value.map((x, n) => (n === i ? { ...x, ...p } : x)))
  const small = 'border border-gray-200 rounded px-2 py-1 text-xs bg-white disabled:bg-gray-50'

  return (
    <div>
      {!disabled && (
        <div className="flex flex-wrap gap-2 mb-2">
          <select value={tech} onChange={(e) => setTech(e.target.value as PointTech)} className={`${inputClass} sm:w-52`} title="วิธีที่จะใช้กับจุดที่เพิ่ม">
            {TECHS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          <div className="relative flex-1 min-w-52">
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="พิมพ์จุด เช่น BL23 ST36 หรือ Shenshu แล้วกด Enter" className={inputClass}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit() } else if (e.key === 'Escape') setQuery('') }} />
            {query.trim() && (
              <div className="absolute z-10 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-64 overflow-y-auto">
                {matches.map((p) => (
                  <button key={p.code} type="button" onClick={() => add([p.code])} className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50">
                    <b className="font-mono">{p.code}</b> <span className="text-gray-500">{p.name}</span>
                  </button>
                ))}
                {matches.length === 0 && <button type="button" onClick={submit} className="w-full text-left px-3 py-2 text-sm text-blue-700 hover:bg-blue-50">+ เพิ่ม &quot;{query.trim()}&quot;</button>}
              </div>
            )}
          </div>
        </div>
      )}
      <ul className="divide-y divide-gray-100">
        {value.map((p, i) => (
          <li key={`${p.code}-${p.tech}-${i}`} className="flex flex-wrap items-center gap-2 py-2">
            <span className="w-28 text-sm"><b className="font-mono">{p.code}</b><span className="block text-[11px] text-gray-400">{findPoint(p.code)?.name}</span></span>
            <select disabled={disabled} value={p.side ?? ''} onChange={(e) => patch(i, { side: (e.target.value || null) as PointSide })} className={small}>
              {SIDES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
            <select disabled={disabled} value={p.tech} onChange={(e) => patch(i, { tech: e.target.value as PointTech })} className={small}>
              {TECHS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
            <input disabled={disabled} value={p.note ?? ''} onChange={(e) => patch(i, { note: e.target.value })} placeholder="หมายเหตุ" className={`${small} flex-1 min-w-24`} />
            {!disabled && <button type="button" onClick={() => onChange(value.filter((_, n) => n !== i))} aria-label={`เอา ${p.code} ออก`} className="p-1 text-gray-300 hover:text-red-600"><X size={14} /></button>}
          </li>
        ))}
        {value.length === 0 && <li className="py-3 text-sm text-gray-400">ยังไม่ได้ใส่จุดฝังเข็ม</li>}
      </ul>
    </div>
  )
}
