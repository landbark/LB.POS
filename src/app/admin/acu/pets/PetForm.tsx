'use client'

import { useState } from 'react'
import DateField from '@/components/DateField'
import { SPECIES_LABELS, type Breed, type Pet, type PetSpecies } from '@/lib/types'
import { savePet } from '../actions'
import { cardClass, inputClass, labelClass, plainBtn, primaryBtn, useAction } from '../ui'

export default function PetForm({ pet, owners, ownerId, breeds, onClose }: {
  pet?: Pet; owners?: { id: string; name: string }[]; ownerId?: string; breeds: Pick<Breed, 'species' | 'name'>[]; onClose: () => void
}) {
  const { busy, run } = useAction()
  const [f, setF] = useState({
    customer_id: pet?.customer_id ?? ownerId ?? '', name: pet?.name ?? '', species: (pet?.species ?? 'dog') as PetSpecies, breed: pet?.breed ?? '',
    sex: pet?.sex ?? '', birth_date: pet?.birth_date ?? '', sterilized: pet?.sterilized ?? false,
    allergies: pet?.allergies ?? '', chronic_conditions: pet?.chronic_conditions ?? '', caution: pet?.caution ?? '', notes: pet?.notes ?? '',
  })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((p) => ({ ...p, [k]: e.target.value }))
  const field = (k: 'allergies' | 'chronic_conditions' | 'caution' | 'notes', label: string) => <div><label className={labelClass}>{label}</label><input value={f[k]} onChange={set(k)} className={inputClass} /></div>
  return (
    <form className={`${cardClass} mb-4 space-y-3`} onSubmit={(e) => {
      e.preventDefault()
      const input = { ...f, id: pet?.id }
      if (pet) run(() => savePet(input), { success: 'บันทึกแล้ว', then: onClose })
      else run(() => savePet(input), { success: 'เพิ่มสัตว์แล้ว', goto: (r) => `/admin/acu/pets/${r.id}` })
    }}>
      {!pet && owners && (
        <div><label className={labelClass}>เจ้าของ</label><select required value={f.customer_id} onChange={set('customer_id')} className={inputClass}><option value="">เลือกเจ้าของ</option>{owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></div>
      )}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div><label className={labelClass}>ชื่อ</label><input required value={f.name} onChange={set('name')} className={inputClass} /></div>
        <div><label className={labelClass}>ชนิด</label><select value={f.species} onChange={(e) => setF((p) => ({ ...p, species: e.target.value as PetSpecies, breed: '' }))} className={inputClass}>{Object.entries(SPECIES_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div><label className={labelClass}>พันธุ์</label><input list="acu-breeds" value={f.breed} onChange={set('breed')} className={inputClass} /><datalist id="acu-breeds">{breeds.filter((b) => b.species === f.species).map((b) => <option key={b.name} value={b.name} />)}</datalist></div>
        <div><label className={labelClass}>เพศ</label><select value={f.sex} onChange={set('sex')} className={inputClass}><option value="">—</option><option value="male">ผู้</option><option value="female">เมีย</option></select></div>
      </div>
      <div className="grid sm:grid-cols-2 gap-3 items-end">
        <div><label className={labelClass}>วันเกิด (วัน/เดือน/ปี)</label><DateField value={f.birth_date} onChange={(v) => setF((p) => ({ ...p, birth_date: v }))} className={inputClass} /></div>
        <label className="flex items-center gap-2 text-sm text-gray-700 pb-2"><input type="checkbox" checked={f.sterilized} onChange={(e) => setF((p) => ({ ...p, sterilized: e.target.checked }))} className="w-4 h-4" /> ทำหมันแล้ว</label>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">{field('caution', 'ข้อควรระวัง (ดุ / กัด)')}{field('allergies', 'แพ้ยา / อาหาร')}{field('chronic_conditions', 'โรคประจำตัว')}{field('notes', 'หมายเหตุ')}</div>
      <div className="flex gap-2"><button disabled={busy} className={primaryBtn}>บันทึก</button><button type="button" onClick={onClose} className={plainBtn}>ยกเลิก</button></div>
    </form>
  )
}
