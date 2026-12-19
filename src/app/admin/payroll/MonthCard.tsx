'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'
import { ChevronDown, Check, Save, Store, Trash2, Unlock, UserPlus, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { confirmDialog } from '@/lib/confirm'
import {
  baht, boothPay, daysOffLabel, defaultItem, grossOf, holidayOtRate, holidayRate, monthRange, netOf, otRate,
  payFor, payout, periodLabel, socialSecurityOf, BOOTH_OT_HOURS,
  type Employee, type PayrollItem, type PayrollItemFields, type PayrollMonth, type SalaryAdvance,
} from '@/lib/payroll'
import { lastDay, leaveNote, leaveYear, quotaFor, shortDate, usedByType, type LeaveRecord, type LeaveType } from '@/lib/leave'

const NUM_KEYS = [
  'base_salary', 'diligence', 'ot_hours', 'ot_pay', 'holiday_days', 'holiday_pay',
  'holiday_ot_hours', 'holiday_ot_pay', 'booth_days', 'booth_pay',
  'other_income', 'other_deduction', 'leave_days', 'social_security', 'advance',
] as const
type NumKey = (typeof NUM_KEYS)[number]
type Draft = Record<NumKey, string> & { note: string; booth_detail: string }

// ช่องที่ทำให้ "รวม" เปลี่ยน → คิดประกันสังคมใหม่ (ถ้าพนักงานคนนั้นหักประกันสังคม)
const GROSS_KEYS: NumKey[] = [
  'base_salary', 'diligence', 'ot_pay', 'holiday_pay', 'holiday_ot_pay', 'booth_pay', 'other_income', 'other_deduction',
  'ot_hours', 'holiday_days', 'holiday_ot_hours',
]

/** วันออกบูธของเดือน (หนึ่งวันอาจมีหลายรอบ เช่นเปิดรอบซ้ำ) */
export interface BoothDay {
  date: string
  names: string[]
}

const fmtRate = (v: number) => baht(Math.round(v * 100) / 100)

const toDraft = (it: PayrollItem): Draft => ({
  ...(Object.fromEntries(NUM_KEYS.map((k) => [k, String(Number(it[k]))])) as Record<NumKey, string>),
  note: it.note ?? '',
  booth_detail: it.booth_detail ?? '',
})

const n = (s: string) => {
  const v = parseFloat(s)
  return Number.isFinite(v) ? v : 0
}

const toFields = (d: Draft): PayrollItemFields => ({
  ...(Object.fromEntries(NUM_KEYS.map((k) => [k, n(d[k])])) as Record<NumKey, number>),
  note: d.note.trim() || null,
  booth_detail: d.booth_detail.trim() || null,
})

export default function MonthCard({
  month, items, employees, empById, advances, leaveTypes, leaveRecords, boothDays, open, onToggle,
}: {
  month: PayrollMonth
  items: PayrollItem[]
  employees: Employee[]
  empById: Map<string, Employee>
  advances: SalaryAdvance[]
  leaveTypes: LeaveType[]
  leaveRecords: LeaveRecord[]
  boothDays: BoothDay[]
  open: boolean
  onToggle: () => void
}) {
  const router = useRouter()
  const paid = month.status === 'paid'
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(items.map((it) => [it.id, toDraft(it)]))
  )
  const [dirty, setDirty] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [addEmp, setAddEmp] = useState('')
  const [boothPick, setBoothPick] = useState<Set<string>>(() => new Set(boothDays.map((b) => b.date)))
  const [boothHours, setBoothHours] = useState(String(BOOTH_OT_HOURS))

  const { start, end } = monthRange(month.period)

  // ยอดเบิกที่บันทึกไว้ในเดือนนี้ ต่อคน
  const loggedAdvance = useMemo(() => {
    const map = new Map<string, number>()
    for (const a of advances) {
      if (a.advance_date >= start && a.advance_date < end) {
        map.set(a.employee_id, (map.get(a.employee_id) ?? 0) + Number(a.amount))
      }
    }
    return map
  }, [advances, start, end])

  // วันลาที่บันทึกไว้ในเดือนนี้ ต่อคน
  const monthLeaves = (employeeId: string) =>
    leaveRecords.filter((r) => r.employee_id === employeeId && r.leave_date >= start && r.leave_date < end)
  const loggedLeave = (employeeId: string) => monthLeaves(employeeId).reduce((s, r) => s + Number(r.days), 0)

  // สิทธิ์วันลาของรอบที่วันสุดท้ายของเดือนนี้ตกอยู่ (รอบนับจากวันเริ่มงาน)
  function leaveBalance(emp: Employee) {
    const range = leaveYear(emp.start_date, lastDay(end))
    const used = usedByType(leaveRecords, emp.id, range)
    return {
      range,
      list: leaveTypes
        .filter((t) => t.active || used.has(t.id))
        .map((t) => ({ name: t.name, used: used.get(t.id) ?? 0, quota: quotaFor(t, emp.start_date, range) })),
    }
  }

  const rows = items.map((it) => ({ it, emp: empById.get(it.employee_id), d: drafts[it.id] ?? toDraft(it) }))
  const live = rows.map(({ it, d }) => {
    const f = toFields(d)
    return { id: it.id, gross: grossOf(f), net: netOf(f), f }
  })
  const totalGross = live.reduce((s, r) => s + r.gross, 0)
  const totalNet = live.reduce((s, r) => s + payout(r.net), 0)

  function change(id: string, key: NumKey | 'note', value: string) {
    const it = items.find((x) => x.id === id)
    const emp = it ? empById.get(it.employee_id) : undefined
    setDrafts((prev) => {
      const d = { ...prev[id], [key]: value }
      if (emp) {
        if (key === 'ot_hours') d.ot_pay = String(payFor(n(value), otRate(emp)))
        if (key === 'holiday_days') d.holiday_pay = String(payFor(n(value), holidayRate(emp)))
        if (key === 'holiday_ot_hours') d.holiday_ot_pay = String(payFor(n(value), holidayOtRate(emp)))
        if (GROSS_KEYS.includes(key as NumKey) && emp.social_security) {
          d.social_security = String(socialSecurityOf(emp, grossOf(toFields(d))))
        }
      }
      return { ...prev, [id]: d }
    })
    setDirty((prev) => new Set(prev).add(id))
  }

  /** คิดเงินออกบูธจากวันที่ติ๊กไว้ ให้ทุกคนที่ตั้งว่า "ทำงานวันออกบูธ" (คนไปบูธ + คนอยู่ร้าน) (ทับค่าบูธเดิมของเดือนนี้) */
  function applyBooth() {
    const dates = boothDays.map((b) => b.date).filter((d) => boothPick.has(d))
    const hours = n(boothHours)
    const touched: string[] = []
    setDrafts((prev) => {
      const next = { ...prev }
      for (const it of items) {
        const emp = empById.get(it.employee_id)
        if (!emp) continue
        const cur = next[it.id] ?? toDraft(it)
        if (!emp.booth_staff && n(cur.booth_pay) === 0) continue
        const b = emp.booth_staff ? boothPay(emp, dates, hours) : { days: 0, pay: 0, detail: null }
        const d = { ...cur, booth_days: String(b.days), booth_pay: String(b.pay), booth_detail: b.detail ?? '' }
        if (emp.social_security) d.social_security = String(socialSecurityOf(emp, grossOf(toFields(d))))
        next[it.id] = d
        touched.push(it.id)
      }
      return next
    })
    setDirty((prev) => new Set([...prev, ...touched]))
    toast.success(`คิดเงินออกบูธ ${dates.length} วันแล้ว — กดบันทึกเพื่อเก็บ`)
  }

  async function saveDirty() {
    if (dirty.size === 0) return true
    const supabase = createClient()
    const now = new Date().toISOString()
    const results = await Promise.all(
      [...dirty].map((id) =>
        supabase.from('payroll_items').update({ ...toFields(drafts[id]), updated_at: now }).eq('id', id)
      )
    )
    const err = results.find((r) => r.error)?.error
    if (err) {
      toast.error('บันทึกไม่สำเร็จ: ' + err.message)
      return false
    }
    return true
  }

  async function save() {
    setBusy(true)
    const ok = await saveDirty()
    setBusy(false)
    if (!ok) return
    toast.success('บันทึกแล้ว')
    setDirty(new Set())
    router.refresh()
  }

  async function markPaid() {
    const { confirmed } = await confirmDialog({
      title: `จ่ายเงินเดือน ${periodLabel(month.period)}`,
      message: `ยอดจ่ายสุทธิรวม ฿${baht(totalNet)} (${items.length} คน) — บันทึกว่าจ่ายแล้วจะล็อกไม่ให้แก้ (ปลดล็อกทีหลังได้)`,
      confirmLabel: 'จ่ายแล้ว',
      tone: 'primary',
    })
    if (!confirmed) return
    setBusy(true)
    if (!(await saveDirty())) { setBusy(false); return }
    const { error } = await createClient()
      .from('payroll_months')
      .update({ status: 'paid', paid_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', month.id)
    setBusy(false)
    if (error) { toast.error('ไม่สำเร็จ: ' + error.message); return }
    toast.success('บันทึกว่าจ่ายแล้ว')
    router.refresh()
  }

  async function reopen() {
    const { confirmed } = await confirmDialog({
      message: `ปลดล็อก ${periodLabel(month.period)} กลับมาแก้ไข?`,
      confirmLabel: 'ปลดล็อก',
      tone: 'primary',
    })
    if (!confirmed) return
    const { error } = await createClient()
      .from('payroll_months')
      .update({ status: 'draft', paid_at: null, updated_at: new Date().toISOString() })
      .eq('id', month.id)
    if (error) { toast.error('ไม่สำเร็จ: ' + error.message); return }
    router.refresh()
  }

  async function removeMonth() {
    const { confirmed } = await confirmDialog({
      message: `ลบเงินเดือน ${periodLabel(month.period)} ทั้งเดือน? (บันทึกเบิกล่วงหน้าไม่หาย)`,
      confirmLabel: 'ลบ',
      tone: 'danger',
    })
    if (!confirmed) return
    const { error } = await createClient().from('payroll_months').delete().eq('id', month.id)
    if (error) { toast.error('ลบไม่สำเร็จ: ' + error.message); return }
    toast.success('ลบแล้ว')
    router.refresh()
  }

  async function removeRow(it: PayrollItem) {
    const emp = empById.get(it.employee_id)
    const { confirmed } = await confirmDialog({
      message: `เอา ${emp?.nickname || emp?.full_name || 'พนักงาน'} ออกจากเงินเดือนเดือนนี้?`,
      confirmLabel: 'เอาออก',
      tone: 'danger',
    })
    if (!confirmed) return
    const { error } = await createClient().from('payroll_items').delete().eq('id', it.id)
    if (error) { toast.error('ไม่สำเร็จ: ' + error.message); return }
    router.refresh()
  }

  async function addRow() {
    const emp = empById.get(addEmp)
    if (!emp) return
    const { error } = await createClient().from('payroll_items').insert({
      month_id: month.id,
      employee_id: emp.id,
      sort_order: items.length,
      ...defaultItem(emp, loggedAdvance.get(emp.id) ?? 0, {
        leave_days: loggedLeave(emp.id),
        note: leaveNote(monthLeaves(emp.id), leaveTypes) || null,
        ...(emp.booth_staff ? (({ days, pay, detail }) => ({ booth_days: days, booth_pay: pay, booth_detail: detail }))(
          boothPay(emp, boothDays.map((b) => b.date))
        ) : {}),
      }),
    })
    if (error) { toast.error('ไม่สำเร็จ: ' + error.message); return }
    setAddEmp('')
    router.refresh()
  }

  const notInMonth = employees.filter((e) => !items.some((it) => it.employee_id === e.id))
  const name = (emp?: Employee) => emp?.nickname || emp?.full_name || '— ไม่พบพนักงาน —'

  // คอลัมน์ที่เดือนนี้เป็นศูนย์ทุกคน ไม่ต้องโชว์ในตารางย้อนหลัง
  const has = (k: NumKey) => live.some((r) => r.f[k] !== 0)

  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-100">
      <button onClick={onToggle} className="w-full flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left">
        <span className="font-semibold text-gray-900">{periodLabel(month.period)}</span>
        <span
          className={`text-xs font-medium px-2 py-0.5 rounded-full ${
            paid ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700'
          }`}
        >
          {paid
            ? `จ่ายแล้ว${month.paid_at ? ' ' + new Date(month.paid_at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) : ''}`
            : 'ยังไม่จ่าย'}
        </span>
        <span className="text-xs text-gray-400">{items.length} คน</span>
        <span className="ml-auto text-sm text-gray-500">
          รวม <b className="text-gray-900">฿{baht(totalGross)}</b>
          <span className="mx-2 text-gray-300">·</span>
          จ่ายสุทธิ <b className="text-[#7A4E2D]">฿{baht(totalNet)}</b>
        </span>
        <ChevronDown size={16} className={`text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="border-t border-gray-100 px-4 py-4">
          {paid ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm whitespace-nowrap">
                <thead>
                  <tr className="text-xs text-gray-500 border-b border-gray-100">
                    <th className="text-left font-medium py-2 pr-3">พนักงาน</th>
                    <th className="text-right font-medium py-2 px-2">เงินเดือน</th>
                    {has('diligence') && <th className="text-right font-medium py-2 px-2">เบี้ยขยัน</th>}
                    <th className="text-right font-medium py-2 px-2">OT</th>
                    <th className="text-right font-medium py-2 px-2">ทำวันหยุด</th>
                    {has('holiday_ot_pay') && <th className="text-right font-medium py-2 px-2">OT วันหยุด</th>}
                    {has('booth_pay') && <th className="text-right font-medium py-2 px-2">ออกบูธ</th>}
                    {(has('other_income') || has('other_deduction')) && <th className="text-right font-medium py-2 px-2">เพิ่ม/หัก</th>}
                    <th className="text-right font-medium py-2 px-2">รวม</th>
                    {has('social_security') && <th className="text-right font-medium py-2 px-2">ประกันสังคม</th>}
                    <th className="text-right font-medium py-2 px-2">เบิก</th>
                    <th className="text-right font-medium py-2 px-2">สุทธิ</th>
                    <th className="text-left font-medium py-2 px-2">ลา</th>
                    <th className="text-left font-medium py-2 pl-2">หมายเหตุ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {rows.map(({ it, emp }, i) => {
                    const f = live[i].f
                    const other = f.other_income - f.other_deduction
                    return (
                      <tr key={it.id}>
                        <td className="py-2 pr-3">
                          <p className="font-medium text-gray-900">{name(emp)}</p>
                          {emp?.nickname && <p className="text-[11px] text-gray-400">{emp.full_name}</p>}
                        </td>
                        <td className="text-right px-2">{baht(f.base_salary)}</td>
                        {has('diligence') && <td className="text-right px-2">{baht(f.diligence)}</td>}
                        <td className="text-right px-2">
                          {f.ot_pay ? <>{baht(f.ot_pay)} <span className="text-[11px] text-gray-400">({f.ot_hours} ชม.)</span></> : '-'}
                        </td>
                        <td className="text-right px-2">
                          {f.holiday_pay ? <>{baht(f.holiday_pay)} <span className="text-[11px] text-gray-400">({f.holiday_days} วัน)</span></> : '-'}
                        </td>
                        {has('holiday_ot_pay') && (
                          <td className="text-right px-2">
                            {f.holiday_ot_pay ? <>{baht(f.holiday_ot_pay)} <span className="text-[11px] text-gray-400">({f.holiday_ot_hours} ชม.)</span></> : '-'}
                          </td>
                        )}
                        {has('booth_pay') && (
                          <td className="text-right px-2" title={it.booth_detail ?? ''}>
                            {f.booth_pay ? <>{baht(f.booth_pay)} <span className="text-[11px] text-gray-400">({f.booth_days} วัน)</span></> : '-'}
                          </td>
                        )}
                        {(has('other_income') || has('other_deduction')) && (
                          <td className={`text-right px-2 ${other < 0 ? 'text-red-600' : ''}`}>{other ? baht(other) : '-'}</td>
                        )}
                        <td className="text-right px-2 font-medium">{baht(live[i].gross)}</td>
                        {has('social_security') && <td className="text-right px-2 text-red-600">{f.social_security ? '−' + baht(f.social_security) : '-'}</td>}
                        <td className="text-right px-2 text-red-600">{f.advance ? '−' + baht(f.advance) : '-'}</td>
                        <td className="text-right px-2 font-bold text-[#7A4E2D]">{baht(payout(live[i].net))}</td>
                        <td className="px-2 text-gray-600">{f.leave_days ? `${f.leave_days} วัน` : '-'}</td>
                        <td className="pl-2 text-gray-500 max-w-[16rem] truncate" title={it.note ?? ''}>{it.note}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="space-y-3">
              {boothDays.length > 0 && (
                <div className="rounded-lg border border-[#C4865A]/30 bg-[#FDF6EE] p-3">
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-[#7A4E2D] mb-2">
                    <Store size={15} /> ออกบูธเดือนนี้ {boothDays.length} วัน
                  </p>
                  <div className="flex flex-wrap gap-2 mb-2">
                    {boothDays.map((b) => (
                      <label key={b.date} className="flex items-center gap-1.5 bg-white border border-gray-200 rounded-lg px-2.5 py-1 text-sm">
                        <input
                          type="checkbox"
                          checked={boothPick.has(b.date)}
                          onChange={() => setBoothPick((prev) => {
                            const next = new Set(prev)
                            if (next.has(b.date)) next.delete(b.date)
                            else next.add(b.date)
                            return next
                          })}
                        />
                        <span>{shortDate(b.date)}</span>
                        <span className="text-[11px] text-gray-400">{b.names.join(', ')}</span>
                      </label>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-gray-600">OT คนละ</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      value={boothHours}
                      onChange={(e) => setBoothHours(e.target.value)}
                      className="w-16 border border-gray-200 rounded-lg px-2 py-1 text-right"
                    />
                    <span className="text-gray-600">ชม./วัน ·</span>
                    <span className="text-gray-500">
                      {items.filter((it) => empById.get(it.employee_id)?.booth_staff).map((it) => name(empById.get(it.employee_id))).join(', ') || 'ยังไม่มีใครตั้งให้ทำงานวันออกบูธ'}
                    </span>
                    <button
                      onClick={applyBooth}
                      className="ml-auto bg-[#C4865A] hover:bg-[#7A4E2D] text-white text-sm font-medium px-3 py-1 rounded-lg"
                    >
                      คิดเงินออกบูธ
                    </button>
                  </div>
                  <p className="text-[11px] text-gray-500 mt-1.5">
                    วันออกบูธทำงานสองคน (คนนึงไปบูธ คนนึงอยู่ร้าน) คนละ 8 + OT ·
                    ตรงวันทำงาน = OT 1.5 เท่า · ตรงวันหยุดประจำสัปดาห์ของคนนั้น = ค่าทำงานวันหยุด +1 เท่า และ OT 3 เท่า ·
                    เอาติ๊กออกถ้าเป็นรอบทดสอบหรือไม่ได้ไปจริง
                  </p>
                </div>
              )}
              {rows.map(({ it, emp, d }, i) => {
                const logged = loggedAdvance.get(it.employee_id) ?? 0
                const leaveLogged = loggedLeave(it.employee_id)
                const balance = emp ? leaveBalance(emp) : null
                return (
                  <div key={it.id} className="rounded-lg border border-gray-200 p-3">
                    <div className="flex items-start gap-2 mb-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-gray-900">{name(emp)}</p>
                        <p className="text-[11px] text-gray-400">
                          {emp?.full_name}
                          {emp && ` · ${daysOffLabel(emp.days_off ?? [])} · OT ฿${fmtRate(otRate(emp))}/ชม. · ทำวันหยุด ฿${fmtRate(holidayRate(emp))}/วัน · OT วันหยุด ฿${fmtRate(holidayOtRate(emp))}/ชม.`}
                          {emp?.social_security && ` · ประกันสังคม ${emp.social_security_rate}%`}
                        </p>
                        {balance && balance.list.length > 0 && (
                          <p className="text-[11px] text-gray-500 mt-0.5">
                            วันลารอบ {shortDate(balance.range.start)} – {shortDate(lastDay(balance.range.end))}:{' '}
                            {balance.list.map((b, j) => (
                              <span key={b.name} className={b.used > b.quota ? 'text-red-600 font-medium' : ''}>
                                {j > 0 && ' · '}{b.name} {b.used}/{b.quota}
                              </span>
                            ))}
                          </p>
                        )}
                      </div>
                      <button onClick={() => removeRow(it)} className="ml-auto p-1 text-gray-300 hover:text-red-600" aria-label="เอาออก">
                        <X size={15} />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
                      <Field label="เงินเดือน" value={d.base_salary} onChange={(v) => change(it.id, 'base_salary', v)} />
                      <Field label="เบี้ยขยัน" value={d.diligence} onChange={(v) => change(it.id, 'diligence', v)} />
                      <Field label="ชั่วโมง OT" value={d.ot_hours} onChange={(v) => change(it.id, 'ot_hours', v)} />
                      <Field label="เงิน OT" value={d.ot_pay} onChange={(v) => change(it.id, 'ot_pay', v)} />
                      <Field label="ทำวันหยุด (วัน)" value={d.holiday_days} onChange={(v) => change(it.id, 'holiday_days', v)} />
                      <Field label="เงินวันหยุด" value={d.holiday_pay} onChange={(v) => change(it.id, 'holiday_pay', v)} />
                      <Field label="OT ในวันหยุด (ชม.)" value={d.holiday_ot_hours} onChange={(v) => change(it.id, 'holiday_ot_hours', v)} />
                      <Field label="เงิน OT วันหยุด" value={d.holiday_ot_pay} onChange={(v) => change(it.id, 'holiday_ot_pay', v)} />
                      <Field
                        label={`เงินวันออกบูธ${n(d.booth_days) ? ` (${n(d.booth_days)} วัน)` : ''}`}
                        value={d.booth_pay}
                        onChange={(v) => change(it.id, 'booth_pay', v)}
                        hint={emp?.booth_staff ? undefined : 'ไม่ได้ตั้งให้ทำงานวันออกบูธ'}
                      />
                      <Field label="เพิ่มอื่นๆ" value={d.other_income} onChange={(v) => change(it.id, 'other_income', v)} />
                      <Field label="หักขาด/หยุดเกิน" value={d.other_deduction} onChange={(v) => change(it.id, 'other_deduction', v)} />
                      <Field
                        label="ลาเดือนนี้ (วัน)"
                        value={d.leave_days}
                        onChange={(v) => change(it.id, 'leave_days', v)}
                        hint={
                          leaveLogged !== n(d.leave_days) ? (
                            <button
                              type="button"
                              onClick={() => change(it.id, 'leave_days', String(leaveLogged))}
                              className="text-[#C4865A] hover:underline"
                            >
                              บันทึกลาไว้ {leaveLogged} วัน — ใช้ยอดนี้
                            </button>
                          ) : leaveLogged > 0 ? 'ตรงกับที่บันทึกลา' : undefined
                        }
                      />
                      <Field label="ประกันสังคม" value={d.social_security} onChange={(v) => change(it.id, 'social_security', v)} />
                      <Field
                        label="เบิกล่วงหน้า"
                        value={d.advance}
                        onChange={(v) => change(it.id, 'advance', v)}
                        hint={
                          logged !== n(d.advance) ? (
                            <button
                              type="button"
                              onClick={() => change(it.id, 'advance', String(logged))}
                              className="text-[#C4865A] hover:underline"
                            >
                              บันทึกเบิกไว้ ฿{baht(logged)} — ใช้ยอดนี้
                            </button>
                          ) : logged > 0 ? 'ตรงกับที่บันทึกเบิก' : undefined
                        }
                      />
                      <div className="rounded-lg bg-[#FDF6EE] px-3 py-1.5">
                        <p className="text-[11px] text-gray-500">รวม ฿{baht(live[i].gross)}</p>
                        <p className="text-[11px] text-gray-500">สุทธิ</p>
                        <p className="text-lg font-bold text-[#7A4E2D] leading-tight">฿{baht(payout(live[i].net))}</p>
                      </div>
                    </div>
                    <input
                      type="text"
                      value={d.note}
                      onChange={(e) => change(it.id, 'note', e.target.value)}
                      placeholder="หมายเหตุ เช่น ลา 4, 5 / ชดเชย 9"
                      className="mt-2 w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#C4865A]/40"
                    />
                    {d.booth_detail && n(d.booth_pay) > 0 && (
                      <p className="mt-1 text-[11px] text-gray-500">{d.booth_detail}</p>
                    )}
                  </div>
                )
              })}

              {notInMonth.length > 0 && (
                <div className="flex items-center gap-2">
                  <select
                    value={addEmp}
                    onChange={(e) => setAddEmp(e.target.value)}
                    className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm"
                  >
                    <option value="">เพิ่มพนักงานในเดือนนี้…</option>
                    {notInMonth.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.nickname || e.full_name}{e.active ? '' : ' (ออกแล้ว)'}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={addRow}
                    disabled={!addEmp}
                    className="flex items-center gap-1 text-sm text-[#7A4E2D] disabled:opacity-40"
                  >
                    <UserPlus size={15} /> เพิ่ม
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 mt-4 pt-3 border-t border-gray-100">
            {paid ? (
              <button onClick={reopen} className="flex items-center gap-1.5 border border-gray-300 text-gray-600 text-sm px-3 py-1.5 rounded-lg">
                <Unlock size={14} /> ปลดล็อกแก้ไข
              </button>
            ) : (
              <>
                <button
                  onClick={save}
                  disabled={busy || dirty.size === 0}
                  className="flex items-center gap-1.5 bg-[#C4865A] hover:bg-[#7A4E2D] disabled:opacity-40 text-white text-sm font-medium px-4 py-1.5 rounded-lg"
                >
                  <Save size={14} /> {dirty.size ? `บันทึก (${dirty.size})` : 'บันทึกแล้ว'}
                </button>
                <button
                  onClick={markPaid}
                  disabled={busy || items.length === 0}
                  className="flex items-center gap-1.5 bg-green-600 hover:bg-green-700 disabled:opacity-40 text-white text-sm font-medium px-4 py-1.5 rounded-lg"
                >
                  <Check size={14} /> จ่ายแล้ว
                </button>
                <button onClick={removeMonth} className="ml-auto flex items-center gap-1.5 text-gray-400 hover:text-red-600 text-sm px-2 py-1.5">
                  <Trash2 size={14} /> ลบเดือนนี้
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Field({
  label, value, onChange, hint,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  hint?: React.ReactNode
}) {
  return (
    <label className="block">
      <span className="block text-[11px] text-gray-500 mb-0.5">{label}</span>
      <input
        type="number"
        inputMode="decimal"
        step="any"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={(e) => e.target.select()}
        className="w-full border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm text-right focus:outline-none focus:ring-2 focus:ring-[#C4865A]/40"
      />
      {hint && <span className="block text-[11px] text-gray-400 mt-0.5">{hint}</span>}
    </label>
  )
}
