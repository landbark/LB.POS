'use client'

import { useEffect, useState } from 'react'
import { ArrowLeft, CalendarPlus, Eye, Save, ShoppingCart } from 'lucide-react'
import Link from '@/components/ProgressLink'
import PetAlert from '@/components/PetAlert'
import DiagnosisSelect from '@/components/DiagnosisSelect'
import VisitAttachments from '@/app/admin/visits/[id]/VisitAttachments'
import { petAge } from '@/lib/pets'
import { visitSummaryText, type DiagnosisLink } from '@/lib/diagnoses'
import { SPECIES_LABELS, type Diagnosis, type Visit, type VisitAttachment } from '@/lib/types'
import { CONSTITUTIONS, fmtDateTime, type AcuCase, type AcuPoint, type AcuRecord } from '@/lib/acu/types'
import { addDiagnosis, saveTreatment, type TreatmentInput } from '../../../actions'
import { cardClass, greenBtn, inputClass, labelClass, plainBtn, primaryBtn, useAction } from '../../../ui'
import PointEditor from './PointEditor'

export interface HistoryRow {
  id: string; visit_date: string; kind: string; weight: number | null; healthy: boolean
  diagnosis: string | null; treatment: string | null; visit_diagnoses: DiagnosisLink[] | null
  visit_acupuncture: { points: AcuPoint[]; pattern: string | null; response: string | null } | null
}

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v))

/** หน้ารักษาแบบเดียวกับหน้าตรวจรักษาของร้าน + ส่วนฝังเข็ม — ไม่มีสินค้า/ยาของร้านในหน้านี้ */
export default function TreatForm({ c, visit, acu, history, attachments, catalog, userId, role, readOnly }: {
  c: AcuCase; visit: Visit; acu: AcuRecord | null; history: HistoryRow[]; attachments: VisitAttachment[]; catalog: Diagnosis[]
  userId: string; role: string; readOnly: boolean
}) {
  const { busy, run } = useAction()
  const [picked, setPicked] = useState<Diagnosis[]>(() => (visit.visit_diagnoses ?? []).flatMap((d) => d.diagnoses ?? []) as Diagnosis[])
  const [points, setPoints] = useState<AcuPoint[]>(acu?.points ?? [])
  const [dirty, setDirty] = useState(false)
  const [f, setF] = useState(() => ({
    weight: s(visit.weight), temperature: s(visit.temperature), heart_rate: s(visit.heart_rate), resp_rate: s(visit.resp_rate),
    symptoms: s(visit.symptoms), history_taking: s(visit.history_taking), physical_exam: s(visit.physical_exam),
    diagnosis: s(visit.diagnosis), healthy: !!visit.healthy, treatment: s(visit.treatment), client_education: s(visit.client_education),
    notes: s(visit.notes), follow_up_date: s(visit.follow_up_date),
    tongue: s(acu?.tongue), pulse: s(acu?.pulse), pattern: s(acu?.pattern), constitution: s(acu?.constitution),
    needle_count: s(acu?.needle_count), duration_min: s(acu?.duration_min), ea_setting: s(acu?.ea_setting), aqua_solution: s(acu?.aqua_solution),
    pain_before: s(acu?.pain_before), pain_after: s(acu?.pain_after), response: s(acu?.response), next_plan: s(acu?.next_plan),
  }))
  type TextKey = Exclude<keyof typeof f, 'healthy'>
  const set = (k: TextKey) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setDirty(true)
    setF((p) => ({ ...p, [k]: e.target.value }))
  }

  // ปิดแท็บทั้งที่ยังไม่ได้บันทึก — ให้เบราว์เซอร์ถามก่อน
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function save(goto?: string) {
    const input: TreatmentInput = { ...f, points, diagnosis_ids: picked.map((d) => d.id) }
    run(() => saveTreatment(c.id, input), { success: 'บันทึกแล้ว', then: () => setDirty(false), ...(goto ? { goto: () => goto } : {}) })
  }

  const pet = c.pets
  const previous = history.find((h) => h.weight)
  const area = (k: TextKey, label: string, rows = 2, placeholder?: string) => (
    <div><label className={labelClass}>{label}</label><textarea rows={rows} value={f[k]} onChange={set(k)} placeholder={placeholder} className={inputClass} /></div>
  )
  const number = (k: TextKey, label: string, step = '1', max?: string) => (
    <div><label className={labelClass}>{label}</label><input type="number" min="0" max={max} step={step} value={f[k]} onChange={set(k)} className={inputClass} /></div>
  )

  return (
    <div className="max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/admin/acu/cases/${c.id}`} className="p-1.5 text-gray-400 hover:text-gray-700 rounded"><ArrowLeft size={18} /></Link>
        <div className="flex-1 min-w-40">
          <h1 className="text-xl font-bold text-gray-900 font-mono">{visit.visit_number}</h1>
          <p className="text-xs text-gray-500">{fmtDateTime(c.scheduled_at)} · หมอ{c.vet?.name ?? '-'} · ฝังเข็มตามบ้าน</p>
        </div>
        {!readOnly && <button disabled={busy} onClick={() => save()} className={primaryBtn}><Save size={15} /> {busy ? 'กำลังบันทึก...' : dirty ? 'บันทึก *' : 'บันทึก'}</button>}
      </div>
      {readOnly && <p className="flex items-center gap-2 bg-gray-100 border border-gray-200 rounded-lg px-4 py-2.5 text-sm text-gray-600"><Eye size={16} /> ดูได้อย่างเดียว — แก้ได้เฉพาะหมอเจ้าของงาน</p>}

      <div className={cardClass}>
        <p className="text-lg font-semibold text-gray-900">{pet?.name} {pet?.hn && <span className="text-sm font-mono text-gray-500">HN {pet.hn}</span>}</p>
        <p className="text-sm text-gray-500">
          {pet && [SPECIES_LABELS[pet.species], pet.breed, pet.sex && (pet.sex === 'male' ? 'ผู้' : 'เมีย'), petAge(pet.birth_date), pet.sterilized && 'ทำหมันแล้ว'].filter(Boolean).join(' · ')}
        </p>
        <p className="text-sm text-gray-500 mt-1">เจ้าของ: {c.customers?.full_name || c.customers?.name} <span className="font-mono text-gray-400">{c.customers?.phone}</span></p>
        {pet && <PetAlert pet={pet} className="mt-3" />}
      </div>

      {history.length > 0 && (
        <details className={cardClass}>
          <summary className="text-sm font-semibold text-gray-900 cursor-pointer">ประวัติครั้งก่อน ({history.length})</summary>
          <ul className="mt-2 divide-y divide-gray-100">
            {history.map((h) => (
              <li key={h.id} className="py-2 text-sm">
                <p className="text-xs text-gray-500">{fmtDateTime(h.visit_date)}{h.kind === 'home_acu' && ' · ฝังเข็มตามบ้าน'}{h.weight && ` · ${h.weight} กก.`}</p>
                <p className="text-gray-900">{visitSummaryText(h) || 'ไม่ได้บันทึกการวินิจฉัย'}</p>
                {h.treatment && <p className="text-gray-500 whitespace-pre-line">{h.treatment}</p>}
                {!!h.visit_acupuncture?.points?.length && <p className="text-gray-500 font-mono text-xs mt-0.5">{h.visit_acupuncture.points.map((p) => p.code).join(', ')}</p>}
                {h.visit_acupuncture?.response && <p className="text-gray-500">ผล: {h.visit_acupuncture.response}</p>}
              </li>
            ))}
          </ul>
        </details>
      )}

      <fieldset disabled={readOnly} className="space-y-4 min-w-0">
        <div className={cardClass}>
          <h2 className="text-sm font-semibold text-gray-900 mb-3">Vital Signs</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>{number('weight', 'Weight (kg)', '0.01')}{previous && <p className="text-xs text-gray-400 mt-1">ครั้งก่อน {previous.weight} กก.</p>}</div>
            {number('temperature', 'Temperature (°F)', '0.1')}
            {number('heart_rate', 'Heart Rate (bpm)')}
            {number('resp_rate', 'Respiratory Rate (/min)')}
          </div>
        </div>

        <div className={`${cardClass} space-y-3`}>
          {area('symptoms', 'Chief Complaint')}
          {area('history_taking', 'History Taking')}
          {area('physical_exam', 'Physical Examination')}
          <div>
            <div className="flex items-center justify-between gap-3">
              <span className={labelClass}>Assessment / Diagnosis</span>
              <label className="flex items-center gap-1.5 text-xs font-medium text-emerald-700 mb-1">
                <input type="checkbox" checked={f.healthy} onChange={(e) => { setDirty(true); setF((p) => ({ ...p, healthy: e.target.checked })) }} className="w-4 h-4 accent-emerald-600" />
                Healthy — สุขภาพปกติ
              </label>
            </div>
            <DiagnosisSelect value={picked} onChange={(d) => { setDirty(true); setPicked(d) }} catalog={catalog} disabled={readOnly}
              onAddNew={async (name) => { const r = await addDiagnosis(name).catch(() => null); return r?.ok ? r.diagnosis : null }} />
            <textarea rows={2} value={f.diagnosis} onChange={set('diagnosis')} placeholder="รายละเอียดเพิ่มเติม" className={`${inputClass} mt-2`} />
          </div>
        </div>

        <div className={`${cardClass} space-y-4 border-orange-200`}>
          <h2 className="text-sm font-semibold text-gray-900">ฝังเข็ม (Acupuncture)</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            {area('tongue', 'ลิ้น (Tongue)', 1, 'เช่น ซีด ม่วง ฝ้าขาวบาง')}
            {area('pulse', 'ชีพจร (Pulse)', 1, 'เช่น ลึก อ่อน ตึง')}
            {area('pattern', 'TCVM Pattern', 1, 'เช่น Kidney Yang deficiency, Bony Bi')}
            <div><label className={labelClass}>ธาตุ (Constitution)</label>
              <select value={f.constitution} onChange={set('constitution')} className={inputClass}><option value="">—</option>{CONSTITUTIONS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</select></div>
          </div>
          <div><p className={labelClass}>จุดฝังเข็ม{points.length > 0 && ` (${points.length})`}</p>
            <PointEditor value={points} onChange={(p) => { setDirty(true); setPoints(p) }} disabled={readOnly} /></div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {number('needle_count', 'จำนวนเข็มทั้งหมด', '1', '500')}
            {number('duration_min', 'คาเข็ม (นาที)', '1', '600')}
            {number('pain_before', 'ปวดก่อนทำ (0-10)', '1', '10')}
            {number('pain_after', 'ปวดหลังทำ (0-10)', '1', '10')}
          </div>
          {points.some((p) => p.tech === 'EA') && area('ea_setting', 'กระตุ้นไฟฟ้า — คู่จุด / ความถี่ (Hz)', 1, 'เช่น BL23-GB30 20/80-120 Hz 20 นาที')}
          {points.some((p) => p.tech === 'AQ') && area('aqua_solution', 'สารที่ฉีดเข้าจุด / ปริมาณ', 1, 'เช่น Vitamin B12 0.2 ml ต่อจุด')}
          {area('response', 'การตอบสนองหลังทำ')}
          {area('next_plan', 'แผนครั้งถัดไป', 1, 'เช่น ทุก 1 สัปดาห์ 4 ครั้ง')}
        </div>

        <div className={`${cardClass} space-y-3`}>
          {area('treatment', 'Treatment — การรักษาอื่น / ยาที่ให้', 3)}
          <div className="grid sm:grid-cols-2 gap-3">
            <div><label className={labelClass}>Notes (ลูกค้าไม่เห็น)</label><input value={f.notes} onChange={set('notes')} className={inputClass} /></div>
            <div><label className={labelClass}>Follow-up Date</label><input type="date" value={f.follow_up_date} onChange={set('follow_up_date')} className={inputClass} /></div>
          </div>
          {area('client_education', 'Client Education — คำแนะนำเจ้าของ (ลูกค้าเห็นในลิงก์หลังปิดงาน)', 3)}
        </div>
      </fieldset>

      <VisitAttachments visitId={visit.id} initial={attachments} userId={userId} role={role} locked={readOnly} />

      {!readOnly && (
        <div className="flex flex-wrap justify-end gap-2 pb-6">
          {f.follow_up_date && <button disabled={busy} className={plainBtn} onClick={() => save(`/admin/acu/cases/new?pet=${c.pet_id}&date=${f.follow_up_date}`)}><CalendarPlus size={15} /> บันทึก แล้วเปิดนัดครั้งถัดไป</button>}
          <button disabled={busy} onClick={() => save()} className={primaryBtn}><Save size={15} /> บันทึก</button>
          {['accepted', 'confirmed'].includes(c.status) && <button disabled={busy} className={greenBtn} onClick={() => save(`/admin/acu/pos?case=${c.id}`)}><ShoppingCart size={15} /> บันทึก แล้วไปเก็บเงิน</button>}
        </div>
      )}
    </div>
  )
}
