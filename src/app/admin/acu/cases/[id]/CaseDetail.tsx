'use client'

import { useState } from 'react'
import { ArrowLeft, Check, Copy, MapPin, Pencil, Phone, ShoppingCart, Stethoscope, X } from 'lucide-react'
import toast from 'react-hot-toast'
import Link from '@/components/ProgressLink'
import PetAlert from '@/components/PetAlert'
import { confirmDialog } from '@/lib/confirm'
import { petAge } from '@/lib/pets'
import { SPECIES_LABELS } from '@/lib/types'
import { amountDue, baht, CASE_STATUS, fmtDateTime, toLocalInput, type AcuCase } from '@/lib/acu/types'
import { cancelCase, confirmDeposit, rejectSlip, reopenCase, respondCase, startTreatment, updateCase } from '../../actions'
import { Badge, cardClass, greenBtn, inputClass, labelClass, plainBtn, primaryBtn, useAction } from '../../ui'

export default function CaseDetail({ c, isVet, isAdmin, showShare, slipUrl, link }: {
  c: AcuCase; isVet: boolean; isAdmin: boolean; showShare: boolean; slipUrl: string | null; link: string
}) {
  const { busy, run } = useAction()
  const [editing, setEditing] = useState(false)
  const pet = c.pets
  const received = !!c.deposit_received_at
  const slipWaiting = c.status === 'accepted' && !!c.deposit_submitted_at
  const active = ['offered', 'accepted', 'confirmed'].includes(c.status)
  const linkOpen = ['accepted', 'confirmed', 'done'].includes(c.status)

  const message = c.status === 'done'
    ? `สรุปการฝังเข็มของน้อง${pet?.name ?? ''} ค่ะ\n${link}`
    : `นัดฝังเข็มน้อง${pet?.name ?? ''}\n${fmtDateTime(c.scheduled_at)}\nรวม ${baht(c.total)}${c.status === 'accepted' ? `\nกรุณาโอนมัดจำ ${baht(c.deposit_amount)} เข้าบัญชีคุณหมอ แล้วแนบสลิปในลิงก์นี้ค่ะ` : ''}\n${link}`

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); toast.success('คัดลอกแล้ว') } catch { toast.error('คัดลอกไม่ได้ กดค้างที่ลิงก์แทน') }
  }

  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex items-center gap-3">
        <Link href="/admin/acu/cases" className="p-1.5 text-gray-400 hover:text-gray-700 rounded"><ArrowLeft size={18} /></Link>
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-bold text-gray-900 font-mono">{c.case_number}</h1>
          <p className="text-xs text-gray-500">หมอ{c.vet?.name ?? '-'}</p>
        </div>
        <Badge tone={slipWaiting ? 'bg-purple-50 text-purple-700' : CASE_STATUS[c.status].tone}>{slipWaiting ? 'รอเช็คสลิป' : CASE_STATUS[c.status].label}</Badge>
      </div>

      {c.status === 'offered' && isVet && (
        <div className={`${cardClass} border-amber-200 flex flex-wrap items-center gap-2`}>
          <p className="flex-1 min-w-40 text-sm text-gray-700">ร้านส่งงานนี้มาให้ รับไหม?</p>
          <button disabled={busy} className={greenBtn} onClick={() => run(() => respondCase(c.id, true), { success: 'รับงานแล้ว' })}><Check size={15} /> รับงาน</button>
          <button disabled={busy} className={plainBtn} onClick={async () => {
            const r = await confirmDialog({ message: 'ไม่รับงานนี้?', reasonLabel: 'เหตุผล (ถ้ามี)', confirmLabel: 'ไม่รับงาน' })
            if (r.confirmed) run(() => respondCase(c.id, false, r.value), { success: 'แจ้งร้านแล้ว' })
          }}><X size={15} /> ไม่รับ</button>
        </div>
      )}
      {c.status_note && <p className="bg-gray-100 text-gray-600 text-sm rounded-lg px-4 py-2.5">{c.status_note}</p>}

      <div className={cardClass}>
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-lg font-semibold text-gray-900">{pet?.name ?? '—'} {pet?.hn && <span className="text-sm font-mono text-gray-500">HN {pet.hn}</span>}</p>
            <p className="text-sm text-gray-500">{pet && [SPECIES_LABELS[pet.species], pet.breed, petAge(pet.birth_date)].filter(Boolean).join(' · ')}</p>
          </div>
          {active && !editing && <button onClick={() => setEditing(true)} className={plainBtn}><Pencil size={14} /> แก้นัด</button>}
        </div>
        {pet && <PetAlert pet={pet} className="mt-3" />}
        {editing ? <EditForm c={c} isVet={isVet} onClose={() => setEditing(false)} /> : (
          <dl className="mt-3 space-y-2 text-sm">
            <Row k="นัด">{fmtDateTime(c.scheduled_at)}</Row>
            <Row k="เจ้าของ">{c.customers?.full_name || c.customers?.name} <a href={`tel:${c.customers?.phone}`} className="text-blue-600 inline-flex items-center gap-1"><Phone size={12} />{c.customers?.phone}</a></Row>
            <Row k="ที่อยู่">{c.address || '—'} {c.map_url && <a href={c.map_url} target="_blank" rel="noreferrer" className="text-blue-600 inline-flex items-center gap-1"><MapPin size={12} />แผนที่</a>}</Row>
            {c.symptoms && <Row k="อาการ">{c.symptoms}</Row>}
          </dl>
        )}
      </div>

      <div className={cardClass}>
        <h2 className="text-sm font-semibold text-gray-900 mb-2">ยอดเงิน (โอนเข้าบัญชีหมอโดยตรง)</h2>
        <dl className="space-y-1.5 text-sm">
          <Money k="ค่ารักษา" v={c.treatment_fee} /><Money k={`ค่าเดินทาง${c.distance_km != null ? ` (${c.distance_km} กม.)` : ''}`} v={c.travel_fee} />
          <Money k="รวม" v={c.total} bold />
          {Number(c.deposit_amount) > 0 && <Money k={received ? 'หักมัดจำ (รับแล้ว)' : 'มัดจำ (ยังไม่ได้รับ)'} v={c.deposit_amount} minus={received} />}
          <Money k={c.status === 'done' ? `เก็บวันงาน (${c.final_method === 'cash' ? 'เงินสด' : 'โอน'})` : 'คงเหลือเก็บวันงาน'} v={c.final_amount ?? amountDue(Number(c.total), Number(c.deposit_amount), received || c.status !== 'done')} bold />
          {showShare && <Money k={`ส่วนแบ่งร้าน ${Number(c.share_pct)}% ของค่ารักษา`} v={c.share_amount} dim />}
        </dl>
        {c.deposit_slip_path && slipUrl && (
          <a href={slipUrl} target="_blank" rel="noreferrer" className="block mt-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={slipUrl} alt="สลิปมัดจำ" className="max-h-64 rounded-lg border border-gray-200" />
          </a>
        )}
        {c.status === 'accepted' && isVet && (
          <div className="mt-3 flex flex-wrap gap-2">
            <button disabled={busy} className={greenBtn} onClick={async () => {
              if ((await confirmDialog({ message: `เช็คบัญชีแล้วว่ามัดจำ ${baht(c.deposit_amount)} เข้าจริง?`, tone: 'primary', confirmLabel: 'เงินเข้าแล้ว' })).confirmed)
                run(() => confirmDeposit(c.id), { success: 'ยืนยันนัดแล้ว' })
            }}><Check size={15} /> ได้รับมัดจำแล้ว</button>
            {slipWaiting && <button disabled={busy} className={plainBtn} onClick={async () => {
              const r = await confirmDialog({ message: 'เงินยังไม่เข้า?', reasonLabel: 'ข้อความถึงลูกค้า', reasonPlaceholder: 'ยังไม่พบยอดเงินเข้า กรุณาส่งสลิปใหม่', confirmLabel: 'ให้ส่งสลิปใหม่' })
              if (r.confirmed) run(() => rejectSlip(c.id, r.value))
            }}><X size={15} /> เงินไม่เข้า</button>}
          </div>
        )}
        {slipWaiting && !isVet && <p className="mt-3 text-sm text-purple-700">ลูกค้าส่งสลิปแล้ว — รอหมอเช็คบัญชีและยืนยัน</p>}
      </div>

      {linkOpen && (
        <div className={cardClass}>
          <h2 className="text-sm font-semibold text-gray-900 mb-2">ลิงก์ส่งให้ลูกค้าทาง LINE</h2>
          <p className="text-xs text-gray-500 break-all mb-3">{link}</p>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => copy(message)} className={primaryBtn}><Copy size={15} /> คัดลอกข้อความ + ลิงก์</button>
            <a href={link} target="_blank" rel="noreferrer" className={plainBtn}>ดูแบบที่ลูกค้าเห็น</a>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {isVet && linkOpen && (c.visit_id
          ? <Link href={`/admin/acu/cases/${c.id}/treat`} className={primaryBtn}><Stethoscope size={15} /> หน้ารักษา</Link>
          : <button disabled={busy} className={primaryBtn} onClick={() => run(() => startTreatment(c.id), { goto: () => `/admin/acu/cases/${c.id}/treat` })}><Stethoscope size={15} /> เริ่มรักษา</button>)}
        {!isVet && c.visit_id && <Link href={`/admin/acu/cases/${c.id}/treat`} className={plainBtn}><Stethoscope size={15} /> ดูเวชระเบียน</Link>}
        {isVet && ['accepted', 'confirmed'].includes(c.status) && <Link href={`/admin/acu/pos?case=${c.id}`} className={greenBtn}><ShoppingCart size={15} /> เก็บเงิน / ปิดงาน</Link>}
        {active && <button disabled={busy} className={`${plainBtn} ml-auto`} onClick={async () => {
          const r = await confirmDialog({
            message: `ยกเลิกงานนี้?${received || slipWaiting ? '\nลูกค้าโอนมัดจำแล้ว หมอต้องคืนเงินให้ลูกค้าเอง' : ''}`,
            reasonLabel: 'เหตุผล', reasonRequired: true, confirmLabel: 'ยกเลิกงาน', cancelLabel: 'ไม่ยกเลิก',
          })
          if (r.confirmed) run(() => cancelCase(c.id, r.value), { success: 'ยกเลิกงานแล้ว' })
        }}>ยกเลิกงาน</button>}
        {isAdmin && c.status === 'done' && <button disabled={busy} className={`${plainBtn} ml-auto`} onClick={async () => {
          if ((await confirmDialog({ message: `เปิดงานนี้กลับมาแก้?\nส่วนแบ่ง ${baht(c.share_amount)} จะหายจากยอดสะสมจนกว่าหมอจะปิดงานใหม่`, confirmLabel: 'เปิดกลับ' })).confirmed)
            run(() => reopenCase(c.id), { success: 'เปิดงานกลับแล้ว' })
        }}>เปิดงานกลับมาแก้</button>}
      </div>
    </div>
  )
}

const Row = ({ k, children }: { k: string; children: React.ReactNode }) => (
  <div className="flex gap-3"><dt className="w-16 shrink-0 text-gray-500">{k}</dt><dd className="text-gray-900 min-w-0 break-words">{children}</dd></div>
)
const Money = ({ k, v, bold, minus, dim }: { k: string; v: number; bold?: boolean; minus?: boolean; dim?: boolean }) => (
  <div className={`flex justify-between gap-3 ${bold ? 'font-semibold text-gray-900' : dim ? 'text-gray-400 border-t border-gray-100 pt-1.5' : 'text-gray-600'}`}><dt>{k}</dt><dd>{minus && '−'}{baht(v)}</dd></div>
)

function EditForm({ c, isVet, onClose }: { c: AcuCase; isVet: boolean; onClose: () => void }) {
  const { busy, run } = useAction()
  const canMoney = isVet && !c.deposit_submitted_at && !c.deposit_received_at
  const [f, setF] = useState({
    scheduled_at: toLocalInput(c.scheduled_at), address: c.address ?? '', map_url: c.map_url ?? '',
    treatment_fee: String(c.treatment_fee), travel_fee: String(c.travel_fee), deposit_amount: String(c.deposit_amount),
  })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }))
  return (
    <div className="mt-3 border-t border-gray-100 pt-3 space-y-3">
      <div><label className={labelClass}>วันและเวลานัด</label><input type="datetime-local" value={f.scheduled_at} onChange={set('scheduled_at')} className={inputClass} /></div>
      <div><label className={labelClass}>ที่อยู่</label><textarea rows={2} value={f.address} onChange={set('address')} className={inputClass} /></div>
      <div><label className={labelClass}>ลิงก์แผนที่</label><input type="url" value={f.map_url} onChange={set('map_url')} className={inputClass} /></div>
      {canMoney && (
        <div className="grid grid-cols-3 gap-3">
          <div><label className={labelClass}>ค่ารักษา</label><input type="number" value={f.treatment_fee} onChange={set('treatment_fee')} className={inputClass} /></div>
          <div><label className={labelClass}>ค่าเดินทาง</label><input type="number" value={f.travel_fee} onChange={set('travel_fee')} className={inputClass} /></div>
          <div><label className={labelClass}>มัดจำ</label><input type="number" value={f.deposit_amount} onChange={set('deposit_amount')} className={inputClass} /></div>
        </div>
      )}
      <div className="flex gap-2">
        <button disabled={busy} className={primaryBtn} onClick={() => run(() => updateCase(c.id, canMoney ? f : { scheduled_at: f.scheduled_at, address: f.address, map_url: f.map_url }), { success: 'บันทึกแล้ว', then: onClose })}>บันทึก</button>
        <button onClick={onClose} className={plainBtn}>ยกเลิก</button>
      </div>
    </div>
  )
}
