'use client'

import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { ChevronDown, Send, X } from 'lucide-react'
import { confirmDialog } from '@/lib/confirm'
import { thaiToday } from '@/lib/thaiDate'
import { shortDate } from '@/lib/leave'
import { baht, payout, periodLabel } from '@/lib/payroll'
import AttendanceCard from './AttendanceCard'

interface Payslip {
  period: string
  paid_at: string | null
  base_salary: number
  diligence: number
  ot_hours: number
  ot_pay: number
  holiday_days: number
  holiday_pay: number
  holiday_ot_hours: number
  holiday_ot_pay: number
  booth_days: number
  booth_pay: number
  booth_detail: string | null
  other_income: number
  other_deduction: number
  leave_days: number
  social_security: number
  advance: number
  gross: number
  net: number
  note: string | null
}

type Data =
  | { linked: false; accountName: string | null }
  | {
      linked: true
      name: string
      types: { id: string; name: string; days_per_year: number }[]
      cycle: { start: string; end: string; hasStartDate: boolean }
      balance: { type_id: string; name: string; quota: number; used: number; pending: number }[]
      requests: {
        id: string
        leave_type_id: string
        leave_date: string
        days: number
        note: string | null
        status: 'pending' | 'approved' | 'rejected'
        review_note: string | null
      }[]
      payslips: Payslip[]
      advancesThisMonth: { advance_date: string; amount: number; note: string | null }[]
    }

const inputClass =
  'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#C4865A]/40'

const STATUS = {
  pending: { label: 'รออนุมัติ', cls: 'bg-amber-50 text-amber-700' },
  approved: { label: 'อนุมัติแล้ว', cls: 'bg-green-50 text-green-700' },
  rejected: { label: 'ไม่อนุมัติ', cls: 'bg-red-50 text-red-600' },
} as const

export default function MyClient() {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [typeId, setTypeId] = useState('')
  const [date, setDate] = useState(thaiToday())
  const [days, setDays] = useState('1')
  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)
  const [openSlip, setOpenSlip] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch('/api/leave-requests')
    const json = await res.json()
    if (!res.ok) { setError(json.error ?? 'โหลดไม่สำเร็จ'); return }
    setData(json)
    if (json.linked) {
      setTypeId((cur) => cur || json.types?.[0]?.id || '')
      setOpenSlip((cur) => cur ?? json.payslips?.[0]?.period ?? null)
    }
  }, [])

  useEffect(() => {
    // ห่อใน async function — เลี่ยง setState ตรงๆ ใน effect body (react-hooks/set-state-in-effect)
    async function run() {
      await load()
    }
    run()
  }, [load])

  if (error) {
    return <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{error}</div>
  }
  if (!data) return <p className="text-sm text-gray-400">กำลังโหลด…</p>
  if (!data.linked) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        บัญชี{data.accountName ? ` "${data.accountName}"` : 'นี้'}ยังไม่ได้ผูกกับพนักงานคนไหน —
        ล็อกอินด้วยบัญชีของตัวเอง หรือให้เจ้าของร้านผูกบัญชีให้ที่หน้าเงินเดือน แท็บพนักงาน
      </div>
    )
  }

  const typeName = (id: string) => data.types.find((t) => t.id === id)?.name ?? 'ลา'
  const advanceTotal = data.advancesThisMonth.reduce((s, a) => s + Number(a.amount), 0)

  async function send() {
    if (!data?.linked) return
    const n = parseFloat(days)
    if (!typeId) { toast.error('เลือกประเภทการลา'); return }
    if (!Number.isFinite(n) || n <= 0) { toast.error('ใส่จำนวนวัน'); return }
    const b = data.balance.find((x) => x.type_id === typeId)
    if (b && b.used + b.pending + n > b.quota) {
      const { confirmed } = await confirmDialog({
        message: `${b.name}เหลือ ${Math.max(0, b.quota - b.used - b.pending)} วัน — ขอ ${n} วันจะเกินสิทธิ์ ส่งคำขอต่อไหม?`,
        confirmLabel: 'ส่งคำขอ',
        tone: 'primary',
      })
      if (!confirmed) return
    }
    setSending(true)
    const res = await fetch('/api/leave-requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leave_type_id: typeId, leave_date: date, days: n, note }),
    })
    const json = await res.json()
    setSending(false)
    if (!res.ok) { toast.error(json.error ?? 'ส่งไม่สำเร็จ'); return }
    toast.success('ส่งคำขอลาแล้ว — รอเจ้าของร้านอนุมัติ')
    setNote('')
    setDays('1')
    load()
  }

  async function cancel(id: string) {
    const { confirmed } = await confirmDialog({ message: 'ยกเลิกคำขอลานี้?', confirmLabel: 'ยกเลิกคำขอ', tone: 'danger' })
    if (!confirmed) return
    const res = await fetch(`/api/leave-requests?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
    const json = await res.json()
    if (!res.ok) { toast.error(json.error ?? 'ยกเลิกไม่สำเร็จ'); return }
    toast.success('ยกเลิกคำขอแล้ว')
    load()
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-gray-600">สวัสดี <b className="text-gray-900">{data.name}</b></p>

      <AttendanceCard />

      {/* สิทธิ์วันลา */}
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
        <p className="text-sm font-semibold text-gray-900">วันลาที่เหลือ</p>
        <p className="text-[11px] text-gray-400 mb-3">
          รอบ {shortDate(data.cycle.start)} – {shortDate(data.cycle.end)}
          {data.cycle.hasStartDate ? ' (ครบรอบเริ่มงานแล้วรีเซต)' : ' (นับตามปีปฏิทิน)'}
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {data.balance.map((b) => {
            const left = b.quota - b.used
            return (
              <div key={b.type_id} className="rounded-lg bg-[#FDF6EE] px-3 py-2">
                <p className="text-xs text-gray-600">{b.name}</p>
                <p className={`text-lg font-bold ${left < 0 ? 'text-red-600' : 'text-[#7A4E2D]'}`}>
                  เหลือ {left} <span className="text-xs font-normal text-gray-500">/ {b.quota} วัน</span>
                </p>
                {b.pending > 0 && <p className="text-[11px] text-amber-700">รออนุมัติ {b.pending} วัน</p>}
              </div>
            )
          })}
        </div>
      </div>

      {/* ขอลา */}
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
        <p className="text-sm font-semibold text-gray-900 mb-3">ขอลา</p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">ประเภท</label>
            <select className={inputClass} value={typeId} onChange={(e) => setTypeId(e.target.value)}>
              {data.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">วันที่ลา (วันแรก)</label>
            <input type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">จำนวนวัน</label>
            <input type="number" inputMode="decimal" step="0.5" min="0.5" className={inputClass} value={days} onChange={(e) => setDays(e.target.value)} />
            <p className="text-[11px] text-gray-400 mt-0.5">ลาครึ่งวันใส่ 0.5</p>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">เหตุผล</label>
            <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น ไม่สบาย / ธุระที่บ้าน" />
          </div>
        </div>
        <button
          onClick={send}
          disabled={sending}
          className="mt-3 flex items-center gap-1.5 bg-[#C4865A] hover:bg-[#7A4E2D] disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg"
        >
          <Send size={14} /> {sending ? 'กำลังส่ง…' : 'ส่งคำขอลา'}
        </button>
      </div>

      {/* คำขอลา */}
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm">
        <p className="px-4 py-3 border-b border-gray-100 text-sm font-semibold text-gray-900">คำขอลาของฉัน</p>
        <div className="divide-y divide-gray-50">
          {data.requests.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
              <span className="w-24 text-gray-500">{shortDate(r.leave_date)}</span>
              <span className="font-medium text-gray-900">{typeName(r.leave_type_id)} {r.days} วัน</span>
              {r.note && <span className="text-gray-500">{r.note}</span>}
              <span className={`ml-auto text-xs font-medium px-2 py-0.5 rounded-full ${STATUS[r.status].cls}`}>
                {STATUS[r.status].label}
              </span>
              {r.status === 'pending' && (
                <button onClick={() => cancel(r.id)} className="p-1 text-gray-300 hover:text-red-600" aria-label="ยกเลิกคำขอ">
                  <X size={15} />
                </button>
              )}
              {r.status === 'rejected' && r.review_note && (
                <p className="w-full text-xs text-red-600">เหตุผล: {r.review_note}</p>
              )}
            </div>
          ))}
          {data.requests.length === 0 && <p className="px-4 py-6 text-center text-sm text-gray-400">ยังไม่มีคำขอลา</p>}
        </div>
      </div>

      {/* เบิกล่วงหน้าเดือนนี้ */}
      {data.advancesThisMonth.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
          <p className="text-sm font-semibold text-gray-900">เบิกล่วงหน้าเดือนนี้ ฿{baht(advanceTotal)}</p>
          <p className="text-[11px] text-gray-400 mb-2">หักออกจากเงินเดือนสิ้นเดือน</p>
          {data.advancesThisMonth.map((a, i) => (
            <p key={i} className="text-sm text-gray-600">
              {shortDate(a.advance_date)} · ฿{baht(a.amount)}{a.note ? ` · ${a.note}` : ''}
            </p>
          ))}
        </div>
      )}

      {/* สลิปเงินเดือน */}
      <div className="space-y-2">
        <p className="text-sm font-semibold text-gray-900">สลิปเงินเดือน</p>
        {data.payslips.map((p) => (
          <SlipCard key={p.period} slip={p} open={openSlip === p.period} onToggle={() => setOpenSlip(openSlip === p.period ? null : p.period)} />
        ))}
        {data.payslips.length === 0 && (
          <div className="bg-white rounded-xl border border-gray-100 px-4 py-6 text-center text-sm text-gray-400">
            ยังไม่มีสลิป — ขึ้นหลังเจ้าของร้านจ่ายเงินเดือนเดือนนั้นแล้ว
          </div>
        )}
      </div>
    </div>
  )
}

function SlipCard({ slip: s, open, onToggle }: { slip: Payslip; open: boolean; onToggle: () => void }) {
  const n = (v: number) => Number(v)
  const income: [string, number, string?][] = [
    ['เงินเดือน', n(s.base_salary)],
    ['เบี้ยขยัน', n(s.diligence)],
    ['OT', n(s.ot_pay), n(s.ot_hours) ? `${n(s.ot_hours)} ชม.` : undefined],
    ['ทำงานวันหยุด', n(s.holiday_pay), n(s.holiday_days) ? `${n(s.holiday_days)} วัน` : undefined],
    ['OT ในวันหยุด', n(s.holiday_ot_pay), n(s.holiday_ot_hours) ? `${n(s.holiday_ot_hours)} ชม.` : undefined],
    ['วันออกบูธ', n(s.booth_pay), n(s.booth_days) ? `${n(s.booth_days)} วัน` : undefined],
    ['เพิ่มอื่นๆ', n(s.other_income)],
  ]
  const deduct: [string, number][] = [
    ['หักขาด/หยุดเกิน', n(s.other_deduction)],
    ['ประกันสังคม', n(s.social_security)],
    ['เบิกล่วงหน้า', n(s.advance)],
  ]

  return (
    <div className="bg-white rounded-xl border border-gray-100 shadow-sm">
      <button onClick={onToggle} className="w-full flex items-center gap-3 px-4 py-3 text-left">
        <span className="font-semibold text-gray-900">{periodLabel(s.period)}</span>
        <span className="ml-auto text-sm text-gray-500">
          ได้รับ <b className="text-[#7A4E2D]">฿{baht(payout(s.net))}</b>
        </span>
        <ChevronDown size={16} className={`text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="border-t border-gray-100 px-4 py-3 text-sm space-y-1">
          {income.filter(([, v]) => v !== 0).map(([label, v, sub]) => (
            <div key={label} className="flex justify-between">
              <span className="text-gray-600">{label}{sub && <span className="text-gray-400"> ({sub})</span>}</span>
              <span>{baht(v)}</span>
            </div>
          ))}
          <div className="flex justify-between font-semibold border-t border-gray-100 pt-1">
            <span>รวม</span><span>{baht(n(s.gross) + n(s.other_deduction))}</span>
          </div>
          {deduct.filter(([, v]) => v !== 0).map(([label, v]) => (
            <div key={label} className="flex justify-between text-red-600">
              <span>{label}</span><span>−{baht(v)}</span>
            </div>
          ))}
          <div className="flex justify-between font-bold text-[#7A4E2D] border-t border-gray-100 pt-1 text-base">
            <span>ได้รับสุทธิ</span><span>฿{baht(payout(s.net))}</span>
          </div>
          {n(s.leave_days) > 0 && <p className="text-xs text-gray-500 pt-1">ลาเดือนนี้ {n(s.leave_days)} วัน</p>}
          {s.booth_detail && n(s.booth_pay) > 0 && <p className="text-xs text-gray-500">{s.booth_detail}</p>}
          {s.note && <p className="text-xs text-gray-500">หมายเหตุ: {s.note}</p>}
          {s.paid_at && (
            <p className="text-[11px] text-gray-400">
              จ่ายเมื่อ {new Date(s.paid_at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
