'use client'

import { useState } from 'react'
import { Pencil, Phone, Plus } from 'lucide-react'
import Link from '@/components/ProgressLink'
import { SPECIES_LABELS, type PetSpecies } from '@/lib/types'
import { saveOwner } from '../actions'
import { cardClass, inputClass, labelClass, plainBtn, primaryBtn, useAction } from '../ui'

export interface OwnerRow {
  id: string; name: string; last_name: string | null; phone: string; address: string | null; hn: string | null
  pets: { id: string; name: string; species: PetSpecies; active: boolean }[]
}
const empty = { id: '', name: '', last_name: '', phone: '', address: '' }

export default function OwnersClient({ owners }: { owners: OwnerRow[] }) {
  const { busy, run } = useAction()
  const [query, setQuery] = useState('')
  const [form, setForm] = useState<typeof empty | null>(null)
  const q = query.trim().toLowerCase()
  const list = owners.filter((o) => !q || [o.name, o.last_name, o.phone, o.phone.replace(/\D/g, ''), o.hn, ...o.pets.map((p) => p.name)].some((v) => v?.toLowerCase().includes(q)))
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((p) => p && { ...p, [k]: e.target.value })

  return (
    <div className="max-w-3xl">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h1 className="text-2xl font-bold text-gray-900">เจ้าของ</h1>
        <button onClick={() => setForm(empty)} className={primaryBtn}><Plus size={15} /> เพิ่มเจ้าของ</button>
      </div>
      {form && (
        <form className={`${cardClass} mb-4 space-y-3`} onSubmit={(e) => {
          e.preventDefault()
          run(() => saveOwner({ ...form, id: form.id || undefined }), { success: 'บันทึกแล้ว', then: () => setForm(null) })
        }}>
          <div className="grid sm:grid-cols-3 gap-3">
            <div><label className={labelClass}>ชื่อ</label><input required value={form.name} onChange={set('name')} className={inputClass} /></div>
            <div><label className={labelClass}>นามสกุล</label><input value={form.last_name} onChange={set('last_name')} className={inputClass} /></div>
            <div><label className={labelClass}>เบอร์โทร</label><input required type="tel" value={form.phone} onChange={set('phone')} className={inputClass} /></div>
          </div>
          <div><label className={labelClass}>ที่อยู่</label><textarea rows={2} value={form.address} onChange={set('address')} className={inputClass} /></div>
          <div className="flex gap-2"><button disabled={busy} className={primaryBtn}>บันทึก</button><button type="button" onClick={() => setForm(null)} className={plainBtn}>ยกเลิก</button></div>
        </form>
      )}
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ค้นชื่อ / เบอร์ / ชื่อสัตว์" className={`${inputClass} mb-3`} />
      <div className={`${cardClass} divide-y divide-gray-100 py-1`}>
        {list.map((o) => (
          <div key={o.id} className="py-3">
            <div className="flex items-center gap-3">
              <p className="flex-1 text-sm font-medium text-gray-900">{o.name} {o.last_name} {o.hn && <span className="text-xs font-mono text-gray-400">HN {o.hn}</span>}</p>
              <a href={`tel:${o.phone}`} className="text-sm text-blue-600 inline-flex items-center gap-1"><Phone size={12} />{o.phone}</a>
              <button aria-label={`แก้ไข ${o.name}`} onClick={() => setForm({ id: o.id, name: o.name, last_name: o.last_name ?? '', phone: o.phone, address: o.address ?? '' })} className="p-1 text-gray-400 hover:text-gray-700"><Pencil size={14} /></button>
            </div>
            {o.address && <p className="text-xs text-gray-500">{o.address}</p>}
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {o.pets.filter((p) => p.active).map((p) => <Link key={p.id} href={`/admin/acu/pets/${p.id}`} className="text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 px-2.5 py-1 rounded-full">{p.name} · {SPECIES_LABELS[p.species]}</Link>)}
              <Link href={`/admin/acu/pets?add=${o.id}`} className="text-xs text-blue-600 hover:bg-blue-50 px-2.5 py-1 rounded-full">+ เพิ่มสัตว์</Link>
            </div>
          </div>
        ))}
        {list.length === 0 && <p className="py-6 text-center text-sm text-gray-400">{owners.length ? 'ไม่พบที่ค้นหา' : 'ยังไม่มีเจ้าของในรายชื่อ — เพิ่มเอง หรือรับงานจากร้านแล้วจะเข้ามาเอง'}</p>}
      </div>
    </div>
  )
}
