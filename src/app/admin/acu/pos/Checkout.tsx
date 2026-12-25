'use client'

import { useState } from 'react'
import { ArrowLeft, Banknote, CheckCircle2, Landmark, Stethoscope } from 'lucide-react'
import Link from '@/components/ProgressLink'
import { confirmDialog } from '@/lib/confirm'
import { SPECIES_LABELS } from '@/lib/types'
import { amountDue, baht, fmtDateTime, MIN_FEE, type AcuCase, type PayMethod } from '@/lib/acu/types'
import { finishCase } from '../actions'
import { cardClass, useAction } from '../ui'

/** หน้าขายของหมอฝังเข็ม — มีแค่ค่ารักษา ค่าเดินทาง หักมัดจำ ไม่มีสินค้าของร้าน */
export default function Checkout({ c, bank }: { c: AcuCase; bank: { name: string; no: string; owner: string } | null }) {
  const { busy, run } = useAction()
  const [fee, setFee] = useState(String(c.treatment_fee))
  const [travel, setTravel] = useState(String(c.travel_fee))
  const [method, setMethod] = useState<PayMethod>('transfer')
  const received = !!c.deposit_received_at
  const slipWaiting = !!c.deposit_submitted_at && !received
  const total = Number(fee || 0) + Number(travel || 0)
  const due = amountDue(total, Number(c.deposit_amount), received)
  const big = 'w-full text-right text-2xl font-semibold border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-400'

  if (c.status === 'done') {
    return (
      <div className={`max-w-md mx-auto text-center ${cardClass} py-8`}>
        <CheckCircle2 size={48} className="mx-auto text-green-600" />
        <p className="mt-3 text-lg font-bold text-gray-900">ปิดงานแล้ว</p>
        <p className="text-sm text-gray-500">{c.pets?.name} · รับ{c.final_method === 'cash' ? 'เงินสด' : 'โอน'} {baht(c.final_amount)}{Number(c.deposit_amount) > 0 && ` + มัดจำ ${baht(c.deposit_amount)}`}</p>
        <p className="text-sm text-gray-500 mt-1">ส่วนแบ่งร้าน {baht(c.share_amount)} เข้ายอดสะสมแล้ว</p>
        <div className="mt-5 flex justify-center gap-2">
          <Link href={`/admin/acu/cases/${c.id}`} className="border border-gray-300 text-gray-600 text-sm px-4 py-2 rounded-lg hover:bg-gray-50">ส่งสรุปให้ลูกค้า</Link>
          <Link href="/admin/acu/pos" className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-lg">งานถัดไป</Link>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-md mx-auto space-y-3">
      <div className="flex items-center gap-3">
        <Link href="/admin/acu/pos" className="p-1.5 text-gray-400 hover:text-gray-700 rounded"><ArrowLeft size={18} /></Link>
        <div><h1 className="text-lg font-bold text-gray-900">{c.pets?.name} <span className="text-sm font-normal text-gray-500">{c.pets && SPECIES_LABELS[c.pets.species]}</span></h1>
          <p className="text-xs text-gray-500">{c.customers?.full_name || c.customers?.name} · {fmtDateTime(c.scheduled_at)}</p></div>
      </div>
      {!c.visit_id && <Link href={`/admin/acu/cases/${c.id}`} className="flex items-center gap-2 bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-xl px-4 py-2.5"><Stethoscope size={15} /> ยังไม่ได้บันทึกการรักษา</Link>}
      {slipWaiting && <Link href={`/admin/acu/cases/${c.id}`} className="block bg-purple-50 border border-purple-200 text-purple-800 text-sm rounded-xl px-4 py-2.5">ลูกค้าส่งสลิปมัดจำแล้ว — กดเข้าไปยืนยันว่าเงินเข้าก่อนถึงจะเก็บเงินได้</Link>}

      <div className={`${cardClass} space-y-3`}>
        <label className="block"><span className="text-sm text-gray-600">ค่ารักษา</span><input type="number" inputMode="decimal" min={MIN_FEE} value={fee} onChange={(e) => setFee(e.target.value)} className={big} /></label>
        <label className="block"><span className="text-sm text-gray-600">ค่าเดินทาง</span><input type="number" inputMode="decimal" min="0" value={travel} onChange={(e) => setTravel(e.target.value)} className={big} /></label>
        <dl className="border-t border-gray-100 pt-3 space-y-1.5 text-sm text-gray-600">
          <div className="flex justify-between"><dt>รวม</dt><dd>{baht(total)}</dd></div>
          {Number(c.deposit_amount) > 0 && <div className="flex justify-between"><dt>{received ? 'หักมัดจำ' : 'มัดจำ (ยังไม่ได้รับ ไม่หัก)'}</dt><dd>{received ? `−${baht(c.deposit_amount)}` : baht(0)}</dd></div>}
          <div className="flex justify-between items-baseline text-gray-900"><dt className="font-semibold">คงเหลือที่ต้องเก็บ</dt><dd className="text-3xl font-bold">{baht(due)}</dd></div>
        </dl>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {([['transfer', 'โอน', Landmark], ['cash', 'เงินสด', Banknote]] as const).map(([key, label, Icon]) => (
          <button key={key} onClick={() => setMethod(key)} aria-pressed={method === key}
            className={`flex items-center justify-center gap-2 py-3 rounded-xl border text-sm font-medium ${method === key ? 'border-orange-500 bg-orange-50 text-orange-800' : 'border-gray-200 bg-white text-gray-600'}`}><Icon size={18} /> {label}</button>
        ))}
      </div>
      {method === 'transfer' && bank && due > 0 && (
        <div className={`${cardClass} text-center`}><p className="text-sm text-gray-500">{bank.name}</p><p className="text-xl font-mono font-bold text-gray-900">{bank.no}</p><p className="text-sm text-gray-700">{bank.owner}</p></div>
      )}
      <button disabled={busy || slipWaiting || due < 0 || Number(fee) < MIN_FEE}
        onClick={async () => {
          if ((await confirmDialog({ message: due > 0 ? `ได้รับเงิน ${baht(due)} (${method === 'cash' ? 'เงินสด' : 'โอน'}) แล้ว?` : 'ปิดงาน ไม่มียอดต้องเก็บเพิ่ม?', tone: 'primary', confirmLabel: 'รับเงินแล้ว ปิดงาน' })).confirmed)
            run(() => finishCase(c.id, { treatment_fee: fee, travel_fee: travel, method }), { success: 'ปิดงานแล้ว' })
        }}
        className="w-full bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white text-lg font-bold py-3.5 rounded-xl">
        {busy ? 'กำลังบันทึก...' : `รับเงิน ${baht(due)}`}
      </button>
      {due < 0 && <p className="text-sm text-red-600 text-center">ยอดรวมน้อยกว่ามัดจำที่รับมาแล้ว</p>}
      {Number(fee) < MIN_FEE && <p className="text-sm text-red-600 text-center">ค่ารักษาขั้นต่ำ {baht(MIN_FEE)}</p>}
    </div>
  )
}
