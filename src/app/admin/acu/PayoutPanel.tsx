'use client'

import { useState } from 'react'
import { Check, X } from 'lucide-react'
import { confirmDialog } from '@/lib/confirm'
import { baht, fmtDateTime, type AcuPayout } from '@/lib/acu/types'
import { createPayout, reviewPayout } from './actions'
import { Badge, cardClass, greenBtn, ImagePick, inputClass, labelClass, plainBtn, primaryBtn, useAction } from './ui'

const STATUS = {
  pending: { label: 'รอร้านยืนยัน', tone: 'bg-amber-50 text-amber-700' },
  confirmed: { label: 'หักยอดแล้ว', tone: 'bg-green-50 text-green-700' },
  rejected: { label: 'ไม่ผ่าน', tone: 'bg-red-50 text-red-700' },
}

/** ประวัติโอนส่วนแบ่ง — ส่ง left มาด้วย = เป็นหมอ มีฟอร์มแจ้งโอน */
export default function PayoutPanel({ payouts, left, names }: { payouts: AcuPayout[]; left?: number; names?: Record<string, string> }) {
  const { busy, run } = useAction()
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [path, setPath] = useState('')

  if (left === undefined && payouts.length === 0) return null
  return (
    <div className={cardClass}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-gray-900">โอนเงินเข้าร้าน</h2>
        {left !== undefined && !open && (
          <button onClick={() => { setAmount(String(left)); setOpen(true) }} disabled={left <= 0} className={primaryBtn}>แจ้งโอนเข้าร้าน</button>
        )}
      </div>
      {open && (
        <div className="mt-3 border border-gray-200 rounded-lg p-3 space-y-3">
          <p className="text-xs text-gray-500">โอนเท่าไหร่ก็ได้ ไม่เกินยอดค้าง {baht(left)} — ยอดสะสมจะลดลงหลังเจ้าของร้านยืนยันว่าเงินเข้า</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <div><label className={labelClass}>ยอดที่โอน (บาท)</label><input type="number" min="1" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} /></div>
            <div><label className={labelClass}>หมายเหตุ (ถ้ามี)</label><input value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} /></div>
          </div>
          <ImagePick kind="payout" label="แนบสลิป" onUploaded={setPath} />
          <div className="flex gap-2">
            <button disabled={busy || !path || !amount} className={greenBtn}
              onClick={() => run(() => createPayout({ amount, note, path }), { success: 'แจ้งโอนแล้ว รอร้านยืนยัน', then: () => { setOpen(false); setPath(''); setNote('') } })}>
              <Check size={15} /> ส่งให้ร้านยืนยัน
            </button>
            <button onClick={() => setOpen(false)} className={plainBtn}>ยกเลิก</button>
          </div>
        </div>
      )}
      <ul className="divide-y divide-gray-100 mt-2">
        {payouts.map((p) => (
          <li key={p.id} className="py-2.5 flex items-center gap-3 text-sm">
            <div className="flex-1 min-w-0">
              <p className="font-medium text-gray-900">{baht(p.amount)}{names && <span className="font-normal text-gray-500"> · {names[p.vet_id] ?? '-'}</span>}</p>
              <p className="text-xs text-gray-500">{fmtDateTime(p.created_at)}{p.note && ` · ${p.note}`}{p.reject_reason && ` · ${p.reject_reason}`}</p>
            </div>
            {p.slip_url && <a href={p.slip_url} target="_blank" rel="noreferrer" className="text-xs text-blue-600 hover:underline">ดูสลิป</a>}
            <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
          </li>
        ))}
        {payouts.length === 0 && <li className="py-4 text-sm text-gray-400 text-center">ยังไม่มีรายการโอน</li>}
      </ul>
    </div>
  )
}

/** canReview = เจ้าของร้านเท่านั้นที่กดยืนยันได้ หมอของร้านดูได้อย่างเดียว */
export function PayoutReview({ payouts, names, canReview }: { payouts: AcuPayout[]; names: Record<string, string>; canReview: boolean }) {
  const { busy, run } = useAction()
  if (payouts.length === 0) return null
  return (
    <div className={`${cardClass} border-amber-200`}>
      <h2 className="text-sm font-semibold text-gray-900">หมอแจ้งโอนเข้าร้าน รอยืนยัน ({payouts.length})</h2>
      <ul className="divide-y divide-gray-100 mt-1">
        {payouts.map((p) => (
          <li key={p.id} className="py-3 flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-40">
              <p className="text-sm font-medium text-gray-900">{baht(p.amount)} · {names[p.vet_id] ?? '-'}</p>
              <p className="text-xs text-gray-500">{fmtDateTime(p.created_at)}{p.note && ` · ${p.note}`}</p>
            </div>
            {p.slip_url && <a href={p.slip_url} target="_blank" rel="noreferrer" className={plainBtn}>ดูสลิป</a>}
            {canReview && <><button disabled={busy} className={greenBtn} onClick={async () => {
              if ((await confirmDialog({ message: `เช็คบัญชีร้านแล้วว่าเงินเข้า ${baht(p.amount)}?\nยอดค้างของหมอจะถูกหักทันที`, tone: 'primary', confirmLabel: 'เงินเข้าแล้ว' })).confirmed)
                run(() => reviewPayout(p.id, true), { success: 'หักยอดสะสมแล้ว' })
            }}><Check size={15} /> เงินเข้าแล้ว</button>
            <button disabled={busy} className={plainBtn} onClick={async () => {
              const r = await confirmDialog({ message: 'ไม่พบเงินเข้า?', reasonLabel: 'บอกหมอว่าเพราะอะไร', reasonRequired: true, confirmLabel: 'ไม่ผ่าน' })
              if (r.confirmed) run(() => reviewPayout(p.id, false, r.value))
            }}><X size={15} /> ไม่ผ่าน</button></>}
          </li>
        ))}
      </ul>
    </div>
  )
}
