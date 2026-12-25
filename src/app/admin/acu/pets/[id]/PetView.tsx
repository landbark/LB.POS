'use client'

import { useState } from 'react'
import { ArrowLeft, CalendarPlus, Pencil } from 'lucide-react'
import Link from '@/components/ProgressLink'
import PetAlert from '@/components/PetAlert'
import { petAge } from '@/lib/pets'
import { visitSummaryText } from '@/lib/diagnoses'
import { SPECIES_LABELS, type Breed, type Pet } from '@/lib/types'
import { fmtDateTime } from '@/lib/acu/types'
import type { HistoryRow } from '../../cases/[id]/treat/TreatForm'
import { cardClass, plainBtn, primaryBtn } from '../../ui'
import PetForm from '../PetForm'

export type PetVisit = HistoryRow & { visit_number: string }

export default function PetView({ pet, visits, caseByVisit, breeds }: { pet: Pet; visits: PetVisit[]; caseByVisit: Record<string, string>; breeds: Pick<Breed, 'species' | 'name'>[] }) {
  const [editing, setEditing] = useState(false)
  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin/acu/pets" className="p-1.5 text-gray-400 hover:text-gray-700 rounded"><ArrowLeft size={18} /></Link>
        <div className="flex-1 min-w-40">
          <h1 className="text-2xl font-bold text-gray-900">{pet.name} {pet.hn && <span className="text-sm font-mono text-gray-500">HN {pet.hn}</span>}</h1>
          <p className="text-sm text-gray-500">{[SPECIES_LABELS[pet.species], pet.breed, pet.sex && (pet.sex === 'male' ? 'ผู้' : 'เมีย'), petAge(pet.birth_date), pet.sterilized && 'ทำหมันแล้ว'].filter(Boolean).join(' · ')}</p>
          <p className="text-sm text-gray-500">เจ้าของ: {pet.customers?.full_name || pet.customers?.name} · {pet.customers?.phone}</p>
        </div>
        <button onClick={() => setEditing(!editing)} className={plainBtn}><Pencil size={14} /> แก้ไข</button>
        <Link href={`/admin/acu/cases/new?pet=${pet.id}`} className={primaryBtn}><CalendarPlus size={15} /> เปิดงาน</Link>
      </div>
      <PetAlert pet={pet} />
      {editing && <PetForm pet={pet} breeds={breeds} onClose={() => setEditing(false)} />}
      <div className={cardClass}>
        <h2 className="text-sm font-semibold text-gray-900 mb-1">ประวัติการรักษา</h2>
        <ul className="divide-y divide-gray-100">
          {visits.map((v) => {
            const body = (
              <>
                <p className="text-xs text-gray-500">{fmtDateTime(v.visit_date)}{v.kind === 'home_acu' && ' · ฝังเข็มตามบ้าน'}{v.weight && ` · ${v.weight} กก.`}</p>
                <p className="text-sm text-gray-900">{visitSummaryText(v) || 'ไม่ได้บันทึกการวินิจฉัย'}</p>
                {v.treatment && <p className="text-sm text-gray-500 whitespace-pre-line">{v.treatment}</p>}
                {!!v.visit_acupuncture?.points?.length && <p className="text-xs font-mono text-gray-500">{v.visit_acupuncture.points.map((p) => p.code).join(', ')}</p>}
              </>
            )
            return <li key={v.id}>{caseByVisit[v.id]
              ? <Link href={`/admin/acu/cases/${caseByVisit[v.id]}/treat`} className="block py-2.5 hover:bg-gray-50">{body}</Link>
              : <div className="py-2.5">{body}</div>}</li>
          })}
          {visits.length === 0 && <li className="py-6 text-center text-sm text-gray-400">ยังไม่มีประวัติ</li>}
        </ul>
      </div>
    </div>
  )
}
