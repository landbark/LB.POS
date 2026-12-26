'use client'

import { useRef, useState } from 'react'
import { Check, ChevronDown, ChevronLeft, X } from 'lucide-react'
import { ACU_MERIDIANS, EXTRA, findPoint, isMidline, meridianOf, searchPoints, type AcuMeridian } from '@/lib/acu/points'
import { SIDES, TECHS, type AcuPoint, type PointSide, type PointTech } from '@/lib/acu/types'
import { inputClass } from '../../../ui'

const techLabel = (t: PointTech) => TECHS.find((x) => x.value === t)?.short ?? t
const sideLabel = (s: PointSide) => SIDES.find((x) => x.value === (s ?? ''))?.label ?? ''

/** ปุ่มเรียงกันให้จิ้มเลือกหนึ่งอย่าง */
function Choices<T extends string>({ label, options, value, onPick }: { label: string; options: { value: T; label: string }[]; value: T; onPick: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-lg border border-gray-300 overflow-hidden divide-x divide-gray-300">
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onPick(o.value)}
          className={`flex-1 min-h-11 px-1 text-sm touch-manipulation whitespace-nowrap ${o.value === value ? 'bg-blue-600 text-white font-medium' : 'bg-white text-gray-600'}`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

const TECH_CHOICES = TECHS.map((t) => ({ value: t.value, label: t.short }))
const ADD_SIDES = SIDES.filter((s) => s.value !== '')

/** เลือกจุดฝังเข็ม — จิ้มเส้นลมปราณ แล้วจิ้มเบอร์ (จิ้มซ้ำ = เอาออก) หรือพิมพ์รหัส/ชื่อพินอินก็ได้ */
export default function PointEditor({ value, onChange, disabled }: { value: AcuPoint[]; onChange: (p: AcuPoint[]) => void; disabled: boolean }) {
  const [query, setQuery] = useState('')
  const [tech, setTech] = useState<PointTech>('DN')
  const [side, setSide] = useState<'L' | 'R' | 'B' | ''>('B')
  const [meridian, setMeridian] = useState<AcuMeridian | null>(null)
  const [last, setLast] = useState<{ code: string; added: boolean } | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  const pickerRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const matches = searchPoints(query)

  const make = (code: string): AcuPoint => ({ code, side: isMidline(code) ? null : (side || null), tech })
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
  function remove(i: number) {
    if (value[i].note && !window.confirm(`เอา ${value[i].code} ออก? หมายเหตุที่พิมพ์ไว้จะหายด้วย`)) return false
    onChange(value.filter((_, n) => n !== i))
    setOpen(null)
    return true
  }
  /** ยังไม่มี = ใส่, มีแล้วแต่คนละข้าง = เปลี่ยนข้าง, เหมือนกันเป๊ะ = เอาออก */
  function toggle(code: string) {
    const point = make(code)
    const i = value.findIndex((p) => p.code === code && p.tech === tech)
    if (i < 0) onChange([...value, point])
    else if (value[i].side !== point.side) patch(i, { side: point.side })
    else {
      if (remove(i)) setLast({ code, added: false })
      return
    }
    setLast({ code, added: true })
  }

  // สลับหน้าเส้น/เบอร์แล้วความสูงเปลี่ยนมาก ต้องพากลับมาที่หัว ไม่งั้นจอค้างอยู่ช่วงล่างของฟอร์ม
  function show(m: AcuMeridian | null, target: React.RefObject<HTMLElement | null> = pickerRef) {
    setMeridian(m)
    setLast(null)
    requestAnimationFrame(() => target.current?.scrollIntoView({ block: 'start' }))
  }

  return (
    <div>
      {!disabled && (
        <div ref={pickerRef} className="scroll-mt-16 md:scroll-mt-4 space-y-2 mb-3">
          <div className="grid sm:grid-cols-2 gap-2">
            <Choices label="ข้างที่จะใส่" options={ADD_SIDES} value={side} onPick={setSide} />
            <Choices label="วิธีที่จะใช้" options={TECH_CHOICES} value={tech} onPick={setTech} />
          </div>

          {!meridian ? (
            <>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {ACU_MERIDIANS.map((m) => {
                  const count = value.filter((p) => meridianOf(p.code) === m.code).length
                  return (
                    <button key={m.code} type="button" onClick={() => show(m)}
                      className={`relative min-h-14 rounded-lg border px-1 py-1.5 text-center touch-manipulation active:bg-blue-100 ${count ? 'border-blue-400 bg-blue-50' : 'border-gray-300 bg-white'}`}>
                      <b className="block text-base font-mono text-gray-900">{m.code}</b>
                      <span className="block text-xs text-gray-500">{m.label}</span>
                      {count > 0 && <span className="absolute top-1 right-1 min-w-5 h-5 px-1 rounded-full bg-blue-600 text-white text-xs leading-5">{count}</span>}
                    </button>
                  )
                })}
              </div>
              <div className="relative">
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="หรือพิมพ์ เช่น BL23 ST36, Shenshu" className={inputClass}
                  enterKeyHint="done" autoCapitalize="characters" autoCorrect="off" autoComplete="off" spellCheck={false}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit() } else if (e.key === 'Escape') setQuery('') }} />
                {query.trim() && (
                  <div className="absolute z-10 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-64 overflow-y-auto">
                    {matches.map((p) => (
                      <button key={p.code} type="button" onClick={() => add([p.code])} className="w-full min-h-11 text-left px-3 py-2 text-sm hover:bg-gray-50">
                        <b className="font-mono">{p.code}</b> <span className="text-gray-500">{p.name}</span>
                      </button>
                    ))}
                    {matches.length === 0 && <button type="button" onClick={submit} className="w-full min-h-11 text-left px-3 py-2 text-sm text-blue-700 hover:bg-blue-50">+ เพิ่ม &quot;{query.trim()}&quot;</button>}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div>
              <p className="text-sm text-gray-600 mb-2"><b className="font-mono text-gray-900">{meridian.code}</b> {meridian.label} — จิ้มเพื่อเลือก จิ้มซ้ำเพื่อเอาออก</p>
              <div className={meridian.code === EXTRA ? 'grid grid-cols-2 sm:grid-cols-4 gap-2' : 'grid grid-cols-5 sm:grid-cols-10 gap-2'}>
                {meridian.points.map((p) => {
                  const picked = value.filter((x) => x.code === p.code)
                  const current = picked.some((x) => x.tech === tech)
                  const [first] = picked
                  const detail = picked.length > 1 ? `${picked.length} วิธี`
                    : !first ? ''
                    : first.tech === 'DN' ? (first.side === 'L' || first.side === 'R' ? sideLabel(first.side) : '')
                    // ปุ่มแคบ ใส่ข้างแบบย่อให้ชื่อวิธีไม่โดนตัด
                    : `${first.side === 'L' ? 'ซ. ' : first.side === 'R' ? 'ข. ' : ''}${techLabel(first.tech)}`
                  return (
                    <button key={p.code} type="button" onClick={() => toggle(p.code)} aria-pressed={current} aria-label={`${p.code} ${p.name}`} title={`${p.code} ${p.name}`}
                      className={`min-h-12 min-w-0 rounded-lg border px-0.5 touch-manipulation ${current ? 'border-blue-600 bg-blue-600 text-white' : picked.length ? 'border-blue-400 bg-blue-50 text-blue-800' : 'border-gray-300 bg-white text-gray-900'}`}>
                      <span className={meridian.code === EXTRA ? 'block text-sm font-medium' : 'block text-lg font-semibold tabular-nums leading-6'}>{meridian.code === EXTRA ? p.name : p.code.split('-')[1]}</span>
                      {detail && <span className="block truncate text-[11px] leading-4">{detail}</span>}
                    </button>
                  )
                })}
              </div>
              <div className="sticky bottom-0 z-10 -mx-4 mt-2 px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] bg-white border-t border-gray-200 flex items-center gap-2">
                <button type="button" onClick={() => show(null)} className="shrink-0 min-h-11 inline-flex items-center gap-1 rounded-lg border border-gray-300 pl-2 pr-3 text-sm text-gray-700 touch-manipulation"><ChevronLeft size={16} /> เปลี่ยนเส้น</button>
                <p aria-live="polite" className="flex-1 min-w-0 text-center text-xs text-gray-500">
                  {last && <span className={`block truncate text-sm font-medium ${last.added ? 'text-gray-900' : 'text-gray-400 line-through'}`}>{last.code} {findPoint(last.code)?.name}</span>}
                  เลือกแล้ว {value.length} จุด
                </p>
                <button type="button" onClick={() => show(null, listRef)} className="shrink-0 min-h-11 inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 text-sm font-medium text-white touch-manipulation"><Check size={16} /> เสร็จ</button>
              </div>
            </div>
          )}
        </div>
      )}

      <ul ref={listRef} className="scroll-mt-16 md:scroll-mt-4 divide-y divide-gray-100 border-t border-gray-100">
        {value.map((p, i) => {
          const midline = isMidline(p.code) && p.side === null
          return (
            <li key={`${p.code}-${p.tech}-${i}`}>
              <div className="flex items-center">
                <button type="button" disabled={disabled} aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)} className="flex-1 min-w-0 min-h-12 py-1.5 flex items-center gap-2 text-left touch-manipulation">
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm"><b className="font-mono text-gray-900">{p.code}</b> <span className="text-gray-400">{findPoint(p.code)?.name}</span></span>
                    <span className="block text-xs text-gray-500 break-words">{sideLabel(p.side)} · {techLabel(p.tech)}{p.note && ` · ${p.note}`}</span>
                  </span>
                  {!disabled && <ChevronDown size={16} className={`shrink-0 text-gray-400 ${open === i ? 'rotate-180' : ''}`} />}
                </button>
                {!disabled && <button type="button" onClick={() => remove(i)} aria-label={`เอา ${p.code} ออก`} className="shrink-0 w-11 h-11 -mr-2 inline-flex items-center justify-center text-gray-400 hover:text-red-600 touch-manipulation"><X size={18} /></button>}
              </div>
              {!disabled && open === i && (
                <div className="pb-3 space-y-2">
                  {!midline && <Choices label={`ข้างของ ${p.code}`} options={SIDES} value={p.side ?? ''} onPick={(v) => patch(i, { side: v || null })} />}
                  <Choices label={`วิธีของ ${p.code}`} options={TECH_CHOICES} value={p.tech} onPick={(v) => patch(i, { tech: v })} />
                  <input value={p.note ?? ''} maxLength={200} onChange={(e) => patch(i, { note: e.target.value })} placeholder="หมายเหตุ" className={inputClass} />
                </div>
              )}
            </li>
          )
        })}
        {value.length === 0 && <li className="py-3 text-sm text-gray-400">ยังไม่ได้ใส่จุดฝังเข็ม</li>}
      </ul>
    </div>
  )
}
