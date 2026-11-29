'use client'

import { useState } from 'react'
import { useLookup } from '@/lib/use-lookup'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { ChevronLeft, ChevronRight, Plus, X, Phone, RotateCcw, Printer } from 'lucide-react'
import toast from 'react-hot-toast'
import { confirmDialog } from '@/lib/confirm'
import { shiftMonthKey } from '@/lib/appointmentMonth'
import { syncVaccineDueDates } from '@/lib/vaccineAppointments'
import AppointmentSlotPicker from '@/components/AppointmentSlotPicker'
import PetAlert, { PetAlertChip } from '@/components/PetAlert'
import {
  APPOINTMENT_STATUS_LABELS, APPOINTMENT_TYPE_LABELS, SPECIES_LABELS,
  type Appointment, type AppointmentStatus, type AppointmentType, type Pet,
} from '@/lib/types'

const inputClass = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500'
const labelClass = 'block text-xs font-medium text-gray-600 mb-1'

const TYPE_STYLE: Record<AppointmentType, string> = {
  checkup: 'bg-blue-100 text-blue-700',
  vaccine: 'bg-green-100 text-green-700',
  surgery: 'bg-red-100 text-red-700',
  follow_up: 'bg-amber-100 text-amber-700',
  other: 'bg-gray-100 text-gray-600',
}

const STATUS_STYLE: Record<AppointmentStatus, string> = {
  scheduled: 'bg-blue-50 text-blue-700',
  done: 'bg-green-50 text-green-700',
  missed: 'bg-red-50 text-red-700',
  cancelled: 'bg-gray-100 text-gray-500',
}

// สถานะในช่องปฏิทิน — ให้เห็นว่ามา/ไม่มา/ยกเลิก ตั้งแต่ในช่องวันที่ ไม่ต้องกดเข้าไปดูทีละวัน
const STATUS_ORDER: AppointmentStatus[] = ['scheduled', 'done', 'missed', 'cancelled']

const STATUS_DOT: Record<AppointmentStatus, string> = {
  scheduled: 'bg-blue-500',
  done: 'bg-green-500',
  missed: 'bg-red-500',
  cancelled: 'bg-gray-300',
}

const STATUS_CELL: Record<AppointmentStatus, string> = {
  scheduled: 'bg-blue-100 text-blue-800',
  done: 'bg-green-100 text-green-700',
  missed: 'bg-red-100 text-red-700',
  cancelled: 'bg-gray-100 text-gray-400 line-through',
}

const STATUS_MARK: Record<AppointmentStatus, string> = {
  scheduled: '\u2022',
  done: '\u2713',
  missed: '\u2715',
  cancelled: '\u2298',
}

const WEEKDAYS = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส']
const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
const fmtShortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })

const emptyForm = {
  pet_id: '',
  date: '',
  time: '',
  type: 'checkup' as AppointmentType,
  notes: '',
}

export default function AppointmentsClient({
  monthKey,
  appointments,
  recentPets,
  userId,
}: {
  /** 'YYYY-MM' เดือนที่ปฏิทินกำลังโชว์ — มาจาก ?m= และ appointments มีแค่ของช่วงเดือนนี้ */
  monthKey: string
  appointments: Appointment[]
  /** รายชื่อตั้งต้นตอนยังไม่พิมพ์ค้นหา — ที่เหลือค้นจาก server */
  recentPets: Pet[]
  userId: string
}) {
  const router = useRouter()
  const today = new Date()
  const [my, mm] = monthKey.split('-').map(Number)
  const month = new Date(my, mm - 1, 1)
  const [selectedDate, setSelectedDate] = useState(() =>
    monthKey === localDate(today).slice(0, 7) ? localDate(today) : `${monthKey}-01`,
  )

  // เลื่อนเดือน = เปลี่ยน URL ให้ server ดึงนัดของเดือนนั้นมาใหม่ (router.refresh หลังแก้นัดก็ได้เดือนเดิม)
  // ย้ายวันที่เลือกไปอยู่ในเดือนใหม่ด้วย ไม่งั้นรายการด้านขวาจะโชว์ "ไม่มีนัด" ของวันที่ไม่ได้ดึงมา
  function goMonth(delta: number) {
    const key = shiftMonthKey(monthKey, delta)
    setSelectedDate(key === localDate(today).slice(0, 7) ? localDate(today) : `${key}-01`)
    router.push(`/admin/appointments?m=${key}`, { scroll: false })
  }

  const [modal, setModal] = useState(false)
  const [editing, setEditing] = useState<Appointment | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [petQuery, setPetQuery] = useState('')
  // สัตว์ที่เลือก เก็บเป็น state เพราะไม่ได้มีรายชื่อทั้งตารางให้ค้นแล้ว
  const [selectedPet, setSelectedPet] = useState<Pet | null>(null)
  const [saving, setSaving] = useState(false)

  // นัดต่อวัน (key = YYYY-MM-DD ตามเวลาเครื่อง)
  const byDate: Record<string, Appointment[]> = {}
  for (const a of appointments) {
    ;(byDate[localDate(new Date(a.scheduled_at))] ??= []).push(a)
  }

  function openNew(date?: string) {
    setEditing(null)
    setSelectedPet(null)
    setForm({ ...emptyForm, date: date ?? selectedDate })
    setPetQuery('')
    setModal(true)
  }

  function openEdit(a: Appointment) {
    setEditing(a)
    // ไม่ตั้ง selectedPet จาก a.pets เพราะข้อมูลที่ติดมาไม่ครบ (ไม่มี customer_id)
    // ชื่อสัตว์ในฟอร์มอ่านจาก editing.pets แทน
    setSelectedPet(null)
    const d = new Date(a.scheduled_at)
    setForm({
      pet_id: a.pet_id,
      date: localDate(d),
      time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
      type: a.type,
      notes: a.notes ?? '',
    })
    setPetQuery('')
    setModal(true)
  }

  async function save() {
    if (!form.pet_id) { toast.error('กรุณาเลือกสัตว์'); return }
    if (!form.date) { toast.error('กรุณาเลือกวันที่'); return }
    if (!form.time) { toast.error('กรุณาเลือกเวลานัด'); return }

    // ตอนแก้นัดแล้วไม่ได้เปลี่ยนตัวสัตว์ ข้อมูลสัตว์ที่ติดมากับนัดไม่มี customer_id
    // จึงต้องยึด customer_id เดิมของนัดไว้ ไม่งั้นเจ้าของจะถูกล้างเป็นค่าว่าง
    const customerId = selectedPet?.customer_id
      ?? (editing && editing.pet_id === form.pet_id ? editing.customer_id : null)
    const scheduled_at = new Date(`${form.date}T${form.time}`).toISOString()

    setSaving(true)
    const supabase = createClient()
    const payload = {
      pet_id: form.pet_id,
      customer_id: customerId,
      scheduled_at,
      type: form.type,
      notes: form.notes.trim() || null,
    }
    const { data: created, error } = editing
      ? await supabase.from('appointments').update(payload).eq('id', editing.id).select('id').maybeSingle()
      : await supabase.from('appointments').insert({ ...payload, created_by: userId }).select('id').maybeSingle()
    if (error) { setSaving(false); toast.error('บันทึกนัดไม่สำเร็จ'); return }

    // เลื่อนวันนัดวัคซีน → วันครบกำหนดในประวัติวัคซีนต้องขยับตาม ไม่งั้นระบบเตือนนับจากวันเก่า
    const oldDate = editing ? localDate(new Date(editing.scheduled_at)) : ''
    const synced = Boolean(editing && editing.type === 'vaccine' && form.type === 'vaccine'
      && editing.pet_id === form.pet_id && oldDate !== form.date)
    if (synced && editing) await syncVaccineDueDates(supabase, editing.pet_id, oldDate, form.date)
    setSaving(false)

    toast.success(editing ? (synced ? 'แก้ไขนัดแล้ว — เลื่อนวันครบกำหนดวัคซีนให้ด้วย' : 'แก้ไขนัดแล้ว') : 'สร้างนัดแล้ว')

    // แจ้งเจ้าของทาง Telegram เฉพาะนัดที่สร้างใหม่ — ล้มเหลวก็ไม่เป็นไร นัดบันทึกไปแล้ว
    if (!editing && created) notifyAppointment(created.id)
    setModal(false)
    setSelectedDate(form.date)
    // นัดไปตกเดือนอื่น (เช่นนัดวัคซีนปีหน้า) → พาปฏิทินไปเดือนนั้น ไม่งั้นนัดที่เพิ่งสร้างจะไม่อยู่ในข้อมูลที่ดึงมา
    const savedMonth = form.date.slice(0, 7)
    if (savedMonth !== monthKey) router.push(`/admin/appointments?m=${savedMonth}`, { scroll: false })
    else router.refresh()
  }

  function notifyAppointment(appointmentId: string) {
    fetch('/api/notify/appointment-created', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appointmentId }),
    }).catch(() => {})
  }

  // เช็คอินต้องชั่งน้ำหนักก่อนเข้าคิว เหมือนลงทะเบียนที่หน้าตรวจรักษา
  const [checkingIn, setCheckingIn] = useState<Appointment | null>(null)
  const [checkInWeight, setCheckInWeight] = useState('')
  const [lastWeight, setLastWeight] = useState<{ weight: number; date: string } | null>(null)
  const [checkingInBusy, setCheckingInBusy] = useState(false)

  async function openCheckIn(a: Appointment) {
    setCheckingIn(a)
    setCheckInWeight('')
    setLastWeight(null)
    const supabase = createClient()
    const { data } = await supabase
      .from('visits')
      .select('weight, visit_date')
      .eq('pet_id', a.pet_id)
      .not('weight', 'is', null)
      .order('visit_date', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (data?.weight != null) setLastWeight({ weight: Number(data.weight), date: data.visit_date })
  }

  async function setStatus(a: Appointment, status: AppointmentStatus) {
    const supabase = createClient()
    const { error } = await supabase.from('appointments').update({ status }).eq('id', a.id)
    if (error) { toast.error('เปลี่ยนสถานะไม่สำเร็จ'); return }
    toast.success(`เปลี่ยนเป็น "${APPOINTMENT_STATUS_LABELS[status]}" แล้ว`)
    router.refresh()
  }

  // เช็คอิน: ลูกค้ามาตามนัด → สร้างเวชระเบียนเข้าคิวรอตรวจ + ปิดนัดเป็น "มาแล้ว"
  async function checkIn(a: Appointment) {
    const raw = checkInWeight.trim()
    const weight = raw === '' ? null : Number(raw)
    if (weight !== null && (isNaN(weight) || weight <= 0)) {
      toast.error('น้ำหนักต้องเป็นตัวเลขมากกว่า 0')
      return
    }
    setCheckingInBusy(true)
    const supabase = createClient()
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: visitNumber, error: numberError } = await supabase.rpc('next_visit_number')
      if (numberError || !visitNumber) break
      const { error } = await supabase.from('visits').insert({
        visit_number: visitNumber,
        pet_id: a.pet_id,
        customer_id: a.customer_id,
        vet_id: a.vet_id,
        status: 'waiting',
        weight,
        created_by: userId,
      })
      if (!error) {
        await supabase.from('appointments').update({ status: 'done' }).eq('id', a.id)
        setCheckingInBusy(false)
        setCheckingIn(null)
        toast.success('เช็คอินแล้ว — เข้าคิวรอตรวจที่เมนูตรวจรักษา')
        router.push('/admin/visits')
        return
      }
      if (error.code !== '23505') break // ชนเลขก็ขอใหม่, error อื่นหยุด
    }
    setCheckingInBusy(false)
    toast.error('เช็คอินไม่สำเร็จ')
  }

  async function remove(a: Appointment) {
    if (!(await confirmDialog({ message: 'ลบนัดนี้?' })).confirmed) return
    const supabase = createClient()
    const { error } = await supabase.from('appointments').delete().eq('id', a.id)
    if (error) { toast.error('ลบไม่สำเร็จ'); return }
    toast.success('ลบนัดแล้ว')
    setModal(false)
    router.refresh()
  }

  // ตารางปฏิทิน — เริ่มจากวันอาทิตย์ของสัปดาห์แรก
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1)
  const gridStart = new Date(firstDay)
  gridStart.setDate(1 - firstDay.getDay())
  const cells = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(gridStart)
    d.setDate(gridStart.getDate() + i)
    return d
  })
  const todayKey = localDate(today)

  // สรุปสถานะของเดือนที่กำลังดู ใช้โชว์ที่แถบคำอธิบายสีใต้ปฏิทิน
  const monthCounts: Record<AppointmentStatus, number> = { scheduled: 0, done: 0, missed: 0, cancelled: 0 }
  for (const a of appointments) {
    const d = new Date(a.scheduled_at)
    if (d.getFullYear() === month.getFullYear() && d.getMonth() === month.getMonth()) monthCounts[a.status]++
  }

  const searchingPets = petQuery.trim().length > 0
  const { results: petHits, loading: petLoading } = useLookup<Pet>('pets', petQuery)
  const petMatches = searchingPets ? petHits : recentPets

  // ชื่อที่โชว์ในช่อง "สัตว์" — ตอนแก้นัดใช้ข้อมูลที่ติดมากับนัด (ยังไม่ได้เลือกใหม่)
  const pickedPet = selectedPet
    ? { name: selectedPet.name, owner: selectedPet.customers?.name ?? null }
    : editing?.pets
      ? { name: editing.pets.name, owner: editing.customers?.name ?? null }
      : null

  const dayList = (byDate[selectedDate] ?? []).slice().sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">นัดหมาย</h1>
        <button
          onClick={() => openNew()}
          className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
        >
          <Plus size={16} /> สร้างนัด
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* ปฏิทิน */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-gray-100 p-4">
          <div className="flex items-center justify-between mb-3">
            <button onClick={() => goMonth(-1)} className="p-1.5 text-gray-400 hover:text-gray-700 rounded">
              <ChevronLeft size={18} />
            </button>
            <h2 className="text-sm font-semibold text-gray-900">
              {month.toLocaleDateString('th-TH', { month: 'long', year: 'numeric' })}
            </h2>
            <button onClick={() => goMonth(1)} className="p-1.5 text-gray-400 hover:text-gray-700 rounded">
              <ChevronRight size={18} />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 mb-1">
            {WEEKDAYS.map((w) => (
              <div key={w} className="text-center text-xs font-medium text-gray-400 py-1">{w}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {cells.map((d) => {
              const key = localDate(d)
              const inMonth = d.getMonth() === month.getMonth()
              // โชว์ทุกสถานะรวมนัดที่ยกเลิก (ขีดฆ่าไว้) เรียงตามเวลา
              const items = (byDate[key] ?? []).slice().sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))
              const counts = STATUS_ORDER
                .map((s) => [s, items.filter((a) => a.status === s).length] as const)
                .filter(([, n]) => n > 0)
              const isSelected = key === selectedDate
              return (
                <button
                  key={key}
                  onClick={() => setSelectedDate(key)}
                  title={counts.map(([s, n]) => `${APPOINTMENT_STATUS_LABELS[s]} ${n}`).join(' · ') || undefined}
                  className={`min-h-20 rounded-lg p-1 text-left border align-top transition-colors ${
                    isSelected ? 'border-blue-500 bg-blue-50' : 'border-transparent hover:bg-gray-50'
                  } ${inMonth ? '' : 'opacity-40'}`}
                >
                  <div className="flex items-start justify-between gap-0.5">
                    <span className={`text-xs ${key === todayKey ? 'font-bold text-blue-600' : 'text-gray-700'}`}>
                      {d.getDate()}
                    </span>
                    {counts.length > 0 && (
                      <span className="flex flex-wrap justify-end gap-x-1 gap-y-0.5 pt-0.5">
                        {counts.map(([s, n]) => (
                          <span
                            key={s}
                            className="inline-flex items-center gap-0.5 text-[9px] font-semibold leading-none text-gray-500"
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOT[s]}`} />
                            {n}
                          </span>
                        ))}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 space-y-0.5">
                    {items.slice(0, 3).map((a) => (
                      <div
                        key={a.id}
                        className={`flex items-center gap-0.5 text-[10px] px-1 py-0.5 rounded ${STATUS_CELL[a.status]}`}
                      >
                        <span className="shrink-0 font-bold leading-none no-underline">{STATUS_MARK[a.status]}</span>
                        <span className="truncate">{a.pets?.name ?? '—'}</span>
                      </div>
                    ))}
                    {items.length > 3 && <div className="text-[10px] text-gray-400 px-1">+{items.length - 3}</div>}
                  </div>
                </button>
              )
            })}
          </div>

          {/* คำอธิบายสี + สรุปของเดือนที่กำลังดู */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 pt-2 border-t border-gray-100">
            {STATUS_ORDER.map((s) => (
              <span key={s} className="inline-flex items-center gap-1 text-[11px] text-gray-500">
                <span className={`w-2 h-2 rounded-full ${STATUS_DOT[s]}`} />
                {APPOINTMENT_STATUS_LABELS[s]}
                <span className="font-semibold text-gray-700">{monthCounts[s]}</span>
              </span>
            ))}
          </div>
        </div>

        {/* รายการวันที่เลือก */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-sm font-semibold text-gray-700">
              {new Date(selectedDate).toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            </h2>
            <button onClick={() => openNew(selectedDate)} className="text-xs text-blue-600 hover:text-blue-700 font-medium flex items-center gap-1">
              <Plus size={13} /> เพิ่ม
            </button>
          </div>
          <div className="space-y-2">
            {dayList.map((a) => (
              <div key={a.id} className="bg-white rounded-xl border border-gray-100 p-3">
                <div className="flex items-start justify-between gap-2">
                  <button onClick={() => openEdit(a)} className="text-left min-w-0 flex-1">
                    <p className="text-sm font-semibold text-gray-900">
                      {fmtTime(a.scheduled_at)} · {a.pets?.name ?? '—'}
                      {a.pets?.hn && <span className="ml-1.5 text-xs font-mono text-gray-400">{a.pets.hn}</span>}
                    </p>
                    <p className="text-xs text-gray-500">
                      {a.customers?.name ?? 'ไม่ระบุเจ้าของ'}
                      {a.pets && ` · ${SPECIES_LABELS[a.pets.species]}`}
                    </p>
                    {a.notes && <p className="text-xs text-gray-400 mt-0.5">{a.notes}</p>}
                  </button>
                  <span className={`shrink-0 text-[11px] px-2 py-0.5 rounded-full font-medium ${TYPE_STYLE[a.type]}`}>
                    {APPOINTMENT_TYPE_LABELS[a.type]}
                  </span>
                </div>
                {a.customers?.phone && (
                  <a
                    href={`tel:${a.customers.phone.replace(/[^0-9+]/g, '')}`}
                    className="inline-flex items-center gap-1 mt-1.5 text-xs font-medium text-blue-600 hover:text-blue-700"
                    title="กดเพื่อโทรหาเจ้าของ"
                  >
                    <Phone size={12} /> {a.customers.phone}
                  </a>
                )}
                <div className="flex items-center gap-1.5 mt-2">
                  {a.status === 'scheduled' ? (
                    <>
                      <button onClick={() => openCheckIn(a)} className="text-xs px-2 py-1 rounded bg-purple-600 hover:bg-purple-700 text-white">เช็คอิน → คิว</button>
                      <button onClick={() => setStatus(a, 'done')} className="text-xs px-2 py-1 rounded border border-gray-200 text-gray-600 hover:bg-gray-50">มาแล้ว</button>
                      <button onClick={() => setStatus(a, 'missed')} className="text-xs px-2 py-1 rounded border border-gray-200 text-gray-600 hover:bg-gray-50">ไม่มา</button>
                      <button onClick={() => setStatus(a, 'cancelled')} className="text-xs px-2 py-1 rounded border border-gray-200 text-gray-600 hover:bg-gray-50">ยกเลิก</button>
                      {/* ใบนัดพิมพ์ลงสติกเกอร์ 80×50 ให้ลูกค้าเอากลับบ้าน */}
                      <a
                        href={`/print/appointment/${a.id}`}
                        target="_blank"
                        title="พิมพ์ใบนัดลงสติกเกอร์"
                        className="ml-auto inline-flex items-center gap-1 text-xs px-2 py-1 rounded border border-gray-200 text-gray-600 hover:bg-gray-50"
                      >
                        <Printer size={12} /> ใบนัด
                      </a>
                    </>
                  ) : (
                    <>
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_STYLE[a.status]}`}>
                        {APPOINTMENT_STATUS_LABELS[a.status]}
                      </span>
                      {/* กดสถานะผิดก็ย้อนกลับได้ ไม่ต้องลบนัดแล้วสร้างใหม่ */}
                      <button
                        onClick={() => setStatus(a, 'scheduled')}
                        title="ย้อนกลับเป็นนัดแล้ว — เวชระเบียนที่เช็คอินไว้จะไม่ถูกลบ"
                        className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded border border-gray-200 text-gray-500 hover:bg-gray-50 hover:text-gray-700"
                      >
                        <RotateCcw size={12} /> ย้อนสถานะ
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
            {dayList.length === 0 && (
              <p className="text-sm text-gray-400 bg-white rounded-xl border border-gray-100 p-6 text-center">ไม่มีนัดในวันนี้</p>
            )}
          </div>
        </div>
      </div>

      {modal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setModal(false)}>
          <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-gray-900">{editing ? 'แก้ไขนัด' : 'สร้างนัด'}</h2>
              <button onClick={() => setModal(false)} className="p-1.5 text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>

            <div className="space-y-3">
              <div>
                <label className={labelClass}>สัตว์ *</label>
                {pickedPet ? (
                  <div className="flex items-center gap-2">
                    <div className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm">
                      {pickedPet.name}
                      <span className="text-gray-400"> · {pickedPet.owner ?? 'ไม่ระบุเจ้าของ'}</span>
                    </div>
                    {!editing && (
                      <button onClick={() => { setForm({ ...form, pet_id: '' }); setSelectedPet(null); setPetQuery('') }} className="p-2 text-gray-400 hover:text-red-600"><X size={15} /></button>
                    )}
                  </div>
                ) : null}
                {selectedPet && <PetAlert pet={selectedPet} className="mt-2" />}
                {!pickedPet && (
                  <div className="relative">
                    <input type="text" autoFocus value={petQuery} onChange={(e) => setPetQuery(e.target.value)} placeholder="พิมพ์ HN / ชื่อสัตว์ / เจ้าของ / เบอร์..." className={inputClass} />
                    {!searchingPets && (
                      <p className="text-xs text-gray-400 mt-1">แสดงสัตว์ที่ลงทะเบียนล่าสุด — พิมพ์เพื่อค้นทั้งหมด</p>
                    )}
                    {searchingPets && petLoading && petMatches.length === 0 && (
                      <p className="text-xs text-gray-400 mt-1">กำลังค้นหา…</p>
                    )}
                    {searchingPets && !petLoading && petMatches.length === 0 && (
                      <p className="text-xs text-gray-400 mt-1">ไม่พบสัตว์เลี้ยง — ลงทะเบียนที่หน้า &quot;สัตว์เลี้ยง&quot; ก่อน</p>
                    )}
                    {petMatches.length > 0 && (
                      <div className="absolute z-10 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg overflow-hidden max-h-60 overflow-y-auto">
                        {petMatches.map((p) => (
                          <button key={p.id} onClick={() => { setForm({ ...form, pet_id: p.id }); setSelectedPet(p); setPetQuery('') }} className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50">
                            {p.hn && <span className="text-gray-400 font-mono mr-2">{p.hn}</span>}
                            {p.name} <span className="text-gray-400">· {p.customers?.name ?? 'ไม่ระบุ'}</span>
                            <PetAlertChip pet={p} className="mt-1" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className={labelClass}>วันที่ *</label>
                <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={inputClass} />
              </div>

              {form.date && (
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <span className={labelClass}>เวลา *</span>
                    <span className="text-[11px] text-gray-400 mb-1">ตัวเลข = นัดไว้แล้วกี่ตัว (นัดซ้ำได้)</span>
                  </div>
                  <AppointmentSlotPicker
                    date={form.date}
                    value={form.time}
                    onChange={(time) => setForm({ ...form, time })}
                    excludeId={editing?.id}
                  />
                </div>
              )}

              <div>
                <label className={labelClass}>ประเภท</label>
                <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as AppointmentType })} className={inputClass}>
                  {Object.entries(APPOINTMENT_TYPE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelClass}>หมายเหตุ</label>
                <input type="text" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={inputClass} placeholder="เช่น วัคซีนพิษสุนัขบ้าเข็มที่ 2" />
              </div>
            </div>

            <div className="flex items-center justify-between mt-4">
              <button onClick={save} disabled={saving} className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-medium py-2.5 rounded-lg text-sm">
                {saving ? 'กำลังบันทึก...' : editing ? 'บันทึกการแก้ไข' : 'สร้างนัด'}
              </button>
              {editing && (
                <button onClick={() => remove(editing)} className="ml-2 px-3 py-2.5 text-red-600 hover:bg-red-50 rounded-lg text-sm">ลบนัด</button>
              )}
            </div>
          </div>
        </div>
      )}

      {checkingIn && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setCheckingIn(null)}>
          <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <h2 className="font-semibold text-gray-900">เช็คอิน {checkingIn.pets?.name ?? ''}</h2>
              <button onClick={() => setCheckingIn(null)} className="p-1 text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>

            <div className="px-5 py-4">
              <label className="block text-sm font-medium text-gray-700 mb-1">น้ำหนัก (กก.)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                autoFocus
                value={checkInWeight}
                onChange={(e) => setCheckInWeight(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !checkingInBusy) checkIn(checkingIn) }}
                placeholder={lastWeight ? String(lastWeight.weight) : '0.00'}
                className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-lg font-bold focus:outline-none focus:ring-2 focus:ring-purple-500"
              />
              {lastWeight && (
                <p className="mt-1.5 text-xs text-gray-500">
                  น้ำหนักล่าสุด {lastWeight.weight} กก. เมื่อ {fmtShortDate(lastWeight.date)}
                  {checkInWeight.trim() !== '' && !isNaN(Number(checkInWeight)) && Number(checkInWeight) !== lastWeight.weight && (
                    <span className={Number(checkInWeight) > lastWeight.weight ? ' text-orange-600' : ' text-blue-600'}>
                      {' '}({Number(checkInWeight) > lastWeight.weight ? '+' : ''}
                      {(Number(checkInWeight) - lastWeight.weight).toFixed(2)} กก.)
                    </span>
                  )}
                </p>
              )}
              <p className="mt-2 text-xs text-gray-400">ยังไม่ได้ชั่งก็ข้ามได้ หมอใส่เพิ่มทีหลังในเวชระเบียนได้</p>
            </div>

            <div className="flex gap-2 px-5 py-4 border-t border-gray-100">
              <button
                onClick={() => checkIn(checkingIn)}
                disabled={checkingInBusy}
                className="flex-1 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white text-sm font-medium px-4 py-2.5 rounded-lg"
              >
                {checkingInBusy ? 'กำลังเช็คอิน...' : 'เช็คอิน → เข้าคิว'}
              </button>
              <button onClick={() => setCheckingIn(null)} className="border border-gray-300 text-gray-600 text-sm px-4 py-2.5 rounded-lg">
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
