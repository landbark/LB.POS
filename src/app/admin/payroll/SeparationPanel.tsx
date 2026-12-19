'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'
import { Check, Printer, Trash2, Wand2, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { confirmDialog } from '@/lib/confirm'
import { thaiToday } from '@/lib/thaiDate'
import { baht, type Employee } from '@/lib/payroll'
import { serviceLength, shortDate, type LeaveRecord, type LeaveType } from '@/lib/leave'
import { dailyWage, KIND_LABEL, payDeadline, suggestSeparation, type Separation, type SeparationKind } from '@/lib/separation'

const inputClass =
  'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#C4865A]/40'

type Amount = 'severance' | 'notice_pay' | 'unused_leave_days' | 'leave_pay' | 'other_pay'

/**
 * ลาออก / เลิกจ้าง — ระบบเสนอยอด เจ้าของแก้ได้ บันทึกแล้วพิมพ์
 * บันทึก = ใส่วันสุดท้ายที่ทำงาน + เปลี่ยนสถานะเป็นออกแล้ว (เดือนสุดท้ายยังทำเงินเดือนให้ตามปกติ)
 */
export default function SeparationPanel({
  employee: e, separation, leaveTypes, approvedLeave, onClose,
}: {
  employee: Employee
  separation: Separation | null
  leaveTypes: LeaveType[]
  approvedLeave: LeaveRecord[]
  onClose: () => void
}) {
  const router = useRouter()
  const today = thaiToday()
  const [kind, setKind] = useState<SeparationKind>(separation?.kind ?? 'resign')
  const [noticeDate, setNoticeDate] = useState(separation?.notice_date ?? today)
  const [lastDay, setLastDay] = useState(separation?.last_day ?? today)
  const [reason, setReason] = useState(separation?.reason ?? '')
  const [fault, setFault] = useState(separation?.serious_fault ?? false)
  const [note, setNote] = useState(separation?.note ?? '')
  // ช่องเงินที่เจ้าของพิมพ์เอง — ช่องที่ยังไม่แตะจะตามยอดที่ระบบเสนอ
  const [typed, setTyped] = useState<Partial<Record<Amount, string>>>(() =>
    separation
      ? {
          severance: String(Number(separation.severance)),
          notice_pay: String(Number(separation.notice_pay)),
          unused_leave_days: String(Number(separation.unused_leave_days)),
          leave_pay: String(Number(separation.leave_pay)),
          other_pay: String(Number(separation.other_pay)),
        }
      : {},
  )
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(!!separation)

  const s = useMemo(
    () =>
      suggestSeparation({
        kind, seriousFault: kind === 'terminate' && fault, salary: Number(e.base_salary), start: e.start_date,
        noticeDate, lastDay, leaveTypes, approvedLeave, employeeId: e.id,
      }),
    [kind, fault, e, noticeDate, lastDay, leaveTypes, approvedLeave],
  )
  // ค่าวันลาเสนอจากจำนวนวันในช่อง (เจ้าของแก้จำนวนวัน → เงินตามให้)
  const leaveDaysNow = typed.unused_leave_days !== undefined ? parseFloat(typed.unused_leave_days) || 0 : s.leaveDays
  const suggested: Record<Amount, number> = {
    severance: s.severance,
    notice_pay: s.noticePay,
    unused_leave_days: s.leaveDays,
    leave_pay: Math.round(leaveDaysNow * dailyWage(Number(e.base_salary)) * 100) / 100,
    other_pay: 0,
  }
  const value = (k: Amount) => (typed[k] !== undefined ? parseFloat(typed[k]!) || 0 : suggested[k])
  const shown = (k: Amount) => typed[k] ?? String(suggested[k])
  const edit = (k: Amount, v: string) => { setTyped((p) => ({ ...p, [k]: v })); setSaved(false) }
  const changed = <T,>(set: (v: T) => void) => (v: T) => { set(v); setSaved(false) }
  const total = value('severance') + value('notice_pay') + value('leave_pay') + value('other_pay')

  async function save() {
    if (!lastDay || !noticeDate) { toast.error('ใส่วันที่ให้ครบ'); return }
    if (kind === 'terminate' && fault && !reason.trim()) {
      toast.error('เลิกจ้างเพราะทำผิดร้ายแรง ต้องเขียนเหตุผล — ไม่งั้นยกขึ้นอ้างภายหลังไม่ได้')
      return
    }
    setSaving(true)
    const supabase = createClient()
    const { data: auth } = await supabase.auth.getUser()
    const row = {
      employee_id: e.id,
      kind,
      notice_date: noticeDate,
      last_day: lastDay,
      reason: reason.trim() || null,
      serious_fault: kind === 'terminate' && fault,
      severance: value('severance'),
      notice_pay: value('notice_pay'),
      unused_leave_days: value('unused_leave_days'),
      leave_pay: value('leave_pay'),
      other_pay: value('other_pay'),
      note: note.trim() || null,
      created_by: auth.user?.id ?? null,
      updated_at: new Date().toISOString(),
    }
    const { error } = await supabase.from('employee_separations').upsert(row, { onConflict: 'employee_id' })
    if (!error) {
      const { error: empErr } = await supabase
        .from('employees')
        .update({ end_date: lastDay, active: false, updated_at: new Date().toISOString() })
        .eq('id', e.id)
      if (empErr) toast.error('บันทึกแล้ว แต่เปลี่ยนสถานะพนักงานไม่สำเร็จ: ' + empErr.message)
    }
    setSaving(false)
    if (error) { toast.error('บันทึกไม่สำเร็จ: ' + error.message); return }
    toast.success(`บันทึก${KIND_LABEL[kind]}แล้ว — ทำงานวันสุดท้าย ${shortDate(lastDay)}`)
    setSaved(true)
    router.refresh()
  }

  async function remove() {
    const { confirmed } = await confirmDialog({
      message: `ยกเลิกการ${KIND_LABEL[kind]}ของ ${e.nickname || e.full_name}? จะกลับเป็น "ทำงานอยู่" และลบยอดที่บันทึกไว้`,
      confirmLabel: 'ยกเลิกการพ้นสภาพ',
      tone: 'danger',
    })
    if (!confirmed) return
    const supabase = createClient()
    const { error } = await supabase.from('employee_separations').delete().eq('employee_id', e.id)
    if (error) { toast.error(error.message); return }
    await supabase.from('employees').update({ end_date: null, active: true, updated_at: new Date().toISOString() }).eq('id', e.id)
    toast.success('ยกเลิกแล้ว — กลับเป็นทำงานอยู่')
    router.refresh()
    onClose()
  }

  const amountField = (k: Amount, label: string, why?: string, unit = 'บาท') => (
    <div>
      <label className="block text-xs font-medium text-gray-600 mb-1">{label}</label>
      <div className="flex items-center gap-2">
        <input
          className={inputClass}
          type="number"
          inputMode="decimal"
          step={k === 'unused_leave_days' ? '0.5' : '0.01'}
          value={shown(k)}
          onChange={(ev) => edit(k, ev.target.value)}
        />
        <span className="text-xs text-gray-500 shrink-0">{unit}</span>
      </div>
      {why && <p className="text-[11px] text-gray-400 mt-0.5">{why}</p>}
      {typed[k] !== undefined && value(k) !== suggested[k] && (
        <button
          onClick={() => { setTyped((p) => { const n = { ...p }; delete n[k]; return n }); setSaved(false) }}
          className="text-[11px] text-[#C4865A] hover:underline"
        >
          ระบบเสนอ {k === 'unused_leave_days' ? suggested[k] : baht(suggested[k])} — ใช้ค่านี้
        </button>
      )}
    </div>
  )

  const doc = kind === 'resign' ? 'resign' : 'terminate'

  return (
    <div className="bg-[#FDF6EE] rounded-xl border border-[#C4865A]/30 p-4 space-y-4 text-left">
      <div className="flex flex-wrap items-center gap-3">
        <p className="font-semibold text-gray-900">
          {e.nickname || e.full_name} — ลาออก / เลิกจ้าง
        </p>
        <span className="text-xs text-gray-500">
          เริ่มงาน {e.start_date ? `${shortDate(e.start_date)} · อายุงาน ${serviceLength(e.start_date, lastDay)}` : 'ยังไม่ใส่'} · เงินเดือน {baht(Number(e.base_salary))}
        </span>
        <button onClick={onClose} className="ml-auto p-1 text-gray-400 hover:text-gray-700" aria-label="ปิด"><X size={16} /></button>
      </div>

      <div className="flex gap-2">
        {(['resign', 'terminate'] as const).map((k) => (
          <button
            key={k}
            onClick={() => changed(setKind)(k)}
            className={`px-4 py-2 rounded-lg border text-sm font-medium ${
              kind === k ? 'bg-[#7A4E2D] border-[#7A4E2D] text-white' : 'bg-white border-gray-200 text-gray-700'
            }`}
          >
            {k === 'resign' ? 'พนักงานลาออกเอง' : 'ร้านเลิกจ้าง'}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">{kind === 'resign' ? 'วันที่ยื่นใบลาออก' : 'วันที่แจ้งเลิกจ้าง'}</label>
          <input type="date" className={inputClass} value={noticeDate} onChange={(ev) => changed(setNoticeDate)(ev.target.value)} />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">ทำงานวันสุดท้าย</label>
          <input type="date" className={inputClass} value={lastDay} onChange={(ev) => changed(setLastDay)(ev.target.value)} />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-gray-600 mb-1">
            {kind === 'resign' ? 'เหตุผลที่ลาออก (ถ้ามี)' : 'เหตุผลที่เลิกจ้าง'}
          </label>
          <input className={inputClass} value={reason} onChange={(ev) => changed(setReason)(ev.target.value)} />
        </div>
      </div>

      {kind === 'terminate' && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={fault} onChange={(ev) => changed(setFault)(ev.target.checked)} />
          <span>
            เลิกจ้างเพราะทำผิดร้ายแรง (เช่น ทุจริต ขาดงาน 3 วันติดโดยไม่มีเหตุ ทำผิดซ้ำหลังเตือนเป็นหนังสือ) — ไม่ต้องจ่ายค่าชดเชย
            <span className="block text-[11px] text-red-600">ต้องเขียนเหตุผลในหนังสือเลิกจ้าง ถ้าไม่ชัวร์ ถามสำนักงานแรงงานก่อน</span>
          </span>
        </label>
      )}

      <div className="bg-white rounded-lg border border-gray-100 p-3">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-gray-900 mb-2">
          <Wand2 size={14} className="text-[#C4865A]" /> เงินที่ต้องจ่ายเพิ่ม (ระบบเสนอ แก้ได้)
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {amountField('severance', 'ค่าชดเชย', s.why.severance)}
          {amountField('notice_pay', 'ค่าจ้างแทนการบอกกล่าวล่วงหน้า', s.why.notice)}
          {amountField('unused_leave_days', 'วันลาพักผ่อนคงเหลือ', s.why.leave, 'วัน')}
          {amountField('leave_pay', 'ค่าวันลาพักผ่อนคงเหลือ')}
          {amountField('other_pay', 'อื่นๆ', 'เช่น โบนัส / เงินที่ตกลงเพิ่ม')}
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">หมายเหตุ</label>
            <input className={inputClass} value={note} onChange={(ev) => changed(setNote)(ev.target.value)} />
          </div>
        </div>
        <p className="mt-3 text-sm">
          รวมจ่ายเพิ่ม <b className="text-[#7A4E2D] text-base">฿{baht(total)}</b>
          <span className="text-xs text-gray-500"> · ไม่รวมเงินเดือนถึงวันสุดท้าย (ทำในหน้าเงินเดือนตามปกติ) · จ่ายให้ครบภายใน {shortDate(payDeadline(lastDay))}</span>
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          onClick={save}
          disabled={saving}
          className="flex items-center gap-1.5 bg-[#C4865A] hover:bg-[#7A4E2D] disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg"
        >
          <Check size={14} /> {saving ? 'บันทึก...' : 'บันทึก'}
        </button>
        {saved ? (
          <a
            href={`/print/hr/${e.id}?doc=${doc}`}
            target="_blank"
            rel="noopener"
            className="flex items-center gap-1.5 border border-[#7A4E2D] text-[#7A4E2D] text-sm font-medium px-4 py-2 rounded-lg hover:bg-white"
          >
            <Printer size={14} /> ปริ้นท์{kind === 'resign' ? 'ใบลาออก' : 'หนังสือเลิกจ้าง'}
          </a>
        ) : (
          <span className="self-center text-xs text-gray-500">บันทึกก่อนแล้วปุ่มปริ้นท์จะขึ้น</span>
        )}
        {separation && (
          <button onClick={remove} className="ml-auto flex items-center gap-1 text-xs text-gray-400 hover:text-red-600">
            <Trash2 size={13} /> ยกเลิกการพ้นสภาพ
          </button>
        )}
      </div>
    </div>
  )
}
