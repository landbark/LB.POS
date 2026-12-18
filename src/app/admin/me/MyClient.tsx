'use client'

import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Send, X } from 'lucide-react'
import { confirmDialog } from '@/lib/confirm'
import { thaiToday } from '@/lib/thaiDate'
import { shortDate } from '@/lib/leave'

interface Data {
  employees: { id: string; name: string }[]
  types: { id: string; name: string; days_per_year: number }[]
  cycle?: { start: string; end: string; hasStartDate: boolean }
  balance?: { type_id: string; name: string; quota: number; used: number; pending: number }[]
  requests?: {
    id: string
    leave_type_id: string
    leave_date: string
    days: number
    note: string | null
    status: 'pending' | 'approved' | 'rejected'
    review_note: string | null
  }[]
}

// บัญชี Cashier ใช้ร่วมกัน — จำชื่อที่เลือกล่าสุดไว้ที่เครื่อง ไม่ต้องเลือกใหม่ทุกครั้ง
const STORAGE_KEY = 'lb_leave_employee'

const inputClass =
  'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#C4865A]/40'

const STATUS = {
  pending: { label: 'รออนุมัติ', cls: 'bg-amber-50 text-amber-700' },
  approved: { label: 'อนุมัติแล้ว', cls: 'bg-green-50 text-green-700' },
  rejected: { label: 'ไม่อนุมัติ', cls: 'bg-red-50 text-red-600' },
} as const

export default function LeaveRequestClient() {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  // หน้าเรนเดอร์ฝั่งเครื่องอย่างเดียวก่อนโหลดข้อมูลเสร็จ (data = null ทั้งสองฝั่ง) จึงอ่าน localStorage ตอนเริ่มได้
  const [empId, setEmpId] = useState(() => (typeof window === 'undefined' ? '' : localStorage.getItem(STORAGE_KEY) ?? ''))
  const [typeId, setTypeId] = useState('')
  const [date, setDate] = useState(thaiToday())
  const [days, setDays] = useState('1')
  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)

  const load = useCallback(async (employee: string) => {
    const res = await fetch(`/api/leave-requests${employee ? `?employee=${encodeURIComponent(employee)}` : ''}`)
    const json = await res.json()
    if (!res.ok) { setError(json.error ?? 'โหลดไม่สำเร็จ'); return }
    setData(json)
    setTypeId((cur) => cur || json.types?.[0]?.id || '')
  }, [])

  const [initialEmp] = useState(empId)
  useEffect(() => {
    // ห่อใน async function — เลี่ยง setState ตรงๆ ใน effect body (react-hooks/set-state-in-effect)
    async function run() {
      await load(initialEmp)
    }
    run()
  }, [load, initialEmp])

  function pickEmployee(id: string) {
    setEmpId(id)
    if (id) localStorage.setItem(STORAGE_KEY, id)
    else localStorage.removeItem(STORAGE_KEY)
    load(id)
  }

  async function send() {
    const n = parseFloat(days)
    if (!empId) { toast.error('เลือกชื่อตัวเองก่อน'); return }
    if (!typeId) { toast.error('เลือกประเภทการลา'); return }
    if (!Number.isFinite(n) || n <= 0) { toast.error('ใส่จำนวนวัน'); return }
    const b = data?.balance?.find((x) => x.type_id === typeId)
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
      body: JSON.stringify({ employee_id: empId, leave_type_id: typeId, leave_date: date, days: n, note }),
    })
    const json = await res.json()
    setSending(false)
    if (!res.ok) { toast.error(json.error ?? 'ส่งไม่สำเร็จ'); return }
    toast.success('ส่งคำขอลาแล้ว — รอเจ้าของร้านอนุมัติ')
    setNote('')
    setDays('1')
    load(empId)
  }

  async function cancel(id: string) {
    const { confirmed } = await confirmDialog({ message: 'ยกเลิกคำขอลานี้?', confirmLabel: 'ยกเลิกคำขอ', tone: 'danger' })
    if (!confirmed) return
    const res = await fetch(`/api/leave-requests?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
    const json = await res.json()
    if (!res.ok) { toast.error(json.error ?? 'ยกเลิกไม่สำเร็จ'); return }
    toast.success('ยกเลิกคำขอแล้ว')
    load(empId)
  }

  if (error) {
    return <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{error}</div>
  }
  if (!data) return <p className="text-sm text-gray-400">กำลังโหลด…</p>

  const typeName = (id: string) => data.types.find((t) => t.id === id)?.name ?? 'ลา'
  const selected = data.employees.find((e) => e.id === empId)

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
        <label className="block text-xs font-medium text-gray-600 mb-2">ฉันคือ</label>
        <div className="flex flex-wrap gap-2">
          {data.employees.map((e) => (
            <button
              key={e.id}
              onClick={() => pickEmployee(e.id)}
              className={`px-4 py-2 rounded-lg border text-sm font-medium ${
                empId === e.id ? 'bg-[#7A4E2D] border-[#7A4E2D] text-white' : 'border-gray-200 text-gray-700 hover:bg-gray-50'
              }`}
            >
              {e.name}
            </button>
          ))}
        </div>
      </div>

      {selected && data.balance && data.cycle && (
        <>
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
            <p className="text-sm font-semibold text-gray-900">สิทธิ์วันลาของ{selected.name}</p>
            <p className="text-[11px] text-gray-400 mb-3">
              รอบ {shortDate(data.cycle.start)} – {shortDate(data.cycle.end)}
              {!data.cycle.hasStartDate && ' (นับตามปีปฏิทิน)'}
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

          <div className="bg-white rounded-xl border border-gray-100 shadow-sm">
            <p className="px-4 py-3 border-b border-gray-100 text-sm font-semibold text-gray-900">คำขอลาของ{selected.name}</p>
            <div className="divide-y divide-gray-50">
              {(data.requests ?? []).map((r) => (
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
              {(data.requests ?? []).length === 0 && (
                <p className="px-4 py-6 text-center text-sm text-gray-400">ยังไม่มีคำขอลา</p>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
