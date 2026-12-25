'use client'

import { useState } from 'react'
import { Plus } from 'lucide-react'
import Link from '@/components/ProgressLink'
import { hasPetWarning, petAge } from '@/lib/pets'
import { SPECIES_LABELS, type Breed, type Pet } from '@/lib/types'
import { cardClass, inputClass, primaryBtn } from '../ui'
import PetForm from './PetForm'

export default function PetsClient({ pets, owners, breeds, addFor }: { pets: Pet[]; owners: { id: string; name: string }[]; breeds: Pick<Breed, 'species' | 'name'>[]; addFor: string | null }) {
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(!!addFor)
  const q = query.trim().toLowerCase()
  const list = pets.filter((p) => !q || [p.name, p.hn, p.breed, p.customers?.full_name, p.customers?.phone].some((v) => v?.toLowerCase().includes(q)))
  return (
    <div className="max-w-3xl">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h1 className="text-2xl font-bold text-gray-900">สัตว์เลี้ยง</h1>
        <button onClick={() => setAdding(true)} disabled={owners.length === 0} className={primaryBtn}><Plus size={15} /> เพิ่มสัตว์</button>
      </div>
      {adding && <PetForm owners={owners} ownerId={addFor ?? undefined} breeds={breeds} onClose={() => setAdding(false)} />}
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ค้นชื่อสัตว์ / HN / เจ้าของ / เบอร์" className={`${inputClass} mb-3`} />
      <div className={`${cardClass} divide-y divide-gray-100 py-1`}>
        {list.map((p) => (
          <Link key={p.id} href={`/admin/acu/pets/${p.id}`} className="flex items-center gap-3 py-3 hover:bg-gray-50">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-gray-900">{p.name} {p.hn && <span className="text-xs font-mono text-gray-400">HN {p.hn}</span>}</p>
              <p className="text-xs text-gray-500 truncate">{[SPECIES_LABELS[p.species], p.breed, petAge(p.birth_date)].filter(Boolean).join(' · ')}</p>
            </div>
            {hasPetWarning(p) && <span className="text-xs bg-red-50 text-red-700 px-2 py-0.5 rounded-full">มีข้อควรระวัง</span>}
            <span className="text-xs text-gray-500">{p.customers?.full_name || p.customers?.name}</span>
          </Link>
        ))}
        {list.length === 0 && <p className="py-6 text-center text-sm text-gray-400">{pets.length ? 'ไม่พบที่ค้นหา' : owners.length ? 'ยังไม่มีสัตว์เลี้ยง' : 'เพิ่มเจ้าของที่เมนู "เจ้าของ" ก่อน'}</p>}
      </div>
    </div>
  )
}
