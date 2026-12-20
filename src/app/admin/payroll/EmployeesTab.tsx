'use client'

import { Fragment, useState } from 'react'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'
import { Award, Check, ChevronDown, Edit, FileText, LogOut, Plus, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import {
  baht, daysOffLabel, holidayOtRate, holidayRate, otRate, DAY_SHORT_TH, HOLIDAY_OT_MULTIPLIER, OT_MULTIPLIER,
  type Employee,
} from '@/lib/payroll'
import { serviceLength, shortDate, type LeaveRecord, type LeaveType } from '@/lib/leave'
import { KIND_LABEL, type Separation } from '@/lib/separation'
import SeparationPanel from './SeparationPanel'
import EmployeeFiles from './EmployeeFiles'
import { thaiToday } from '@/lib/thaiDate'

// ช่องอัตราเว้นว่าง = คิดตาม พ.ร.บ.คุ้มครองแรงงานอัตโนมัติ (ดู src/lib/payroll.ts)
const empty = {
  full_name: '', nickname: '', national_id: '', base_salary: '', diligence_default: '0',
  ot_rate: '', holiday_rate: '', holiday_ot_rate: '', social_security: true, social_security_rate: '5',
  days_off: [0] as number[], booth_staff: false, login_email: '',
  start_date: '', active: true, note: '', position: '', address: '',
}
type Form = typeof empty

const optRate = (v: number | null) => (v === null ? '' : String(Number(v)))
const fmtRate = (v: number) => baht(Math.round(v * 100) / 100)

const inputClass =
  'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#C4865A]/40'

/** บัญชีล็อกอินในระบบ (profiles) */
export interface StaffProfile {
  id: string
  name: string | null
  email: string | null
  role: string
  active: boolean
}

export default function EmployeesTab({
  employees, profiles, separations, leaveTypes, leaveRecords,
}: {
  employees: Employee[]
  profiles: StaffProfile[]
  separations: Separation[]
  leaveTypes: LeaveType[]
  leaveRecords: LeaveRecord[]
}) {
  // เปิดแผงลาออก/เลิกจ้างของใคร
  const [separating, setSeparating] = useState<string | null>(null)
  // เมนู "เอกสาร" ของแถว — วางแบบ fixed ไม่งั้นโดนกล่องตาราง (overflow-x-auto) ตัดขอบ
  const [menu, setMenu] = useState<{ id: string; top?: number; bottom?: number; right: number } | null>(null)
  function openMenu(id: string, el: HTMLElement) {
    if (menu?.id === id) { setMenu(null); return }
    const r = el.getBoundingClientRect()
    const right = window.innerWidth - r.right
    // ใกล้ขอบล่างจอ → เปิดขึ้นข้างบน
    setMenu(r.bottom + 150 > window.innerHeight ? { id, bottom: window.innerHeight - r.top + 4, right } : { id, top: r.bottom + 4, right })
  }
  const router = useRouter()
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [form, setForm] = useState<Form>(empty)
  const [saving, setSaving] = useState(false)
  const today = thaiToday()

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((p) => ({ ...p, [k]: v }))

  function startEdit(e: Employee) {
    setEditing(e.id)
    setForm({
      full_name: e.full_name,
      nickname: e.nickname ?? '',
      national_id: e.national_id ?? '',
      base_salary: String(Number(e.base_salary)),
      diligence_default: String(Number(e.diligence_default)),
      ot_rate: optRate(e.ot_rate),
      holiday_rate: optRate(e.holiday_rate),
      holiday_ot_rate: optRate(e.holiday_ot_rate),
      days_off: e.days_off ?? [],
      booth_staff: e.booth_staff,
      login_email: e.login_email ?? profiles.find((p) => p.id === e.profile_id)?.email ?? '',
      social_security: e.social_security,
      social_security_rate: String(Number(e.social_security_rate)),
      start_date: e.start_date ?? '',
      active: e.active,
      note: e.note ?? '',
      position: e.position ?? '',
      address: e.address ?? '',
    })
  }

  async function save() {
    if (!form.full_name.trim()) { toast.error('ใส่ชื่อ-นามสกุล'); return }
    const salary = parseFloat(form.base_salary)
    if (!Number.isFinite(salary) || salary < 0) { toast.error('ใส่เงินเดือน'); return }
    if (form.days_off.length === 0) { toast.error('เลือกวันหยุดประจำสัปดาห์อย่างน้อย 1 วัน'); return }
    const num = (s: string, d = 0) => (Number.isFinite(parseFloat(s)) ? parseFloat(s) : d)
    // อีเมล → บัญชี: มีบัญชีอีเมลนี้แล้วผูกเลย ยังไม่มีก็เก็บอีเมลไว้ ผูกตอนเขาเปิดหน้า "ของฉัน" ครั้งแรก
    const loginEmail = form.login_email.trim().toLowerCase()
    if (loginEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginEmail)) { toast.error('อีเมลไม่ถูกต้อง'); return }
    const account = loginEmail ? profiles.find((p) => p.email?.toLowerCase() === loginEmail) : undefined
    if (account?.role === 'admin') { toast.error('อีเมลนี้เป็นบัญชีเจ้าของร้าน ผูกกับพนักงานไม่ได้'); return }
    const payload = {
      full_name: form.full_name.trim(),
      nickname: form.nickname.trim() || null,
      national_id: form.national_id.replace(/\D/g, '') || null,
      base_salary: salary,
      diligence_default: num(form.diligence_default),
      ot_rate: form.ot_rate.trim() === '' ? null : num(form.ot_rate),
      holiday_rate: form.holiday_rate.trim() === '' ? null : num(form.holiday_rate),
      holiday_ot_rate: form.holiday_ot_rate.trim() === '' ? null : num(form.holiday_ot_rate),
      days_off: [...form.days_off].sort(),
      booth_staff: form.booth_staff,
      login_email: loginEmail || null,
      profile_id: account?.id ?? null,
      social_security: form.social_security,
      social_security_rate: num(form.social_security_rate, 5),
      start_date: form.start_date || null,
      active: form.active,
      note: form.note.trim() || null,
      position: form.position.trim() || null,
      address: form.address.trim() || null,
      updated_at: new Date().toISOString(),
    }
    setSaving(true)
    const supabase = createClient()
    const { error } = editing === 'new'
      ? await supabase.from('employees').insert({ ...payload, sort_order: employees.length })
      : await supabase.from('employees').update(payload).eq('id', editing!)
    setSaving(false)
    if (error) {
      toast.error(error.code === '23505' ? 'อีเมล/บัญชีนี้ผูกกับพนักงานคนอื่นอยู่แล้ว' : 'บันทึกไม่สำเร็จ: ' + error.message)
      return
    }
    toast.success(editing === 'new' ? 'เพิ่มพนักงานแล้ว' : 'แก้ไขแล้ว — มีผลกับเดือนที่สร้างใหม่ เดือนเก่าไม่เปลี่ยน')
    setEditing(null)
    router.refresh()
  }

  const auto = {
    base_salary: parseFloat(form.base_salary) || 0,
    ot_rate: null, holiday_rate: null, holiday_ot_rate: null,
  }
  const toggleDay = (d: number) =>
    set('days_off', form.days_off.includes(d) ? form.days_off.filter((x) => x !== d) : [...form.days_off, d])

  const formCard = (
    <div className="bg-white rounded-xl border border-[#C4865A]/40 shadow-sm p-4 mb-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <L label="ชื่อ-นามสกุล *" className="sm:col-span-2">
          <input className={inputClass} value={form.full_name} onChange={(e) => set('full_name', e.target.value)} placeholder="นางสาว..." />
        </L>
        <L label="ชื่อเล่น">
          <input className={inputClass} value={form.nickname} onChange={(e) => set('nickname', e.target.value)} />
        </L>
        <L label="เลขประจำตัวประชาชน">
          <input className={inputClass} inputMode="numeric" value={form.national_id} onChange={(e) => set('national_id', e.target.value)} />
        </L>
        <L label="เงินเดือน *">
          <input className={inputClass} type="number" inputMode="decimal" value={form.base_salary} onChange={(e) => set('base_salary', e.target.value)} />
        </L>
        <L label="เบี้ยขยัน (ตั้งต้นทุกเดือน)">
          <input className={inputClass} type="number" inputMode="decimal" value={form.diligence_default} onChange={(e) => set('diligence_default', e.target.value)} />
        </L>
        <L label="วันหยุดประจำสัปดาห์ *" hint={form.days_off.length ? daysOffLabel(form.days_off) : 'ปกติหยุดสัปดาห์ละ 1 วัน'} className="sm:col-span-2">
          <div className="flex flex-wrap gap-1">
            {DAY_SHORT_TH.map((label, d) => (
              <button
                key={d}
                type="button"
                onClick={() => toggleDay(d)}
                className={`w-10 py-1.5 text-sm rounded-lg border ${
                  form.days_off.includes(d) ? 'bg-[#7A4E2D] border-[#7A4E2D] text-white' : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </L>
        <L label="วันออกบูธ">
          <label className="flex items-center gap-1.5 text-sm py-2">
            <input type="checkbox" checked={form.booth_staff} onChange={(e) => set('booth_staff', e.target.checked)} />
            ทำงานวันออกบูธ 8+3 ชม. (ไปบูธหรืออยู่ร้าน)
          </label>
        </L>
        <div className="sm:col-span-2 lg:col-span-4 rounded-lg bg-[#FDF6EE] px-3 py-2 text-[11px] text-gray-600">
          อัตราตาม พ.ร.บ.คุ้มครองแรงงาน: ค่าจ้างต่อชั่วโมง = เงินเดือน ÷ 30 ÷ 8
          {auto.base_salary > 0 && <> = ฿{fmtRate(auto.base_salary / 240)}</>} · เว้นช่องอัตราว่างไว้ = คิดตามนี้ให้เอง ใส่ตัวเลข = ใช้ตัวเลขนั้นแทน
        </div>
        <L label={`OT วันทำงาน บาท/ชม. (${OT_MULTIPLIER} เท่า)`}>
          <input className={inputClass} type="number" inputMode="decimal" value={form.ot_rate} onChange={(e) => set('ot_rate', e.target.value)}
            placeholder={auto.base_salary ? 'อัตโนมัติ ' + fmtRate(otRate(auto)) : 'อัตโนมัติ'} />
        </L>
        <L label="ทำงานวันหยุด บาท/วัน (+1 เท่า)">
          <input className={inputClass} type="number" inputMode="decimal" value={form.holiday_rate} onChange={(e) => set('holiday_rate', e.target.value)}
            placeholder={auto.base_salary ? 'อัตโนมัติ ' + fmtRate(holidayRate(auto)) : 'อัตโนมัติ'} />
        </L>
        <L label={`OT ในวันหยุด บาท/ชม. (${HOLIDAY_OT_MULTIPLIER} เท่า)`}>
          <input className={inputClass} type="number" inputMode="decimal" value={form.holiday_ot_rate} onChange={(e) => set('holiday_ot_rate', e.target.value)}
            placeholder={auto.base_salary ? 'อัตโนมัติ ' + fmtRate(holidayOtRate(auto)) : 'อัตโนมัติ'} />
        </L>
        <L label="ประกันสังคม">
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" checked={form.social_security} onChange={(e) => set('social_security', e.target.checked)} />
              หัก
            </label>
            {form.social_security && (
              <>
                <input
                  className={inputClass + ' w-20'}
                  type="number"
                  inputMode="decimal"
                  value={form.social_security_rate}
                  onChange={(e) => set('social_security_rate', e.target.value)}
                />
                <span className="text-sm text-gray-500">%</span>
              </>
            )}
          </div>
        </L>
        <L label="วันเริ่มงาน" hint="รอบวันลารีเซตทุกวันครบรอบนี้">
          <input className={inputClass} type="date" value={form.start_date} onChange={(e) => set('start_date', e.target.value)} />
        </L>
        <L
          label="อีเมลที่ใช้ล็อกอิน"
          hint={(() => {
            const email = form.login_email.trim().toLowerCase()
            if (!email) return 'ใส่แล้วระบบผูกบัญชีให้เอง — ใช้ขอลา/ดูสลิปที่เมนู "ลา / เงินเดือนของฉัน"'
            const p = profiles.find((x) => x.email?.toLowerCase() === email)
            if (!p) return 'ยังไม่มีบัญชีอีเมลนี้ — ผูกเองตอนเขาล็อกอินแล้วเปิดเมนู "ลา / เงินเดือนของฉัน" ครั้งแรก'
            if (p.role === 'admin') return '⚠️ อีเมลนี้เป็นบัญชีเจ้าของร้าน'
            return `✓ ผูกกับบัญชี ${p.name ?? email}${p.active ? '' : ' (บัญชียังรออนุมัติ)'}`
          })()}
        >
          <input
            className={inputClass}
            type="email"
            autoCapitalize="none"
            value={form.login_email}
            onChange={(e) => set('login_email', e.target.value)}
            placeholder="name@gmail.com"
          />
        </L>
        <L label="สถานะ">
          <label className="flex items-center gap-1.5 text-sm py-2">
            <input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} />
            ยังทำงานอยู่
          </label>
        </L>
        <L label="ตำแหน่ง" hint="ขึ้นในใบสัญญาจ้าง">
          <input className={inputClass} value={form.position} onChange={(e) => set('position', e.target.value)} placeholder="พนักงานประจำร้าน" />
        </L>
        <L label="ที่อยู่ตามบัตรประชาชน" hint="ขึ้นในใบสัญญาจ้าง" className="sm:col-span-2 lg:col-span-3">
          <input className={inputClass} value={form.address} onChange={(e) => set('address', e.target.value)} />
        </L>
        <L label="หมายเหตุ" className="sm:col-span-2 lg:col-span-4">
          <input className={inputClass} value={form.note} onChange={(e) => set('note', e.target.value)} />
        </L>
        <L label="ไฟล์แนบ (สำเนาบัตรประชาชน / สัญญา ฯลฯ)" className="sm:col-span-2 lg:col-span-4">
          {editing && editing !== 'new' ? (
            <EmployeeFiles employeeId={editing} />
          ) : (
            <p className="text-xs text-gray-400 py-2">กดบันทึกพนักงานก่อน แล้วกดแก้ไขอีกครั้งเพื่อแนบไฟล์</p>
          )}
        </L>
      </div>
      <div className="flex gap-2 mt-3">
        <button onClick={save} disabled={saving} className="flex items-center gap-1.5 bg-[#C4865A] hover:bg-[#7A4E2D] disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg">
          <Check size={14} /> {saving ? 'บันทึก...' : 'บันทึก'}
        </button>
        <button onClick={() => setEditing(null)} className="flex items-center gap-1.5 border border-gray-300 text-gray-600 text-sm px-4 py-2 rounded-lg">
          <X size={14} /> ยกเลิก
        </button>
      </div>
    </div>
  )

  return (
    <div>
      {editing === null && (
        <button
          onClick={() => { setEditing('new'); setForm(empty) }}
          className="flex items-center gap-2 bg-[#C4865A] hover:bg-[#7A4E2D] text-white text-sm font-medium px-4 py-2 rounded-lg mb-4"
        >
          <Plus size={16} /> เพิ่มพนักงาน
        </button>
      )}
      {editing === 'new' && formCard}

      {menu && (() => {
        const e = employees.find((x) => x.id === menu.id)
        if (!e) return null
        const sep = separations.find((x) => x.employee_id === e.id)
        const item = 'flex w-full items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-[#FDF6EE] text-left'
        return (
          <>
            {/* คลิก/เลื่อนนอกเมนู = ปิด */}
            <div className="fixed inset-0 z-40" onClick={() => setMenu(null)} onWheel={() => setMenu(null)} />
            <div
              role="menu"
              className="fixed z-50 w-56 rounded-lg border border-gray-100 bg-white py-1 shadow-lg"
              style={{ top: menu.top, bottom: menu.bottom, right: menu.right }}
            >
              <a href={`/print/contract/${e.id}`} target="_blank" rel="noopener" className={item} onClick={() => setMenu(null)}>
                <FileText size={15} className="text-gray-400" /> สัญญาจ้าง
              </a>
              <a href={`/print/hr/${e.id}?doc=certificate`} target="_blank" rel="noopener" className={item} onClick={() => setMenu(null)}>
                <Award size={15} className="text-gray-400" /> หนังสือรับรองการทำงาน
              </a>
              <button
                className={item}
                onClick={() => { setSeparating(separating === e.id ? null : e.id); setMenu(null) }}
              >
                <LogOut size={15} className="text-gray-400" /> {sep ? `ดู/แก้การ${KIND_LABEL[sep.kind]}` : 'ลาออก / เลิกจ้าง'}
              </button>
            </div>
          </>
        )
      })()}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-x-auto">
        <table className="w-full text-sm whitespace-nowrap">
          <thead className="bg-gray-50 border-b border-gray-100 text-xs text-gray-500">
            <tr>
              <th className="text-left font-medium px-4 py-3">พนักงาน</th>
              <th className="text-left font-medium px-4 py-3">เริ่มงาน</th>
              <th className="text-left font-medium px-4 py-3">เลขประจำตัว</th>
              <th className="text-right font-medium px-4 py-3">เงินเดือน</th>
              <th className="text-left font-medium px-4 py-3">วันหยุด</th>
              <th className="text-right font-medium px-4 py-3">OT/ชม.</th>
              <th className="text-right font-medium px-4 py-3">ทำวันหยุด</th>
              <th className="text-left font-medium px-4 py-3">ประกันสังคม</th>
              <th className="text-left font-medium px-4 py-3">สถานะ</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {employees.map((e) =>
              editing === e.id ? (
                <tr key={e.id}><td colSpan={10} className="p-3">{formCard}</td></tr>
              ) : (
                <Fragment key={e.id}>
                <tr className={e.active || (e.end_date && e.end_date >= today) ? '' : 'opacity-50'}>
                  <td className="px-4 py-3">
                    <p className="font-medium text-gray-900">{e.nickname || e.full_name}</p>
                    {e.nickname && <p className="text-[11px] text-gray-400">{e.full_name}</p>}
                    <p className="text-[11px] text-gray-400">
                      {e.profile_id
                        ? `บัญชี: ${profiles.find((p) => p.id === e.profile_id)?.name ?? '—'}`
                        : e.login_email ? 'รอเขาล็อกอินครั้งแรก' : e.active ? 'ยังไม่ใส่อีเมลล็อกอิน' : ''}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    {e.start_date ? (
                      <>
                        <p className="text-gray-700">{shortDate(e.start_date)}</p>
                        <p className="text-[11px] text-gray-400">อายุงาน {serviceLength(e.start_date, today)}</p>
                      </>
                    ) : (
                      <button onClick={() => startEdit(e)} className="text-xs text-[#C4865A] hover:underline">ใส่วันเริ่มงาน</button>
                    )}
                  </td>
                  <td className="px-4 py-3 text-gray-500 font-mono text-xs">{e.national_id ?? '-'}</td>
                  <td className="px-4 py-3 text-right font-medium">{baht(e.base_salary)}</td>
                  <td className="px-4 py-3">
                    <p className={e.days_off?.length ? 'text-gray-700' : 'text-red-600'}>{daysOffLabel(e.days_off ?? [])}</p>
                    {e.booth_staff && <p className="text-[11px] text-[#C4865A]">ทำงานวันออกบูธ</p>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {fmtRate(otRate(e))}
                    <p className="text-[11px] text-gray-400">วันหยุด {fmtRate(holidayOtRate(e))}</p>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {fmtRate(holidayRate(e))}/วัน
                    {e.ot_rate === null && e.holiday_rate === null && e.holiday_ot_rate === null && (
                      <p className="text-[11px] text-gray-400">ตามกฎหมาย</p>
                    )}
                  </td>
                  <td className="px-4 py-3">{e.social_security ? `${e.social_security_rate}%` : '-'}</td>
                  <td className="px-4 py-3">
                    <span className={`text-xs px-2 py-0.5 rounded-full ${e.active ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                      {e.active ? 'ทำงานอยู่' : 'ออกแล้ว'}
                    </span>
                    {e.end_date && (
                      <p className="text-[11px] text-gray-500 mt-1">
                        {(() => {
                          const sep = separations.find((x) => x.employee_id === e.id)
                          return `${sep ? KIND_LABEL[sep.kind] + ' · ' : ''}${e.end_date >= today ? 'ทำงานถึง' : 'วันสุดท้าย'} ${shortDate(e.end_date)}`
                        })()}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      onClick={(ev) => openMenu(e.id, ev.currentTarget)}
                      className="inline-flex items-center gap-0.5 px-2 py-1.5 rounded-lg text-xs text-gray-500 hover:bg-gray-50 hover:text-[#7A4E2D]"
                      aria-haspopup="menu"
                    >
                      <FileText size={14} /> เอกสาร <ChevronDown size={13} />
                    </button>
                    <button onClick={() => startEdit(e)} className="p-1.5 text-gray-400 hover:text-[#7A4E2D]" aria-label="แก้ไข">
                      <Edit size={15} />
                    </button>
                  </td>
                </tr>
                {separating === e.id && (
                  <tr>
                    <td colSpan={10} className="p-3">
                      <SeparationPanel
                        employee={e}
                        separation={separations.find((x) => x.employee_id === e.id) ?? null}
                        leaveTypes={leaveTypes}
                        approvedLeave={leaveRecords}
                        onClose={() => setSeparating(null)}
                      />
                    </td>
                  </tr>
                )}
                </Fragment>
              )
            )}
            {employees.length === 0 && (
              <tr><td colSpan={10} className="px-4 py-10 text-center text-gray-400">ยังไม่มีพนักงาน</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-400 mt-2">
        แก้เงินเดือน/อัตรา OT มีผลกับเดือนที่สร้างใหม่เท่านั้น — เดือนเก่าเก็บตัวเลขที่จ่ายจริงไว้ ·
        พนักงานที่ออกแล้วให้เอาติ๊ก &quot;ยังทำงานอยู่&quot; ออก (ประวัติเงินเดือนยังอยู่)
      </p>
    </div>
  )
}

function L({ label, hint, className = '', children }: { label: string; hint?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={className}>
      <label className="block text-xs font-medium text-gray-600 mb-1">{label}</label>
      {children}
      {hint && <p className="text-[11px] text-gray-400 mt-0.5">{hint}</p>}
    </div>
  )
}
