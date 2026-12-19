'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'
import { Check, Plus, Trash2, X, Edit, Inbox } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { confirmDialog } from '@/lib/confirm'
import { thaiToday } from '@/lib/thaiDate'
import { periodLabel, type Employee, type PayrollItem, type PayrollMonth } from '@/lib/payroll'
import { lastDay, leaveYear, quotaFor, shortDate, usedByType, type LeaveRecord, type LeaveRequest, type LeaveType } from '@/lib/leave'
import { syncDraftItem } from './sync'

const inputClass =
  'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#C4865A]/40'

const daysBetween = (a: string, b: string) =>
  Math.round((new Date(b + 'T00:00:00Z').getTime() - new Date(a + 'T00:00:00Z').getTime()) / 86400_000)

export default function LeaveTab({
  employees, types, records, requests, months, items,
}: {
  employees: Employee[]
  types: LeaveType[]
  records: LeaveRecord[]
  requests: LeaveRequest[]
  months: PayrollMonth[]
  items: PayrollItem[]
}) {
  const router = useRouter()
  const today = thaiToday()
  const active = employees.filter((e) => e.active)
  const activeTypes = types.filter((t) => t.active)

  const [empId, setEmpId] = useState(active[0]?.id ?? '')
  const [typeId, setTypeId] = useState(activeTypes[0]?.id ?? '')
  const [date, setDate] = useState(today)
  const [days, setDays] = useState('1')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  const empName = (id: string) => {
    const e = employees.find((x) => x.id === id)
    return e?.nickname || e?.full_name || '—'
  }
  const typeName = (id: string) => types.find((t) => t.id === id)?.name ?? '—'

  const syncPayroll = (employeeId: string, d: string, list: LeaveRecord[]) =>
    syncDraftItem({
      months, items, employeeId, date: d, records: list,
      dateOf: (r) => r.leave_date, valueOf: (r) => Number(r.days),
      field: 'leave_days', what: 'วันลา',
    })

  async function add() {
    const n = parseFloat(days)
    if (!empId || !typeId) { toast.error('เลือกพนักงานและประเภทการลา'); return }
    if (!Number.isFinite(n) || n <= 0) { toast.error('ใส่จำนวนวัน'); return }
    const emp = employees.find((e) => e.id === empId)
    const type = types.find((t) => t.id === typeId)
    // เตือนถ้าลาเกินสิทธิ์ของรอบนั้น (ไม่บล็อก — ลาเกินแล้วหักเงินเป็นเรื่องที่เจ้าของตัดสินเอง)
    if (emp && type) {
      const range = leaveYear(emp.start_date, date)
      const used = usedByType(records, emp.id, range).get(type.id) ?? 0
      const quota = quotaFor(type, emp.start_date, range)
      if (used + n > quota) {
        const { confirmed } = await confirmDialog({
          message: `${empName(empId)} ${type.name}เกินสิทธิ์ — รอบนี้ใช้ไป ${used} จาก ${quota} วัน ถ้าบันทึกจะเป็น ${used + n} วัน`,
          confirmLabel: 'บันทึกต่อ',
          tone: 'primary',
        })
        if (!confirmed) return
      }
    }
    setSaving(true)
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    const { data, error } = await supabase
      .from('leave_records')
      .insert({ employee_id: empId, leave_type_id: typeId, leave_date: date, days: n, note: note.trim() || null, created_by: user?.id ?? null })
      .select()
      .single()
    if (error || !data) {
      setSaving(false)
      toast.error('บันทึกไม่สำเร็จ: ' + error?.message)
      return
    }
    await syncPayroll(empId, date, [data as LeaveRecord, ...records])
    setSaving(false)
    toast.success(`บันทึก ${empName(empId)} ${typeName(typeId)} ${n} วันแล้ว`)
    setDays('1')
    setNote('')
    router.refresh()
  }

  async function remove(r: LeaveRecord) {
    const { confirmed } = await confirmDialog({
      message: `ลบ ${empName(r.employee_id)} ${typeName(r.leave_type_id)} ${shortDate(r.leave_date)}?`,
      confirmLabel: 'ลบ',
      tone: 'danger',
    })
    if (!confirmed) return
    const { error } = await createClient().from('leave_records').delete().eq('id', r.id)
    if (error) { toast.error('ลบไม่สำเร็จ: ' + error.message); return }
    await syncPayroll(r.employee_id, r.leave_date, records.filter((x) => x.id !== r.id))
    router.refresh()
  }

  async function approve(r: LeaveRequest) {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await supabase
      .from('leave_records')
      .update({ status: 'approved', reviewed_by: user?.id ?? null, reviewed_at: new Date().toISOString() })
      .eq('id', r.id)
      .eq('status', 'pending')
    if (error) { toast.error('อนุมัติไม่สำเร็จ: ' + error.message); return }
    // นับเข้าช่องวันลาของเงินเดือนเดือนนั้น (ถ้าทำไว้แล้วและยังไม่จ่าย)
    await syncPayroll(r.employee_id, r.leave_date, [r, ...records])
    toast.success(`อนุมัติ ${empName(r.employee_id)} ${typeName(r.leave_type_id)} แล้ว`)
    router.refresh()
  }

  async function reject(r: LeaveRequest) {
    const { confirmed, value } = await confirmDialog({
      title: 'ไม่อนุมัติคำขอลา',
      message: `${empName(r.employee_id)} ${typeName(r.leave_type_id)} ${shortDate(r.leave_date)} ${Number(r.days)} วัน`,
      confirmLabel: 'ไม่อนุมัติ',
      tone: 'danger',
      reasonLabel: 'เหตุผล (พนักงานเห็น)',
      reasonPlaceholder: 'เช่น วันนั้นคนไม่พอ ขอเลื่อนเป็นวันอื่น',
    })
    if (!confirmed) return
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await supabase
      .from('leave_records')
      .update({
        status: 'rejected',
        review_note: value.trim() || null,
        reviewed_by: user?.id ?? null,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', r.id)
      .eq('status', 'pending')
    if (error) { toast.error('ไม่สำเร็จ: ' + error.message); return }
    toast.success('ไม่อนุมัติแล้ว')
    router.refresh()
  }

  // บันทึกล่าสุด จัดกลุ่มตามเดือน
  const groups = new Map<string, LeaveRecord[]>()
  for (const r of records) {
    const p = r.leave_date.slice(0, 7) + '-01'
    groups.set(p, [...(groups.get(p) ?? []), r])
  }

  return (
    <div className="space-y-5">
      {/* คำขอลาจากพนักงาน รออนุมัติ */}
      {requests.length > 0 && (
        <div className="bg-white rounded-xl border-2 border-amber-200 shadow-sm">
          <p className="flex items-center gap-1.5 px-4 py-3 border-b border-amber-100 text-sm font-semibold text-amber-800">
            <Inbox size={15} /> คำขอลารออนุมัติ ({requests.length})
          </p>
          <div className="divide-y divide-gray-50">
            {[...requests].sort((a, b) => a.leave_date.localeCompare(b.leave_date)).map((r) => {
              const emp = employees.find((e) => e.id === r.employee_id)
              const type = types.find((t) => t.id === r.leave_type_id)
              const range = leaveYear(emp?.start_date ?? null, r.leave_date)
              const used = usedByType(records, r.employee_id, range).get(r.leave_type_id) ?? 0
              const quota = type ? quotaFor(type, emp?.start_date ?? null, range) : 0
              const over = used + Number(r.days) > quota
              return (
                <div key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900">
                      {empName(r.employee_id)} · {typeName(r.leave_type_id)} {Number(r.days)} วัน
                      <span className="font-normal text-gray-500"> · {shortDate(r.leave_date)}</span>
                    </p>
                    <p className="text-xs text-gray-500">
                      {r.note && <>เหตุผล: {r.note} · </>}
                      <span className={over ? 'text-red-600 font-medium' : ''}>
                        ใช้ไปแล้ว {used}/{quota} วัน{over ? ` — อนุมัติแล้วจะเกิน ${used + Number(r.days) - quota} วัน` : ''}
                      </span>
                    </p>
                  </div>
                  <div className="ml-auto flex gap-2">
                    <button
                      onClick={() => reject(r)}
                      className="border border-gray-300 text-gray-600 hover:text-red-600 hover:border-red-300 text-sm px-3 py-1.5 rounded-lg"
                    >
                      ไม่อนุมัติ
                    </button>
                    <button
                      onClick={() => approve(r)}
                      className="flex items-center gap-1 bg-green-600 hover:bg-green-700 text-white text-sm font-medium px-3 py-1.5 rounded-lg"
                    >
                      <Check size={14} /> อนุมัติ
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* สิทธิ์คงเหลือของรอบปัจจุบัน */}
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-x-auto">
        <table className="w-full text-sm whitespace-nowrap">
          <thead className="bg-gray-50 border-b border-gray-100 text-xs text-gray-500">
            <tr>
              <th className="text-left font-medium px-4 py-3">พนักงาน</th>
              <th className="text-left font-medium px-4 py-3">รอบวันลาปัจจุบัน</th>
              {activeTypes.map((t) => (
                <th key={t.id} className="text-center font-medium px-3 py-3">{t.name}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {active.map((e) => {
              const range = leaveYear(e.start_date, today)
              const used = usedByType(records, e.id, range)
              return (
                <tr key={e.id}>
                  <td className="px-4 py-3 font-medium text-gray-900">{e.nickname || e.full_name}</td>
                  <td className="px-4 py-3">
                    <p className="text-gray-700">{shortDate(range.start)} – {shortDate(lastDay(range.end))}</p>
                    <p className="text-[11px] text-gray-400">
                      {e.start_date ? `รีเซตอีก ${daysBetween(today, range.end)} วัน` : 'ยังไม่ใส่วันเริ่มงาน — นับตามปีปฏิทิน'}
                    </p>
                  </td>
                  {activeTypes.map((t) => {
                    const u = used.get(t.id) ?? 0
                    const quota = quotaFor(t, e.start_date, range)
                    return (
                      <td key={t.id} className="px-3 py-3 text-center">
                        <span className={u > quota ? 'text-red-600 font-semibold' : u > 0 ? 'text-gray-900 font-medium' : 'text-gray-400'}>
                          {u}/{quota}
                        </span>
                        <p className="text-[11px] text-gray-400">{u > quota ? `เกิน ${u - quota}` : `เหลือ ${quota - u}`}</p>
                      </td>
                    )
                  })}
                </tr>
              )
            })}
            {active.length === 0 && (
              <tr><td colSpan={2 + activeTypes.length} className="px-4 py-8 text-center text-gray-400">ยังไม่มีพนักงาน</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* บันทึกการลา */}
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
        <p className="text-sm font-semibold text-gray-900 mb-3">บันทึกการลา</p>
        {activeTypes.length === 0 ? (
          <p className="text-sm text-gray-500">ยังไม่มีประเภทวันลา — เพิ่มด้านล่างก่อน</p>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">พนักงาน</label>
              <select className={inputClass} value={empId} onChange={(e) => setEmpId(e.target.value)}>
                {active.map((e) => <option key={e.id} value={e.id}>{e.nickname || e.full_name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">ประเภท</label>
              <select className={inputClass} value={typeId} onChange={(e) => setTypeId(e.target.value)}>
                {activeTypes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">วันที่ลา (วันแรก)</label>
              <input type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">จำนวนวัน</label>
              <input type="number" inputMode="decimal" step="0.5" min="0.5" className={inputClass} value={days} onChange={(e) => setDays(e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">หมายเหตุ</label>
              <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <button
              onClick={add}
              disabled={saving}
              className="col-span-2 lg:col-span-1 flex items-center justify-center gap-1.5 bg-[#C4865A] hover:bg-[#7A4E2D] disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg"
            >
              <Plus size={15} /> {saving ? 'บันทึก...' : 'บันทึกลา'}
            </button>
          </div>
        )}
        <p className="text-[11px] text-gray-400 mt-2">
          เจ้าของบันทึกตรงนี้ = อนุมัติเลย · พนักงานขอลาเองได้ที่เมนู &quot;ขอลา&quot; ·
          ลาครึ่งวันใส่ 0.5 · ตอนทำเงินเดือน ระบบรวมวันลาของเดือนนั้นใส่ช่อง &quot;ลาเดือนนี้&quot; และเขียนวันที่ลาในหมายเหตุให้
        </p>
      </div>

      <LeaveTypesEditor types={types} />

      {/* ประวัติการลา */}
      <div className="space-y-3">
        {[...groups.entries()].map(([period, list]) => (
          <div key={period} className="bg-white rounded-xl border border-gray-100 shadow-sm">
            <div className="px-4 py-3 border-b border-gray-100 font-semibold text-gray-900">{periodLabel(period)}</div>
            <table className="w-full text-sm">
              <tbody className="divide-y divide-gray-50">
                {list.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2 text-gray-500 w-28">{shortDate(r.leave_date)}</td>
                    <td className="px-4 py-2 font-medium text-gray-900">{empName(r.employee_id)}</td>
                    <td className="px-4 py-2 text-gray-700">{typeName(r.leave_type_id)} {Number(r.days)} วัน</td>
                    <td className="px-4 py-2 text-gray-500">{r.note}</td>
                    <td className="px-2 py-2 w-10">
                      <button onClick={() => remove(r)} className="p-1 text-gray-300 hover:text-red-600" aria-label="ลบ">
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </div>
  )
}

/** เจ้าของกำหนดเองว่ามีวันลาอะไรบ้าง ปีละกี่วัน */
function LeaveTypesEditor({ types }: { types: LeaveType[] }) {
  const router = useRouter()
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [name, setName] = useState('')
  const [days, setDays] = useState('')
  const [firstYear, setFirstYear] = useState('')

  function start(t?: LeaveType) {
    setEditing(t?.id ?? 'new')
    setName(t?.name ?? '')
    setDays(t ? String(Number(t.days_per_year)) : '')
    setFirstYear(t?.first_year_days != null ? String(Number(t.first_year_days)) : '')
  }

  async function save() {
    const n = parseFloat(days)
    if (!name.trim()) { toast.error('ใส่ชื่อประเภทการลา'); return }
    if (!Number.isFinite(n) || n < 0) { toast.error('ใส่จำนวนวันต่อปี'); return }
    // ช่องปีแรกเว้นว่าง = ปีแรกได้เท่ากับปีต่อๆ ไป
    const fy = firstYear.trim() === '' ? null : parseFloat(firstYear)
    if (fy !== null && (!Number.isFinite(fy) || fy < 0)) { toast.error('สิทธิ์ปีแรกไม่ถูกต้อง'); return }
    const supabase = createClient()
    const payload = { name: name.trim(), days_per_year: n, first_year_days: fy, updated_at: new Date().toISOString() }
    const { error } = editing === 'new'
      ? await supabase.from('leave_types').insert({ ...payload, sort_order: types.length })
      : await supabase.from('leave_types').update(payload).eq('id', editing!)
    if (error) { toast.error('บันทึกไม่สำเร็จ: ' + error.message); return }
    setEditing(null)
    router.refresh()
  }

  async function remove(t: LeaveType) {
    const { confirmed } = await confirmDialog({ message: `ลบประเภท "${t.name}"?`, confirmLabel: 'ลบ', tone: 'danger' })
    if (!confirmed) return
    const supabase = createClient()
    const { error } = await supabase.from('leave_types').delete().eq('id', t.id)
    if (error?.code === '23503') {
      // มีบันทึกการลาประเภทนี้อยู่ → ซ่อนแทน ประวัติจะได้ไม่หาย
      await supabase.from('leave_types').update({ active: false, updated_at: new Date().toISOString() }).eq('id', t.id)
      toast('มีบันทึกการลาประเภทนี้อยู่ — ซ่อนไว้แทน ประวัติยังอยู่', { icon: 'ℹ️' })
    } else if (error) {
      toast.error('ลบไม่สำเร็จ: ' + error.message)
      return
    }
    router.refresh()
  }

  async function restore(t: LeaveType) {
    await createClient().from('leave_types').update({ active: true, updated_at: new Date().toISOString() }).eq('id', t.id)
    router.refresh()
  }

  const row = (
    <div className="flex flex-wrap items-center gap-2">
      <input className={inputClass + ' w-40'} value={name} onChange={(e) => setName(e.target.value)} placeholder="เช่น ลาคลอด" autoFocus />
      <input className={inputClass + ' w-24'} type="number" inputMode="decimal" value={days} onChange={(e) => setDays(e.target.value)} placeholder="วัน" />
      <span className="text-sm text-gray-500">วัน/ปี · ปีแรก</span>
      <input className={inputClass + ' w-24'} type="number" inputMode="decimal" value={firstYear} onChange={(e) => setFirstYear(e.target.value)} placeholder="เท่ากัน" />
      <span className="text-sm text-gray-500">วัน</span>
      <button onClick={save} className="p-1.5 text-green-600" aria-label="บันทึก"><Check size={16} /></button>
      <button onClick={() => setEditing(null)} className="p-1.5 text-gray-400" aria-label="ยกเลิก"><X size={16} /></button>
    </div>
  )

  return (
    <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
      <p className="text-sm font-semibold text-gray-900">ประเภทวันลา</p>
      <p className="text-[11px] text-gray-400 mb-3">สิทธิ์ต่อปี นับรอบจากวันเริ่มงานของแต่ละคน ครบรอบแล้วรีเซต ไม่ทบไปปีถัดไป · “ปีแรก” = ปีแรกของการทำงาน (ว่าง = ได้เท่ากับปีอื่น)</p>
      <div className="divide-y divide-gray-50">
        {types.map((t) => (
          <div key={t.id} className="py-2">
            {editing === t.id ? row : (
              <div className={`flex items-center gap-3 ${t.active ? '' : 'opacity-50'}`}>
                <span className="text-sm font-medium text-gray-900 w-40">{t.name}</span>
                <span className="text-sm text-gray-600">
                  {Number(t.days_per_year)} วัน/ปี
                  {t.first_year_days != null && Number(t.first_year_days) !== Number(t.days_per_year) && (
                    <span className="text-gray-400"> · ปีแรก {Number(t.first_year_days) === 0 ? 'ยังไม่มีสิทธิ์' : `${Number(t.first_year_days)} วัน`}</span>
                  )}
                </span>
                {t.active ? (
                  <div className="ml-auto flex gap-1">
                    <button onClick={() => start(t)} className="p-1.5 text-gray-400 hover:text-[#7A4E2D]" aria-label="แก้ไข"><Edit size={14} /></button>
                    <button onClick={() => remove(t)} className="p-1.5 text-gray-300 hover:text-red-600" aria-label="ลบ"><Trash2 size={14} /></button>
                  </div>
                ) : (
                  <button onClick={() => restore(t)} className="ml-auto text-xs text-[#C4865A] hover:underline">เปิดใช้อีกครั้ง</button>
                )}
              </div>
            )}
          </div>
        ))}
        {editing === 'new' && <div className="py-2">{row}</div>}
      </div>
      {editing === null && (
        <button onClick={() => start()} className="mt-2 flex items-center gap-1 text-sm text-[#7A4E2D]">
          <Plus size={14} /> เพิ่มประเภทวันลา
        </button>
      )}
    </div>
  )
}
