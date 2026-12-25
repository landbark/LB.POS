'use client'

import { useState } from 'react'
import { ArrowLeft, Check, X } from 'lucide-react'
import Link from '@/components/ProgressLink'
import { confirmDialog } from '@/lib/confirm'
import { baht, DOC_STATUS, isReady } from '@/lib/acu/types'
import type { VetWithProfile } from '@/lib/acu/server'
import { reviewVetDoc, setSharePct } from '../actions'
import { Badge, cardClass, greenBtn, inputClass, plainBtn, useAction } from '../ui'

export default function VetsAdmin({ vets, urls }: { vets: VetWithProfile[]; urls: Record<string, string> }) {
  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex items-center gap-3"><Link href="/admin/acu" className="p-1.5 text-gray-400 hover:text-gray-700 rounded"><ArrowLeft size={18} /></Link><h1 className="text-2xl font-bold text-gray-900">หมอฝังเข็ม</h1></div>
      {vets.length === 0 && <p className={`${cardClass} text-sm text-gray-500`}>ยังไม่มีหมอ — เพิ่มอีเมล Google ของหมอที่ ตั้งค่า &gt; พนักงาน เลือกสิทธิ์ &quot;หมอฝังเข็มตามบ้าน&quot; แล้วให้หมอเข้าสู่ระบบหนึ่งครั้ง ชื่อจะขึ้นที่นี่</p>}
      {vets.map((v) => <VetCard key={v.user_id} v={v} urls={urls} />)}
    </div>
  )
}

function VetCard({ v, urls }: { v: VetWithProfile; urls: Record<string, string> }) {
  const { busy, run } = useAction()
  const [pct, setPct] = useState(String(Number(v.share_pct)))
  const docs = [
    { kind: 'bank' as const, title: 'บัญชีรับเงิน', status: v.bank_status, path: v.bank_doc_path, detail: v.bank_account_no && `${v.bank_name} · ${v.bank_account_no} · ${v.bank_account_name}` },
    { kind: 'cert' as const, title: 'ใบ certificate ฝังเข็ม', status: v.cert_status, path: v.cert_doc_path, detail: v.license_no && `เลขใบอนุญาตฯ ${v.license_no}` },
  ]
  return (
    <div className={`${cardClass} space-y-3`}>
      <div className="flex items-start gap-3">
        <div className="flex-1"><p className="font-semibold text-gray-900">{v.profile_name}</p>
          <p className="text-xs text-gray-500">{v.display_name} {v.phone && `· ${v.phone}`} · ค่ารักษา {baht(v.fee)} · {v.travel_mode === 'fixed' ? `เดินทางเหมา ${baht(v.travel_fixed_fee)}` : 'เดินทางตามระยะ'}</p></div>
        <Badge tone={isReady(v) ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'}>{isReady(v) ? 'รับงานอยู่' : 'ยังไม่รับงาน'}</Badge>
      </div>
      {docs.map((d) => (
        <div key={d.kind} className="border border-gray-200 rounded-lg p-3">
          <div className="flex items-center justify-between gap-3"><p className="text-sm font-medium text-gray-900">{d.title}</p><Badge tone={DOC_STATUS[d.status].tone}>{DOC_STATUS[d.status].label}</Badge></div>
          {d.detail && <p className="text-sm text-gray-600 mt-1">{d.detail}</p>}
          {d.path && urls[d.path] && (
            <a href={urls[d.path]} target="_blank" rel="noreferrer" className="block mt-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={urls[d.path]} alt={d.title} className="max-h-56 rounded border border-gray-200" />
            </a>
          )}
          {d.path && d.status !== 'rejected' && (
            <div className="flex gap-2 mt-3">
              {d.status === 'pending' && <button disabled={busy} className={greenBtn} onClick={() => run(() => reviewVetDoc(v.user_id, d.kind, d.path!, true), { success: 'อนุมัติแล้ว' })}><Check size={15} /> อนุมัติ</button>}
              <button disabled={busy} className={plainBtn} onClick={async () => {
                const r = await confirmDialog({ message: d.status === 'approved' ? 'ถอนการอนุมัติ? หมอจะรับงานใหม่ไม่ได้จนกว่าจะส่งใหม่' : 'ไม่อนุมัติเอกสารนี้?', reasonLabel: 'บอกหมอว่าเพราะอะไร', reasonRequired: true, confirmLabel: 'ไม่อนุมัติ' })
                if (r.confirmed) run(() => reviewVetDoc(v.user_id, d.kind, d.path!, false, r.value))
              }}><X size={15} /> {d.status === 'approved' ? 'ถอนอนุมัติ' : 'ไม่อนุมัติ'}</button>
            </div>
          )}
        </div>
      ))}
      <div className="flex items-end gap-2">
        <label className="text-xs font-medium text-gray-600">ส่วนแบ่งร้าน (% ของค่ารักษา)<input type="number" min="0" max="100" step="0.5" value={pct} onChange={(e) => setPct(e.target.value)} className={`${inputClass} mt-1`} /></label>
        <button disabled={busy || Number(pct) === Number(v.share_pct)} className={plainBtn} onClick={() => run(() => setSharePct(v.user_id, pct), { success: 'บันทึกแล้ว ใช้กับงานที่เปิดหลังจากนี้' })}>บันทึก</button>
      </div>
    </div>
  )
}
