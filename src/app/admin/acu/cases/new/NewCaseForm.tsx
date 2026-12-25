'use client'

import { useState } from 'react'
import { baht, defaultDeposit, MIN_FEE, travelFee } from '@/lib/acu/types'
import { createCase, type PetOption } from '../../actions'
import PetPicker from '../../PetPicker'
import { cardClass, inputClass, labelClass, primaryBtn, useAction } from '../../ui'

export interface VetOption { user_id: string; name: string; fee: number; travel_mode: 'distance' | 'fixed'; travel_fixed_fee: number | null }

export default function NewCaseForm({ vets, isVet, initialPet, initialDate }: { vets: VetOption[]; isVet: boolean; initialPet: PetOption | null; initialDate: string }) {
  const { busy, run } = useAction()
  const [pet, setPet] = useState<PetOption | null>(initialPet)
  const [vetId, setVetId] = useState(vets[0].user_id)
  const [when, setWhen] = useState(initialDate ? `${initialDate}T10:00` : '')
  const [address, setAddress] = useState(initialPet?.customer.address ?? '')
  const [mapUrl, setMapUrl] = useState('')
  const [symptoms, setSymptoms] = useState('')
  const [km, setKm] = useState('')
  // null = ยังไม่แก้เอง ใช้ยอดที่ระบบคิดให้
  const [feeEdit, setFee] = useState<string | null>(null)
  const [travelEdit, setTravel] = useState<string | null>(null)
  const [depositEdit, setDeposit] = useState<string | null>(null)

  const vet = vets.find((v) => v.user_id === vetId)!
  const fee = feeEdit ?? String(vet.fee)
  const travel = travelEdit ?? String(travelFee(vet, km === '' ? null : Number(km)))
  const total = Number(fee || 0) + Number(travel || 0)
  const deposit = depositEdit ?? String(defaultDeposit(total))

  return (
    <form className={`${cardClass} space-y-4`} onSubmit={(e) => {
      e.preventDefault()
      if (!pet) return
      run(() => createCase({
        pet_id: pet.id, vet_id: vetId, scheduled_at: when, address, map_url: mapUrl, symptoms, distance_km: km,
        treatment_fee: fee, travel_fee: travel, deposit_amount: deposit,
      }), { success: isVet ? 'เปิดงานแล้ว' : 'เปิดงานแล้ว รอหมอตอบรับ', goto: (r) => `/admin/acu/cases/${r.id}` })
    }}>
      <div><label className={labelClass}>สัตว์เลี้ยง</label>
        <PetPicker value={pet} isVet={isVet} onChange={(p) => { setPet(p); if (p && !address) setAddress(p.customer.address ?? '') }} /></div>
      {!isVet && (
        <div><label className={labelClass}>หมอ</label>
          <select value={vetId} onChange={(e) => setVetId(e.target.value)} className={inputClass}>
            {vets.map((v) => <option key={v.user_id} value={v.user_id}>{v.name} — {baht(v.fee)} · {v.travel_mode === 'fixed' ? `เดินทางเหมา ${baht(v.travel_fixed_fee)}` : 'เดินทางตามระยะ'}</option>)}
          </select></div>
      )}
      <div className="grid sm:grid-cols-2 gap-3">
        <div><label className={labelClass}>วันและเวลานัด</label><input type="datetime-local" required value={when} onChange={(e) => setWhen(e.target.value)} className={inputClass} /></div>
        <div><label className={labelClass}>ระยะทางเที่ยวเดียว (กม.){vet.travel_mode === 'fixed' && ' — ไม่บังคับ'}</label>
          <input type="number" min="0" step="0.1" required={!isVet && vet.travel_mode === 'distance'} value={km} onChange={(e) => setKm(e.target.value)} className={inputClass} /></div>
      </div>
      <div><label className={labelClass}>ที่อยู่</label><textarea rows={2} value={address} onChange={(e) => setAddress(e.target.value)} className={inputClass} /></div>
      <div><label className={labelClass}>ลิงก์แผนที่ (ถ้ามี)</label><input type="url" value={mapUrl} onChange={(e) => setMapUrl(e.target.value)} placeholder="https://maps.app.goo.gl/..." className={inputClass} /></div>
      <div><label className={labelClass}>อาการ / เรื่องที่ให้ไปดู</label><textarea rows={2} value={symptoms} onChange={(e) => setSymptoms(e.target.value)} className={inputClass} /></div>
      <div className="grid grid-cols-3 gap-3">
        <div><label className={labelClass}>ค่ารักษา</label><input type="number" min={MIN_FEE} step="1" disabled={!isVet} value={fee} onChange={(e) => setFee(e.target.value)} className={inputClass} /></div>
        <div><label className={labelClass}>ค่าเดินทาง</label><input type="number" min="0" step="1" disabled={!isVet} value={travel} onChange={(e) => setTravel(e.target.value)} className={inputClass} /></div>
        <div><label className={labelClass}>มัดจำ</label><input type="number" min="0" max={total} step="1" value={deposit} onChange={(e) => setDeposit(e.target.value)} className={inputClass} /></div>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-gray-100 pt-3">
        <p className="text-sm text-gray-600">รวม <b className="text-gray-900 text-lg">{baht(total)}</b></p>
        <button disabled={busy || !pet} className={primaryBtn}>{busy ? 'กำลังบันทึก...' : 'เปิดงาน'}</button>
      </div>
      {!isVet && <p className="text-xs text-gray-400">ราคาเป็นของหมอ แก้ได้เฉพาะหมอเจ้าของงาน</p>}
    </form>
  )
}
