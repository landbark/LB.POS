'use client'

import { Fragment, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { CalendarCheck, CalendarPlus, Check, Plus, Printer, Syringe, Trash2, X } from 'lucide-react'
import toast from 'react-hot-toast'
import type { PetVaccination, Vaccine } from '@/lib/types'
import { addDaysISO, dueVaccinations, OVERDUE_GRACE_DAYS } from '@/lib/vaccines'
import VaccineSelect from '@/components/VaccineSelect'
import { confirmDialog } from '@/lib/confirm'
import AppointmentSlotPicker from '@/components/AppointmentSlotPicker'
import { ensureVaccineAppointment, moveVaccineAppointment, notifyAppointmentCreated } from '@/lib/vaccineAppointments'

const inputClass = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500'
const labelClass = 'block text-xs font-medium text-gray-600 mb-1'
const fmtDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })
const todayISO = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })

/** วันที่ตามเวลาเครื่อง 'YYYY-MM-DD' — ช่องเวลานัด (AppointmentSlotPicker) กับหน้านัดหมายใช้เวลาเครื่องเหมือนกัน */
const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false })

/** นัดที่ยังไม่ถึงของสัตว์ตัวนี้ — ใช้ดูว่าวันนัดวัคซีนวันไหนมีนัดในตารางแล้ว */
interface UpcomingAppt {
  id: string
  scheduled_at: string
  type: string
}

/** เข็มที่ฉีดวันเดียวกัน — นัดรอบหน้าตั้งทีเดียวได้ทั้งกอง */
interface DoseGroup {
  date: string
  rows: PetVaccination[]
}

export default function VaccineSection({
  petId,
  species,
  vaccinations,
  vaccines,
  userId,
  visitId,
  readOnly = false,
  graceDays = OVERDUE_GRACE_DAYS,
}: {
  petId: string
  species: Vaccine['species']
  vaccinations: PetVaccination[]
  vaccines: Vaccine[]
  userId: string
  /** ถ้าบันทึกจากหน้าตรวจรักษา จะผูกวัคซีนกับเวชระเบียนใบนั้น */
  visitId?: string
  /** ดูอย่างเดียว — ซ่อนปุ่มเพิ่ม/ลบ/แก้วันนัด */
  readOnly?: boolean
  /** เลยกำหนดเกินกี่วันแล้วเลิกขึ้นแถบเตือน (ค่าจากหน้าแจ้งเตือน) */
  graceDays?: number
}) {
  const router = useRouter()
  const [adding, setAdding] = useState(false)
  const [saving, setSaving] = useState(false)
  // วันนัดที่กรอกไว้ในแถบ "ฉีดพร้อมกัน" ของแต่ละวัน — key = วันที่ฉีด
  const [batch, setBatch] = useState<Record<string, string>>({})
  const [batching, setBatching] = useState<string | null>(null)
  // วันนัดรอบหน้าในหัวข้อนี้เก็บอยู่ที่ pet_vaccinations เท่านั้น ไม่ขึ้นในหน้านัดหมาย
  // ต้องกด "ตั้งเป็นนัด" เลือกเวลา ถึงจะได้นัดจริง (ขึ้นปฏิทิน เช็คอินได้ พิมพ์ใบนัดได้ แจ้งเจ้าของทาง Telegram)
  const [upcoming, setUpcoming] = useState<UpcomingAppt[]>([])
  const [apptReload, setApptReload] = useState(0)
  // key = วันที่ฉีดของกองที่เปิดช่องเลือกเวลาอยู่ · หน้าตรวจรักษาเปิดของวันนี้ไว้ให้เลย
  // (วัคซีนลงประวัติเองตอนเลือกสินค้า เหลือแค่จิ้มเวลาแล้วกดตั้งนัด)
  const [scheduling, setScheduling] = useState<string | null>(() => (visitId ? todayISO() : null))
  const [apptTime, setApptTime] = useState('')
  // เวลานัดในฟอร์มบันทึกวัคซีน — เลือกไว้แล้วกดบันทึกทีเดียวได้ทั้งประวัติวัคซีนและนัด
  const [formTime, setFormTime] = useState('')
  const [makingAppt, setMakingAppt] = useState(false)

  useEffect(() => {
    let cancelled = false
    const start = new Date()
    start.setHours(0, 0, 0, 0)
    createClient()
      .from('appointments')
      .select('id, scheduled_at, type')
      .eq('pet_id', petId)
      .eq('status', 'scheduled')
      .gte('scheduled_at', start.toISOString())
      .order('scheduled_at')
      .then(({ data }) => { if (!cancelled) setUpcoming((data ?? []) as UpcomingAppt[]) })
    return () => { cancelled = true }
  }, [petId, apptReload])
  const [form, setForm] = useState({
    vaccine_id: '',
    vaccine_name: '',
    dose_date: todayISO(),
    dose_label: '',
    next_due_date: '',
    lot_number: '',
  })

  function pickVaccine(v: Vaccine | null) {
    setForm((prev) => ({
      ...prev,
      vaccine_id: v?.id ?? '',
      vaccine_name: v?.name ?? '',
      // เดาวันนัดถัดไปจาก interval ของวัคซีน (แก้เองได้)
      next_due_date: v ? addDaysISO(prev.dose_date || todayISO(), v.default_interval_days) : prev.next_due_date,
    }))
  }

  async function save() {
    if (!form.vaccine_name) { toast.error('กรุณาเลือกวัคซีน'); return }
    if (!form.dose_date) { toast.error('กรุณาใส่วันที่ฉีด'); return }

    setSaving(true)
    const supabase = createClient()
    const { error } = await supabase.from('pet_vaccinations').insert({
      pet_id: petId,
      vaccine_id: form.vaccine_id || null,
      vaccine_name: form.vaccine_name,
      dose_date: form.dose_date,
      dose_label: form.dose_label.trim() || null,
      next_due_date: form.next_due_date || null,
      lot_number: form.lot_number.trim() || null,
      vet_id: userId,
      visit_id: visitId ?? null,
      created_by: userId,
    })
    if (error) { setSaving(false); toast.error('บันทึกวัคซีนไม่สำเร็จ'); return }

    const wantAppt = Boolean(formTime && form.next_due_date && form.next_due_date >= todayISO())
    if (wantAppt) {
      const r = await ensureVaccineAppointment(supabase, {
        petId, date: form.next_due_date, time: formTime, names: [form.vaccine_name],
        vetId: userId || null, visitId: visitId ?? null, userId: userId || null,
      })
      if ('error' in r) toast.error('บันทึกวัคซีนแล้ว แต่ตั้งนัดไม่สำเร็จ — กด "ตั้งเป็นนัด" อีกครั้ง')
      else {
        if (r.created) notifyAppointmentCreated(r.id)
        toast.success(
          r.created
            ? `บันทึกวัคซีน + ตั้งนัด ${fmtDate(form.next_due_date)} ${r.time} น. แล้ว`
            : `บันทึกวัคซีนแล้ว — เพิ่มเข้านัดเดิม ${fmtDate(form.next_due_date)} ${r.time} น.`,
        )
      }
    } else {
      toast.success('บันทึกวัคซีนแล้ว')
    }
    setSaving(false)
    setForm({ vaccine_id: '', vaccine_name: '', dose_date: todayISO(), dose_label: '', next_due_date: '', lot_number: '' })
    setFormTime('')
    setAdding(false)
    setApptReload((n) => n + 1)
    router.refresh()
  }

  // เลื่อนวันนัดกระตุ้นของเข็มที่ลงไว้แล้ว
  async function updateNextDue(v: PetVaccination, date: string) {
    const supabase = createClient()
    const { error } = await supabase.from('pet_vaccinations').update({ next_due_date: date || null }).eq('id', v.id)
    if (error) { toast.error('เลื่อนวันนัดไม่สำเร็จ'); return }
    // มีนัดในตารางของวันเดิม → ย้ายตาม (เวลาเดิม)
    const moved = v.next_due_date ? await moveVaccineAppointment(supabase, petId, v.next_due_date, date) : false
    toast.success(moved ? 'เลื่อนวันนัดแล้ว — ย้ายนัดในตารางนัดหมายให้ด้วย' : 'เลื่อนวันนัดแล้ว')
    setApptReload((n) => n + 1)
    router.refresh()
  }

  // ฉีดหลายเข็มวันเดียวกันก็นัดวันเดียวกัน — แต่ประวัติต้องแยกเข็มละแถว (ไว้ดูว่าเข็มไหนครบกำหนดเมื่อไหร่)
  // กรอกวันนัดช่องเดียวแล้วยิงให้ทุกเข็มของวันนั้นทีเดียว ไม่ต้องไล่กรอกซ้ำทุกแถว
  async function applyBatch(g: DoseGroup) {
    const date = batchValue(g)
    if (!date) return
    setBatching(g.date)
    const supabase = createClient()
    const { error } = await supabase
      .from('pet_vaccinations')
      .update({ next_due_date: date })
      .in('id', g.rows.map((r) => r.id))
    if (error) { setBatching(null); toast.error('ตั้งวันนัดไม่สำเร็จ'); return }
    let moved = false
    for (const old of new Set(g.rows.map((r) => r.next_due_date).filter((d): d is string => !!d && d !== date))) {
      moved = (await moveVaccineAppointment(supabase, petId, old, date)) || moved
    }
    setBatching(null)
    toast.success(`นัดรอบหน้า ${fmtDate(date)} ให้ทั้ง ${g.rows.length} เข็มแล้ว${moved ? ' — ย้ายนัดในตารางให้ด้วย' : ''}`)
    setApptReload((n) => n + 1)
    setBatch((b) => { const next = { ...b }; delete next[g.date]; return next })
    router.refresh()
  }

  // สร้างนัดฉีดวัคซีนจากวันนัดรอบหน้าของกองนี้ — นัดเดียวต่อวัน ฉีดพร้อมกันหลายเข็มก็รวมไว้ในหมายเหตุ
  async function createAppointment(g: DoseGroup, date: string) {
    if (!apptTime) return
    setMakingAppt(true)
    const r = await ensureVaccineAppointment(createClient(), {
      petId, date, time: apptTime, names: [...new Set(g.rows.map((x) => x.vaccine_name))],
      vetId: userId || null, visitId: visitId ?? null, userId: userId || null,
    })
    setMakingAppt(false)
    if ('error' in r) { toast.error('สร้างนัดไม่สำเร็จ'); return }
    if (r.created) notifyAppointmentCreated(r.id)
    toast.success(`ตั้งนัดฉีดวัคซีน ${fmtDate(date)} ${r.time} น. แล้ว`)
    setScheduling(null)
    setApptTime('')
    setApptReload((n) => n + 1)
  }

  async function remove(v: PetVaccination) {
    if (!(await confirmDialog({ message: `ลบประวัติวัคซีน "${v.vaccine_name}" (${fmtDate(v.dose_date)})?` })).confirmed) return
    const supabase = createClient()
    const { error } = await supabase.from('pet_vaccinations').delete().eq('id', v.id)
    if (error) { toast.error('ลบไม่สำเร็จ'); return }
    toast.success('ลบแล้ว')
    router.refresh()
  }

  // รวมเข็มที่ฉีดวันเดียวกันเป็นกอง (รายการเรียงวันที่ฉีดจากใหม่ไปเก่ามาแล้ว)
  const groups = vaccinations.reduce<DoseGroup[]>((acc, v) => {
    const last = acc[acc.length - 1]
    if (last && last.date === v.dose_date) last.rows.push(v)
    else acc.push({ date: v.dose_date, rows: [v] })
    return acc
  }, [])
  // ค่าตั้งต้นของแถบนัดพร้อมกัน = วันที่ใกล้สุดในกอง (เข็มที่ต้องมาเร็วสุดคือวันที่ต้องนัด)
  const batchValue = (g: DoseGroup) =>
    batch[g.date] ??
    g.rows.map((r) => r.next_due_date).filter((d): d is string => !!d).sort()[0] ??
    ''

  // วันนัดรอบหน้าของกองที่บันทึกไว้แล้ว (ใกล้สุด) — ยังไม่ถึงวันเท่านั้นถึงตั้งเป็นนัดได้
  const groupDue = (g: DoseGroup) =>
    g.rows.map((r) => r.next_due_date).filter((d): d is string => !!d).sort()[0] ?? null
  const apptOn = (date: string) => upcoming.find((a) => localDate(new Date(a.scheduled_at)) === date)

  // เข็มที่ครบกำหนดกระตุ้น (ภายใน 30 วัน หรือเพิ่งเลยกำหนดมาไม่นานเกินค่าที่ตั้งไว้)
  const due = dueVaccinations(
    vaccinations.map((v) => ({ pet_id: v.pet_id, vaccine_name: v.vaccine_name, dose_date: v.dose_date, next_due_date: v.next_due_date })),
    todayISO(),
    30,
    graceDays,
  )

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
          <Syringe size={15} className="text-gray-400" /> ประวัติวัคซีน ({vaccinations.length})
        </h2>
        {!adding && !readOnly && (
          <button onClick={() => setAdding(true)} className="flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-700 font-medium">
            <Plus size={15} /> บันทึกวัคซีน
          </button>
        )}
      </div>

      {due.length > 0 && (
        <div className="mb-3 space-y-1">
          {due.map((d) => (
            <div key={d.row.vaccine_name} className={`text-xs px-3 py-1.5 rounded-lg ${d.overdue ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'}`}>
              {d.overdue ? '⚠️ เกินกำหนด' : '⏰ ครบกำหนด'}: {d.row.vaccine_name} — {d.row.next_due_date && fmtDate(d.row.next_due_date)}
            </div>
          ))}
        </div>
      )}

      {adding && (
        <div className="bg-gray-50 rounded-xl p-4 mb-3 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className={labelClass}>วัคซีน *</label>
              <VaccineSelect species={species ?? 'other'} value={form.vaccine_id} onChange={pickVaccine} vaccines={vaccines} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>วันที่ฉีด *</label>
              <input type="date" value={form.dose_date} onChange={(e) => setForm({ ...form, dose_date: e.target.value })} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>นัดกระตุ้นเข็มถัดไป</label>
              <input type="date" value={form.next_due_date} onChange={(e) => setForm({ ...form, next_due_date: e.target.value })} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>เข็มที่ / รอบ</label>
              <input type="text" value={form.dose_label} onChange={(e) => setForm({ ...form, dose_label: e.target.value })} placeholder="เช่น เข็ม 1, กระตุ้นประจำปี" className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Lot วัคซีน</label>
              <input type="text" value={form.lot_number} onChange={(e) => setForm({ ...form, lot_number: e.target.value })} className={inputClass} />
            </div>
          </div>
          {form.next_due_date && form.next_due_date >= todayISO() && (
            <div className="border border-gray-200 bg-white rounded-lg p-3">
              <div className="flex items-center justify-between gap-3 mb-2">
                <span className="text-xs font-medium text-gray-600">
                  เวลานัด {new Date(`${form.next_due_date}T00:00`).toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', year: '2-digit' })} — เลือกแล้วบันทึกทีเดียวได้นัดในตารางด้วย
                </span>
                {formTime && (
                  <button onClick={() => setFormTime('')} className="text-[11px] text-gray-400 hover:text-gray-600">ไม่ตั้งนัด</button>
                )}
              </div>
              <AppointmentSlotPicker date={form.next_due_date} value={formTime} onChange={setFormTime} reloadKey={apptReload} />
              <p className="text-[11px] text-gray-400 mt-2">ไม่เลือกเวลา = เก็บแค่วันครบกำหนด (ระบบยังเตือนตามปกติ) ตั้งเป็นนัดทีหลังได้</p>
            </div>
          )}
          <div className="flex gap-2">
            <button onClick={save} disabled={saving} className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg">
              <Check size={14} /> {saving ? 'บันทึก...' : formTime && form.next_due_date >= todayISO() ? `บันทึก + ตั้งนัด ${formTime} น.` : 'บันทึก'}
            </button>
            <button onClick={() => setAdding(false)} className="flex items-center gap-1.5 border border-gray-300 text-gray-600 text-sm px-4 py-2 rounded-lg">
              <X size={14} /> ยกเลิก
            </button>
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-gray-100 divide-y divide-gray-50">
        {groups.map((g) => (
          <Fragment key={g.date}>
            {/* ฉีดพร้อมกันหลายเข็ม → กรอกวันนัดช่องเดียว แล้วตั้งให้ทุกเข็มของวันนั้นทีเดียว */}
            {!readOnly && g.rows.length > 1 && (
              <div className="flex flex-wrap items-center gap-2 px-4 py-2 bg-blue-50/70">
                <span className="text-xs text-gray-600 flex items-center gap-1.5">
                  <CalendarCheck size={13} className="text-blue-500" />
                  ฉีดพร้อมกัน {g.rows.length} เข็ม ({fmtDate(g.date)}) — นัดรอบหน้าวันเดียวกัน
                </span>
                <input
                  type="date"
                  value={batchValue(g)}
                  onChange={(e) => setBatch((b) => ({ ...b, [g.date]: e.target.value }))}
                  className="border border-gray-200 rounded px-2 py-1 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  onClick={() => applyBatch(g)}
                  disabled={!batchValue(g) || batching === g.date}
                  className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium px-2.5 py-1 rounded"
                >
                  {batching === g.date ? 'บันทึก...' : `ตั้งให้ทั้ง ${g.rows.length} เข็ม`}
                </button>
              </div>
            )}
            {g.rows.map((v) => (
              <div key={v.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm text-gray-900">
                    {v.vaccine_name}
                    {v.dose_label && <span className="ml-1.5 text-xs text-gray-400">({v.dose_label})</span>}
                  </p>
                  <p className="text-xs text-gray-400">
                    ฉีด {fmtDate(v.dose_date)}
                    {v.lot_number && ` · Lot ${v.lot_number}`}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {readOnly ? (
                    v.next_due_date && <span className="text-xs text-gray-500">นัดถัดไป {fmtDate(v.next_due_date)}</span>
                  ) : (
                    <>
                      {/* เลื่อนวันนัดกระตุ้นของเข็มเดียวได้ตรงนี้ · key ผูกวันนัดไว้ ตั้งพร้อมกันแล้วช่องนี้จะได้ขยับตาม */}
                      <label className="flex items-center gap-1 text-xs text-gray-500">
                        นัดถัดไป
                        <input
                          key={`${v.id}-${v.next_due_date ?? ''}`}
                          type="date"
                          defaultValue={v.next_due_date ?? ''}
                          onChange={(e) => updateNextDue(v, e.target.value)}
                          className="border border-gray-200 rounded px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </label>
                      <button onClick={() => remove(v)} className="p-1.5 text-gray-300 hover:text-red-600 rounded">
                        <Trash2 size={14} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
            <ScheduleRow
              due={groupDue(g)}
              today={todayISO()}
              appt={(() => { const d = groupDue(g); return d ? apptOn(d) : undefined })()}
              readOnly={readOnly}
              open={scheduling === g.date}
              onOpen={() => { setScheduling(g.date); setApptTime('') }}
              onClose={() => setScheduling(null)}
              time={apptTime}
              onTime={setApptTime}
              reloadKey={apptReload}
              busy={makingAppt}
              onCreate={(date) => createAppointment(g, date)}
            />
          </Fragment>
        ))}
        {vaccinations.length === 0 && <p className="px-4 py-6 text-center text-sm text-gray-400">ยังไม่มีประวัติวัคซีน</p>}
      </div>
    </div>
  )
}

/**
 * แถบใต้กองเข็ม: วันนัดรอบหน้ามีในตารางนัดหรือยัง
 * - มีแล้ว → โชว์เวลา + ปุ่มพิมพ์ใบนัด
 * - ยังไม่มี → ปุ่ม "ตั้งเป็นนัด" เปิดช่องเลือกเวลาของวันนั้น
 */
function ScheduleRow({
  due, today, appt, readOnly, open, onOpen, onClose, time, onTime, reloadKey, busy, onCreate,
}: {
  due: string | null
  today: string
  appt: UpcomingAppt | undefined
  readOnly: boolean
  open: boolean
  onOpen: () => void
  onClose: () => void
  time: string
  onTime: (t: string) => void
  reloadKey: number
  busy: boolean
  onCreate: (date: string) => void
}) {
  if (!due || due < today) return null

  if (appt) {
    return (
      <div className="flex flex-wrap items-center gap-2 px-4 py-2 bg-green-50/70 text-xs text-green-800">
        <CalendarCheck size={13} className="text-green-600" />
        มีในตารางนัดแล้ว — {fmtDate(due)} {fmtTime(appt.scheduled_at)} น.
        <a
          href={`/print/appointment/${appt.id}`}
          target="_blank"
          className="ml-auto inline-flex items-center gap-1 border border-green-200 bg-white text-green-800 px-2 py-1 rounded hover:bg-green-50"
        >
          <Printer size={12} /> ใบนัด
        </a>
      </div>
    )
  }

  if (readOnly) {
    return (
      <div className="px-4 py-2 bg-amber-50/70 text-xs text-amber-800">
        นัดรอบหน้า {fmtDate(due)} — ยังไม่ได้ตั้งเป็นนัดในตารางนัดหมาย
      </div>
    )
  }

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-2 px-4 py-2 bg-amber-50/70 text-xs text-amber-800">
        นัดรอบหน้า {fmtDate(due)} — ยังไม่อยู่ในตารางนัดหมาย
        <button
          onClick={onOpen}
          className="ml-auto inline-flex items-center gap-1 bg-blue-600 hover:bg-blue-700 text-white font-medium px-2.5 py-1 rounded"
        >
          <CalendarPlus size={12} /> ตั้งเป็นนัด
        </button>
      </div>
    )
  }

  return (
    <div className="px-4 py-3 bg-blue-50/50 space-y-2">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-gray-600">
          เวลานัดฉีดวัคซีน {new Date(`${due}T00:00`).toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', year: '2-digit' })}
        </span>
        <span className="text-[11px] text-gray-400">ตัวเลข = นัดไว้แล้วกี่ตัว (นัดซ้ำได้)</span>
      </div>
      <AppointmentSlotPicker date={due} value={time} onChange={onTime} reloadKey={reloadKey} />
      <div className="flex gap-2">
        <button
          onClick={() => onCreate(due)}
          disabled={busy || !time}
          className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg"
        >
          <CalendarPlus size={15} />
          {busy ? 'กำลังตั้งนัด...' : time ? `ตั้งนัด ${time} น.` : 'ตั้งนัด — เลือกเวลาก่อน'}
        </button>
        <button onClick={onClose} className="border border-gray-300 text-gray-600 text-sm px-4 py-2 rounded-lg">
          ยกเลิก
        </button>
      </div>
    </div>
  )
}
