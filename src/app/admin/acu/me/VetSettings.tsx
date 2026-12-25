'use client'

import { useState } from 'react'
import { DOC_STATUS, docsApproved, MIN_FEE, MIN_FIXED_TRAVEL, THAI_BANKS, type AcuVet } from '@/lib/acu/types'
import { saveVetSettings, submitBank, submitCert } from '../actions'
import { Badge, cardClass, ImagePick, inputClass, labelClass, primaryBtn, useAction } from '../ui'

const DocImage = ({ url, label }: { url: string | null; label: string }) => url
  ? <a href={url} target="_blank" rel="noreferrer" className="text-sm text-blue-600 hover:underline">ดู{label}ที่ส่งไว้</a> : null

export default function VetSettings({ vet, photoUrl, bankUrl, certUrl }: { vet: AcuVet; photoUrl: string | null; bankUrl: string | null; certUrl: string | null }) {
  const { busy, run } = useAction()
  const ready = docsApproved(vet)
  const [f, setF] = useState({
    display_name: vet.display_name ?? '', phone: vet.phone ?? '', license_no: vet.license_no ?? '', fee: String(vet.fee),
    travel_mode: vet.travel_mode as string, travel_fixed_fee: String(vet.travel_fixed_fee ?? MIN_FIXED_TRAVEL), accepting: vet.accepting, photo_path: '',
  })
  const [bank, setBank] = useState({ bank_name: vet.bank_name ?? '', bank_account_no: vet.bank_account_no ?? '', bank_account_name: vet.bank_account_name ?? '', path: '' })
  const [cert, setCert] = useState('')
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((p) => ({ ...p, [k]: e.target.value }))
  const setB = (k: keyof typeof bank) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setBank((p) => ({ ...p, [k]: e.target.value }))
  // เอกสารเพิ่งถูกปรับสถานะ (server ปิดรับงานให้) — ช่องติ๊กต้องไม่ค้างค่าเดิม
  const accepting = f.accepting && ready

  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-2xl font-bold text-gray-900">ราคา / บัญชีรับเงิน</h1>
      <div className={`${cardClass} space-y-3`}>
        <label className={`flex items-center gap-3 rounded-lg px-3 py-3 ${accepting ? 'bg-green-50' : 'bg-gray-50'}`}>
          <input type="checkbox" checked={accepting} disabled={!ready} onChange={(e) => setF((p) => ({ ...p, accepting: e.target.checked }))} className="w-5 h-5 accent-green-600" />
          <span className="text-sm"><b>เปิดรับงานตามบ้าน</b>{!ready && <span className="block text-xs text-gray-500">เปิดได้หลังบัญชีและใบ certificate ด้านล่างได้รับอนุมัติ</span>}</span>
        </label>
        <div className="grid sm:grid-cols-3 gap-3">
          <div><label className={labelClass}>ชื่อที่ลูกค้าเห็น</label><input value={f.display_name} onChange={set('display_name')} placeholder="สพ.ญ. ..." className={inputClass} /></div>
          <div><label className={labelClass}>เลขใบอนุญาตฯ</label><input value={f.license_no} onChange={set('license_no')} className={inputClass} /></div>
          <div><label className={labelClass}>เบอร์โทร (ร้านเห็น)</label><input type="tel" value={f.phone} onChange={set('phone')} className={inputClass} /></div>
        </div>
        <div className="grid sm:grid-cols-3 gap-3">
          <div><label className={labelClass}>ค่ารักษา (ขั้นต่ำ {MIN_FEE.toLocaleString()})</label><input type="number" min={MIN_FEE} value={f.fee} onChange={set('fee')} className={inputClass} /></div>
          <div><label className={labelClass}>ค่าเดินทาง</label><select value={f.travel_mode} onChange={set('travel_mode')} className={inputClass}><option value="distance">ตามระยะทาง (50 + 8 บาท/กม. ไป-กลับ)</option><option value="fixed">เหมา กำหนดเอง</option></select></div>
          {f.travel_mode === 'fixed' && <div><label className={labelClass}>เหมาครั้งละ (ขั้นต่ำ {MIN_FIXED_TRAVEL})</label><input type="number" min={MIN_FIXED_TRAVEL} value={f.travel_fixed_fee} onChange={set('travel_fixed_fee')} className={inputClass} /></div>}
        </div>
        <div className="flex items-start gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {photoUrl && !f.photo_path && <img src={photoUrl} alt="" className="w-16 h-16 rounded-full object-cover" />}
          <ImagePick kind="photo" label="รูปหมอ (ลูกค้าเห็น)" onUploaded={(photo_path) => setF((p) => ({ ...p, photo_path }))} />
        </div>
        <button disabled={busy} onClick={() => run(() => saveVetSettings({ ...f, accepting }), { success: 'บันทึกแล้ว' })} className={primaryBtn}>บันทึก</button>
        <p className="text-xs text-gray-400">ส่วนแบ่งร้านตอนนี้ {Number(vet.share_pct)}% ของค่ารักษา ไม่คิดจากค่าเดินทาง</p>
      </div>

      <div className={`${cardClass} space-y-3`}>
        <div className="flex items-center justify-between"><h2 className="text-sm font-semibold text-gray-900">บัญชีรับเงิน</h2><Badge tone={DOC_STATUS[vet.bank_status].tone}>{DOC_STATUS[vet.bank_status].label}</Badge></div>
        {vet.bank_note && <p className="text-sm text-red-600">{vet.bank_note}</p>}
        <div className="grid sm:grid-cols-3 gap-3">
          <div><label className={labelClass}>ธนาคาร</label><select value={bank.bank_name} onChange={setB('bank_name')} className={inputClass}><option value="">เลือก</option>{THAI_BANKS.map((b) => <option key={b}>{b}</option>)}</select></div>
          <div><label className={labelClass}>เลขบัญชี</label><input inputMode="numeric" value={bank.bank_account_no} onChange={setB('bank_account_no')} className={inputClass} /></div>
          <div><label className={labelClass}>ชื่อบัญชี</label><input value={bank.bank_account_name} onChange={setB('bank_account_name')} className={inputClass} /></div>
        </div>
        <div className="flex flex-wrap items-start gap-3"><ImagePick kind="bank" label="แนบรูปหน้า book bank" onUploaded={(path) => setBank((p) => ({ ...p, path }))} /><DocImage url={bankUrl} label="รูป" /></div>
        <button disabled={busy || !bank.path} onClick={() => run(() => submitBank(bank), { success: 'ส่งให้ร้านตรวจแล้ว', then: () => setBank((p) => ({ ...p, path: '' })) })} className={primaryBtn}>ส่งให้ร้านอนุมัติ</button>
        <p className="text-xs text-gray-400">ลูกค้าเห็นธนาคาร เลขบัญชี และชื่อบัญชี ส่วนรูป book bank เห็นเฉพาะเจ้าของร้าน — เปลี่ยนบัญชีต้องรออนุมัติใหม่ และระบบจะปิดรับงานไว้ก่อน</p>
      </div>

      <div className={`${cardClass} space-y-3`}>
        <div className="flex items-center justify-between"><h2 className="text-sm font-semibold text-gray-900">ใบ certificate ฝังเข็ม</h2><Badge tone={DOC_STATUS[vet.cert_status].tone}>{DOC_STATUS[vet.cert_status].label}</Badge></div>
        {vet.cert_note && <p className="text-sm text-red-600">{vet.cert_note}</p>}
        <div className="flex flex-wrap items-start gap-3"><ImagePick kind="cert" label="แนบรูปใบ certificate" onUploaded={setCert} /><DocImage url={certUrl} label="รูป" /></div>
        <button disabled={busy || !cert} onClick={() => run(() => submitCert(cert), { success: 'ส่งให้ร้านตรวจแล้ว', then: () => setCert('') })} className={primaryBtn}>ส่งให้ร้านอนุมัติ</button>
      </div>
    </div>
  )
}
