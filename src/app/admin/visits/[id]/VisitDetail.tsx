'use client'

import { useState } from 'react'
import Link from '@/components/ProgressLink'
import { useProgress } from '@/lib/use-progress'
import { createClient } from '@/lib/supabase/client'
import { ArrowLeft, CalendarPlus, Check, Eye, Plus, Printer, Save, Send, Stethoscope, Syringe, Trash2, X, Tag, UserCheck } from 'lucide-react'
import toast from 'react-hot-toast'
import { SPECIES_LABELS, VISIT_STATUS_LABELS, type ClinicDocument, type Diagnosis, type PetVaccination, type Vaccine, type Visit, type VisitAttachment, type VisitItem } from '@/lib/types'
import { petAge } from '@/lib/pets'
import PetAlert from '@/components/PetAlert'
import { canCancelVisit, isClinicOnly, isVaccine, isVolumeDosed, billedMl } from '@/lib/clinic'
import { computeNextDue } from '@/lib/vaccines'
import {
  FREQUENCY_OPTIONS, FOOD_OPTIONS, suggestedQuantity, sigText, labelName, labelIndication,
  TIME_SLOTS, defaultTimes, parseTimes, dosesPerDay, drugForm, isExternal, SITE_OPTIONS, type TimeSlot,
} from '@/lib/sig'
import DiagnosisSelect from '@/components/DiagnosisSelect'
import AppointmentSlotPicker from '@/components/AppointmentSlotPicker'
import { visitSummaryText, type DiagnosisLink } from '@/lib/diagnoses'
import VaccineSection from '@/app/admin/pets/[id]/VaccineSection'
import VisitAttachments from './VisitAttachments'
import MoveVisitButton from './MoveVisitButton'
import ClinicDocsSection from '@/components/ClinicDocsSection'
import { confirmDialog } from '@/lib/confirm'
import { canExamine } from '@/lib/roles'

interface DispensableProduct {
  id: string
  name: string
  unit: string
  price: number
  is_service: boolean
  clinic_only: boolean | null
  is_vaccine: boolean | null
  booster_type: string | null
  booster_interval_days: number | null
  categories?: { name: string; clinic_only: boolean; is_vaccine?: boolean | null } | null
  product_lots?: { quantity: number }[]
}

interface HistoryEntry {
  id: string
  visit_number: string
  visit_date: string
  diagnosis: string | null
  treatment: string | null
  weight?: number | null
  healthy?: boolean | null
  visit_diagnoses?: DiagnosisLink[] | null
}

// เศษเม็ดที่ใช้บ่อย — แยกจากจำนวนเต็ม หมอจะได้ผสมเองได้ทุกแบบ (1 เม็ดครึ่ง = 1 + ½)
const FRACTIONS: { value: number; label: string }[] = [
  { value: 0, label: 'ไม่มีเศษ' },
  { value: 0.25, label: '¼' },
  { value: 1 / 3, label: '⅓' },
  { value: 0.5, label: '½' },
  { value: 2 / 3, label: '⅔' },
  { value: 0.75, label: '¾' },
]

const wholeOf = (dose: number | null) => (dose == null ? '' : String(Math.floor(dose + 1e-9)))
const fracOf = (dose: number | null) => {
  if (dose == null) return 0
  const rest = dose - Math.floor(dose + 1e-9)
  return FRACTIONS.find((f) => f.value > 0 && Math.abs(f.value - rest) < 0.02)?.value ?? 0
}

const fieldClass = 'border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500'
const inputClass = `w-full ${fieldClass}`
const labelClass = 'block text-xs font-medium text-gray-600 mb-1'

export default function VisitDetail({
  visit,
  products,
  history,
  previousWeight,
  userId,
  role,
  vaccinations,
  vaccines,
  vaccineGraceDays,
  diagnosisCatalog,
  attachments,
  docs,
}: {
  visit: Visit
  products: DispensableProduct[]
  history: HistoryEntry[]
  previousWeight: { weight: number; date: string } | null
  userId: string
  role: string
  vaccinations: PetVaccination[]
  vaccines: Vaccine[]
  /** เลยกำหนดเกินกี่วันแล้วเลิกขึ้นแถบเตือนวัคซีน (ค่าจากหน้าแจ้งเตือน) */
  vaccineGraceDays: number
  /** ชื่อโรคทั้งหมดในระบบ — ให้เลือก/ค้นหาในช่อง Assessment */
  diagnosisCatalog: Diagnosis[]
  /** รูปแนบของใบนี้ (มี signed URL มาแล้วจากฝั่ง server) */
  attachments: VisitAttachment[]
  /** เอกสารคลินิกที่เคยออกให้สัตว์ตัวนี้ (ใบส่งตัว/ใบยินยอม/ใบรับรอง) — ใหม่→เก่า */
  docs: ClinicDocument[]
}) {
  const { refresh, push } = useProgress()
  const [saving, setSaving] = useState(false)
  // เพิ่มรายการแล้วต้องรอ refresh ซึ่งกินเวลาเป็นวินาที ระหว่างนั้นหน้ายังไม่ขยับ
  // หมอกดซ้ำเพราะนึกว่าไม่ติด → ได้รายการเบิ้ล ระหว่างนี้จึงปิดปุ่มกับช่องค้นหาไว้
  const [adding, setAdding] = useState(false)
  const [makingAppt, setMakingAppt] = useState(false)
  // เวลานัดติดตาม — ไม่ได้เก็บลง visit (follow_up_date เป็น DATE) ใช้ตอนสร้าง appointment เท่านั้น
  // เริ่มที่ว่าง ไม่มีค่าตั้งต้น — ต้องกดเลือกช่องเองก่อนถึงตั้งนัดได้ กันนัดหลุดไปเวลาที่ไม่ได้ตั้งใจ
  const [followUpTime, setFollowUpTime] = useState('')
  // เพิ่มทุกครั้งที่ตั้งนัดสำเร็จ ให้ช่องเวลาโหลดจำนวนนัดใหม่
  const [apptReload, setApptReload] = useState(0)
  // นัดติดตามล่าสุดที่เพิ่งตั้งจากหน้านี้ — โชว์ปุ่มพิมพ์ใบนัดต่อได้ทันที
  const [lastApptId, setLastApptId] = useState<string | null>(null)
  const [form, setForm] = useState({
    weight: visit.weight?.toString() ?? '',
    temperature: visit.temperature?.toString() ?? '',
    heart_rate: visit.heart_rate?.toString() ?? '',
    resp_rate: visit.resp_rate?.toString() ?? '',
    symptoms: visit.symptoms ?? '',
    history_taking: visit.history_taking ?? '',
    physical_exam: visit.physical_exam ?? '',
    diagnosis: visit.diagnosis ?? '',
    healthy: visit.healthy ?? false,
    treatment: visit.treatment ?? '',
    client_education: visit.client_education ?? '',
    notes: visit.notes ?? '',
    follow_up_date: visit.follow_up_date ?? '',
  })
  // ชื่อโรคที่ติดครั้งนี้ — เก็บเป็น state แล้วเขียน visit_diagnoses ตอนกดบันทึกพร้อมฟอร์ม (เหมือนช่องอื่น)
  const [picked, setPicked] = useState<Diagnosis[]>(
    (visit.visit_diagnoses ?? []).map((vd) => vd.diagnoses).filter((d): d is Diagnosis => !!d)
  )
  // ช่องเพิ่มรายการ แยกกัน: Service Fee (บริการ/หัตถการ) กับ Prescription (ยา)
  const [serviceQuery, setServiceQuery] = useState('')
  const [rxQuery, setRxQuery] = useState('')

  const pet = visit.pets
  const items = visit.visit_items ?? []

  // สิทธิ์แก้ไข:
  // - แคชเชียร์: ดูอย่างเดียว
  // - หมอ/แอดมิน: แก้ได้ ยกเว้นใบที่ "หมอคนอื่นกำลังตรวจ" (status=open + เจ้าของเป็นคนอื่น) และใบที่ยกเลิก
  // - ตรวจเสร็จแล้ว (pending_payment/paid): หมอคนไหนก็แก้บันทึกได้
  const examinedByOther = visit.status === 'open' && !!visit.vet_id && visit.vet_id !== userId
  const canEdit = canExamine(role) && visit.status !== 'cancelled' && !examinedByOther
  const readOnly = !canEdit
  const canCancel = canCancelVisit(visit, { userId, canExamine: canExamine(role) })

  // ส่งไปเก็บเงินแล้วห้ามแก้รายการยา (ตะกร้าฝั่งแคชเชียร์อ่านจากตรงนี้) + ต้องมีสิทธิ์แก้
  const itemsLocked = readOnly || (visit.status !== 'open' && visit.status !== 'waiting')
  const total = items.reduce((sum, i) => sum + i.unit_price * i.quantity, 0)

  function set(key: keyof typeof form, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  const numberOrNull = (value: string) => (value.trim() === '' ? null : Number(value))

  // เขียนส่วนต่างของชื่อโรค — upsert ให้กดบันทึกซ้ำได้โดยไม่ชน unique (visit_id, diagnosis_id)
  async function saveDiagnoses() {
    const supabase = createClient()
    const nextIds = picked.map((d) => d.id)
    const prevIds = (visit.visit_diagnoses ?? []).map((vd) => vd.diagnosis_id)
    const removed = prevIds.filter((id) => !nextIds.includes(id))

    if (nextIds.length > 0) {
      const { error } = await supabase
        .from('visit_diagnoses')
        .upsert(nextIds.map((diagnosis_id) => ({ visit_id: visit.id, diagnosis_id })),
          { onConflict: 'visit_id,diagnosis_id', ignoreDuplicates: true })
      if (error) return error
    }
    if (removed.length > 0) {
      const { error } = await supabase.from('visit_diagnoses').delete().eq('visit_id', visit.id).in('diagnosis_id', removed)
      if (error) return error
    }
    return null
  }

  async function saveVisit(silent = false) {
    setSaving(true)
    const supabase = createClient()
    const { error } = await supabase
      .from('visits')
      .update({
        weight: numberOrNull(form.weight),
        temperature: numberOrNull(form.temperature),
        heart_rate: numberOrNull(form.heart_rate),
        resp_rate: numberOrNull(form.resp_rate),
        symptoms: form.symptoms.trim() || null,
        history_taking: form.history_taking.trim() || null,
        physical_exam: form.physical_exam.trim() || null,
        diagnosis: form.diagnosis.trim() || null,
        healthy: form.healthy,
        treatment: form.treatment.trim() || null,
        client_education: form.client_education.trim() || null,
        notes: form.notes.trim() || null,
        follow_up_date: form.follow_up_date || null,
      })
      .eq('id', visit.id)

    const diagError = error ? null : await saveDiagnoses()
    setSaving(false)

    if (error || diagError) {
      toast.error('บันทึกไม่สำเร็จ')
      return false
    }
    if (!silent) {
      toast.success('บันทึกแล้ว')
      refresh()
    }
    return true
  }

  async function addItem(product: DispensableProduct) {
    if (adding) return
    setAdding(true)
    // ปิดรายการที่เลือกทิ้งทันที ไม่ต้องรอ insert เสร็จ — หมอจะได้เห็นว่ากดติดแล้ว
    setServiceQuery('')
    setRxQuery('')
    try {
      await insertItem(product)
    } finally {
      setAdding(false)
    }
  }

  async function insertItem(product: DispensableProduct) {
    const supabase = createClient()
    const { error } = await supabase.from('visit_items').insert({
      visit_id: visit.id,
      product_id: product.id,
      quantity: 1,
      unit_price: product.price,
    })
    if (error) {
      toast.error('เพิ่มรายการไม่สำเร็จ')
      return
    }

    // วัคซีน → ขึ้นประวัติให้เลยตอนเลือก จะได้ตั้งวันนัดต่อได้ทันทีโดยไม่ต้องรอส่งเก็บเงิน
    if (isVaccine(product)) {
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
      const { data: dup } = await supabase
        .from('pet_vaccinations')
        .select('id')
        .eq('visit_id', visit.id)
        .eq('product_id', product.id)
        .maybeSingle()
      if (!dup) {
        const { error: vErr } = await supabase.from('pet_vaccinations').insert({
          pet_id: visit.pet_id,
          vaccine_name: product.name,
          dose_date: today,
          next_due_date: computeNextDue(today, product.booster_type, product.booster_interval_days),
          vet_id: visit.vet_id,
          visit_id: visit.id,
          product_id: product.id,
          created_by: userId,
        })
        if (vErr) toast.error('ลงประวัติวัคซีนไม่สำเร็จ: ' + vErr.message)
        else toast.success('ลงประวัติวัคซีนให้แล้ว — ตั้งวันนัดได้ที่หัวข้อวัคซีนด้านล่าง')
      }
    }

    refresh()
  }

  async function updateItem(
    item: VisitItem,
    patch: Partial<Pick<VisitItem, 'quantity' | 'unit_price' | 'dosage' | 'dose_amount' | 'dose_ml' | 'frequency' | 'frequency_hours' | 'food_timing' | 'duration_days' | 'dose_times' | 'site'>>
  ) {
    const supabase = createClient()
    const { error } = await supabase.from('visit_items').update(patch).eq('id', item.id)
    if (error) {
      toast.error('แก้ไขรายการไม่สำเร็จ')
      return
    }
    refresh()
  }

  // รูปแบบยา — ดูจากหน่วยขาย ยกเว้นยาหยอดตา/หูที่ตั้งไว้ที่สินค้า (ขายเป็นขวดเหมือนยาน้ำ)
  const formOf = (item: VisitItem) => drugForm(item.products?.unit, item.products?.drug_form)

  // ครั้งละเท่าไร = จำนวนเต็ม + เศษ (0 ทั้งคู่ = ยังไม่ได้กรอก)
  function setDose(item: VisitItem, whole: number, frac: number) {
    const dose = whole + frac
    if (dose === (item.dose_amount ?? 0)) return
    updateSig(item, { dose_amount: dose > 0 ? dose : null })
  }

  // เวลาที่เลือกไว้ ถ้ายังไม่เคยแตะ ใช้ค่าเริ่มต้นตามความถี่ (เหมือนที่ฉลากเคยพิมพ์มาก่อน)
  const timesOf = (item: VisitItem): TimeSlot[] => {
    const saved = parseTimes(item.dose_times)
    return saved.length > 0 ? saved : defaultTimes(item.frequency)
  }

  function toggleTime(item: VisitItem, slot: TimeSlot) {
    const perDay = dosesPerDay(item.frequency, item.frequency_hours)
    const current = timesOf(item)
    let next = current.includes(slot) ? current.filter((t) => t !== slot) : [...current, slot]
    // เลือกได้ไม่เกินจำนวนครั้งต่อวัน — เกินเมื่อไหร่ตัวที่เลือกไว้ก่อนสุดหลุดออก
    if (perDay && next.length > perDay) next = next.slice(next.length - perDay)
    // เรียงตามลำดับเวลาจริงเสมอ ฉลากจะได้ไม่อ่านว่า "เย็น-เช้า"
    const ordered = TIME_SLOTS.filter((t) => next.includes(t.value)).map((t) => t.value)
    updateItem(item, { dose_times: ordered.length > 0 ? ordered.join(',') : null })
  }

  // แก้วิธีใช้แล้วคำนวณจำนวนยาให้ใหม่ในคำสั่งเดียว — หมอแก้จำนวนทับทีหลังได้ (เช่นอยากจ่ายเผื่อ)
  async function updateSig(
    item: VisitItem,
    patch: Partial<Pick<VisitItem, 'dose_amount' | 'frequency' | 'frequency_hours' | 'food_timing' | 'duration_days' | 'site'>>
  ) {
    const next = { ...item, ...patch }
    // คำนวณจำนวนให้เฉพาะยาเม็ด/แคปซูล — ยาน้ำนับเป็นขวด ยาทานับเป็นหลอด
    // เอา ml ต่อครั้งไปคูณวันแล้วใส่เป็นจำนวนขวดไม่ได้
    const auto = formOf(item) === 'solid'
    const qty = auto
      ? suggestedQuantity(next.dose_amount, next.frequency, next.frequency_hours, next.duration_days)
      : null
    await updateItem(item, qty && qty !== item.quantity ? { ...patch, quantity: qty } : patch)
  }

  async function removeItem(item: VisitItem) {
    const supabase = createClient()
    const { error } = await supabase.from('visit_items').delete().eq('id', item.id)
    if (error) {
      toast.error('ลบรายการไม่สำเร็จ')
      return
    }
    // ถอนประวัติวัคซีนที่ลงอัตโนมัติจากใบนี้ออกด้วย ไม่งั้นค้างทั้งที่ไม่ได้ฉีด
    if (item.products && isVaccine(item.products as never)) {
      await supabase
        .from('pet_vaccinations')
        .delete()
        .eq('visit_id', visit.id)
        .eq('product_id', item.product_id)
    }
    refresh()
  }

  // ลงประวัติวัคซีนอัตโนมัติสำหรับรายการที่เป็นวัคซีน (กันซ้ำด้วย visit_id + product_id)
  async function logVaccineItems(supabase: ReturnType<typeof createClient>) {
    const vaccineItems = items.filter((i) => i.products && isVaccine(i.products as never))
    if (vaccineItems.length === 0) return
    const { data: existing } = await supabase
      .from('pet_vaccinations')
      .select('product_id')
      .eq('visit_id', visit.id)
      .not('product_id', 'is', null)
    const already = new Set((existing ?? []).map((e) => e.product_id))
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
    const rows = vaccineItems
      .filter((i) => !already.has(i.product_id))
      .map((i) => {
        const p = i.products as { name: string; booster_type?: string | null; booster_interval_days?: number | null }
        return {
          pet_id: visit.pet_id,
          vaccine_name: p.name,
          dose_date: today,
          next_due_date: computeNextDue(today, p.booster_type ?? null, p.booster_interval_days ?? null),
          vet_id: visit.vet_id,
          visit_id: visit.id,
          product_id: i.product_id,
          created_by: userId,
        }
      })
    if (rows.length > 0) await supabase.from('pet_vaccinations').insert(rows)
  }

  // ส่งเข้าคิวเก็บเงิน — แคชเชียร์จะเห็นที่หน้าขายแล้วกดดึงเข้าตะกร้า
  async function sendToPayment() {
    if (items.length === 0) {
      toast.error('ยังไม่มีรายการยา/ค่าบริการให้เก็บเงิน')
      return
    }
    if (!await saveVisit(true)) return

    const supabase = createClient()
    await logVaccineItems(supabase)

    const { error } = await supabase
      .from('visits')
      .update({ status: 'pending_payment' })
      .eq('id', visit.id)

    if (error) {
      toast.error('ส่งไปเก็บเงินไม่สำเร็จ')
      return
    }
    toast.success('ส่งไปเก็บเงินแล้ว — แคชเชียร์จะเห็นที่หน้าขาย')
    refresh()
  }

  // จบการรักษาโดยไม่คิดเงิน — เคสที่ไม่มีค่าใช้จ่าย (เช่น ตรวจติดตามอาการ)
  // ปิดใบเลยไม่ต้องส่งแคชเชียร์ (mark เป็น paid, ไม่มี transaction)
  async function finishNoCharge() {
    if (total > 0) {
      toast.error('มีรายการที่ต้องเก็บเงิน — ใช้ปุ่มส่งไปเก็บเงินแทน')
      return
    }
    if (!(await confirmDialog({ message: 'จบการรักษาโดยไม่คิดเงิน?\nใบนี้จะปิดเลยโดยไม่ส่งไปเก็บเงิน' })).confirmed) return
    if (!await saveVisit(true)) return

    const supabase = createClient()
    await logVaccineItems(supabase)

    const { error } = await supabase
      .from('visits')
      .update({ status: 'paid' })
      .eq('id', visit.id)

    if (error) {
      toast.error('จบการรักษาไม่สำเร็จ')
      return
    }
    toast.success('จบการรักษาแล้ว (ไม่คิดเงิน)')
    refresh()
  }

  // สร้างนัดติดตามจากวันที่กรอกไว้ — บันทึกวันติดตามลง visit ด้วยกันเผื่อยังไม่ได้กดบันทึก
  async function createFollowUp() {
    if (!form.follow_up_date || !followUpTime) return
    // ใช้ชื่อโรคที่เลือกอยู่บนหน้าจอ (ยังไม่กดบันทึกก็ได้) ไม่ใช่ค่าที่เคยบันทึกไว้
    const followUpNote = [picked.map((d) => d.name).join(', '), form.diagnosis.trim()].filter(Boolean).join(' — ')
    setMakingAppt(true)
    const supabase = createClient()
    const scheduled_at = new Date(`${form.follow_up_date}T${followUpTime}`).toISOString()
    const { data: created, error } = await supabase.from('appointments').insert({
      pet_id: visit.pet_id,
      customer_id: visit.customer_id,
      vet_id: visit.vet_id,
      scheduled_at,
      type: 'follow_up',
      notes: followUpNote ? `ติดตามอาการ: ${followUpNote}` : null,
      visit_id: visit.id,
      created_by: userId,
    }).select('id').maybeSingle()
    await supabase.from('visits').update({ follow_up_date: form.follow_up_date }).eq('id', visit.id)
    setMakingAppt(false)
    if (error) {
      toast.error('สร้างนัดไม่สำเร็จ')
      return
    }

    // แจ้งเจ้าของทาง Telegram — ล้มเหลวก็ไม่เป็นไร นัดบันทึกไปแล้ว
    if (created) {
      setLastApptId(created.id)
      fetch('/api/notify/appointment-created', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId: created.id }),
      }).catch(() => {})
    }

    toast.success(`สร้างนัดติดตาม ${followUpTime} น. แล้ว — ดูได้ที่เมนูนัดหมาย`)
    // ล้างเวลาที่เลือก กันกดซ้ำได้นัดเบิ้ล (ช่องเวลาไม่กันนัดซ้ำให้ เพราะเวลาเดียวนัดได้หลายตัว)
    setFollowUpTime('')
    setApptReload((n) => n + 1)
    refresh()
  }

  // หมอเรียกตรวจจากคิว (เคสที่แคชเชียร์ลงทะเบียนไว้ให้)
  // คนกดเริ่มตรวจ = หมอผู้ตรวจเสมอ — ใบที่เช็คอินจากนัดติดชื่อหมอที่ตั้งนัดมา
  // ถ้าเก็บชื่อเดิมไว้ หมออีกคนที่มาฉีดแทนจะโดนล็อกดูอย่างเดียวทั้งใบ
  async function startExam() {
    const supabase = createClient()
    const { error } = await supabase
      .from('visits')
      .update({ status: 'open', vet_id: userId })
      .eq('id', visit.id)
    if (error) {
      toast.error('เริ่มตรวจไม่สำเร็จ')
      return
    }
    refresh()
  }

  // รับเคสต่อจากหมอที่เปิดใบไว้ — หมออีกคนมาฉีด/ตรวจแทน
  async function takeOver() {
    if (!(await confirmDialog({
      message: `รับเคสนี้ต่อจาก ${visit.vet?.name ?? 'สัตวแพทย์อีกท่าน'}?\nชื่อผู้ตรวจในเวชระเบียนใบนี้จะเปลี่ยนเป็นคุณ`,
    })).confirmed) return
    const supabase = createClient()
    const { error } = await supabase.from('visits').update({ vet_id: userId }).eq('id', visit.id).eq('status', 'open')
    if (error) {
      toast.error('รับเคสไม่สำเร็จ')
      return
    }
    toast.success('รับเคสแล้ว — แก้ไขได้เลย')
    refresh()
  }

  // ยกเลิกเวชระเบียนที่เปิดผิด — เก็บ record ไว้แต่ mark เป็นยกเลิก (ใครยกเลิกได้บ้างดู canCancelVisit)
  async function cancelVisit() {
    const warning = visit.status === 'pending_payment'
      ? '\nใบนี้ส่งไปเก็บเงินแล้ว — ยกเลิกแล้วจะหายจากคิวหน้าขายทันที'
      : ''
    if (!(await confirmDialog({
      message: `ยกเลิกเวชระเบียนใบนี้?\nใช้กรณีเปิดผิดตัว/ผิดคน — จะหลุดจากคิวและไม่นับเป็นการรักษา${warning}`,
    })).confirmed) return
    const supabase = createClient()
    const { error } = await supabase.from('visits').update({ status: 'cancelled' }).eq('id', visit.id)
    if (error) {
      toast.error('ยกเลิกไม่สำเร็จ')
      return
    }
    toast.success('ยกเลิกเวชระเบียนแล้ว')
    push('/admin/visits')
  }

  async function backToOpen() {
    const supabase = createClient()
    const { error } = await supabase.from('visits').update({ status: 'open' }).eq('id', visit.id)
    if (error) {
      toast.error('ดึงกลับไม่สำเร็จ')
      return
    }
    toast.success('ดึงกลับมาแก้ไขแล้ว')
    refresh()
  }

  const weightDiff = previousWeight && form.weight.trim() !== ''
    ? Number(form.weight) - previousWeight.weight
    : null

  const stockOf = (p: DispensableProduct) =>
    p.is_service ? null : (p.product_lots ?? []).reduce((s, l) => s + l.quantity, 0)

  // ค้นหาแยกตามชนิด: บริการ (is_service) กับ ยา (ไม่ใช่บริการ)
  // ช่องยาเอาเฉพาะของคลินิก — อาหาร/ของใช้เพ็ทช็อปมีเป็นพันรายการ ไม่ควรโผล่ตอนสั่งจ่ายยา
  // อยากให้ตัวไหนสั่งจ่ายได้ (เช่น อาหารสูตรเฉพาะโรค) ให้ติ๊ก "ของคลินิก" ที่สินค้าตัวนั้น
  const matchProducts = (query: string, wantService: boolean) => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return products
      .filter((p) => p.is_service === wantService && (wantService || isClinicOnly(p)) && p.name.toLowerCase().includes(q))
      .slice(0, 8)
  }
  const serviceMatches = matchProducts(serviceQuery, true)
  const rxMatches = matchProducts(rxQuery, false)

  // แยกรายการที่จ่ายแล้วออกเป็น 2 กลุ่ม
  const serviceItems = items.filter((i) => i.products?.is_service)
  const rxItems = items.filter((i) => !i.products?.is_service)

  // ช่องค้นหา + dropdown เพิ่มรายการ (ใช้ร่วมกันทั้ง Service Fee และ Prescription)
  const renderAddBox = (
    query: string,
    setQuery: (v: string) => void,
    matches: DispensableProduct[],
    placeholder: string,
    showClinicBadge = true,
  ) => (
    <div className="relative mb-3">
      <div className="flex items-center gap-2">
        <Plus size={15} className="text-gray-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={adding ? 'กำลังเพิ่มรายการ...' : placeholder}
          disabled={adding}
          className={inputClass}
        />
      </div>
      {matches.length > 0 && (
        <div className="absolute z-10 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg overflow-hidden">
          {matches.map((p) => {
            const stock = stockOf(p)
            return (
              <button
                key={p.id}
                onClick={() => addItem(p)}
                disabled={adding}
                className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50 flex items-center justify-between gap-2 disabled:opacity-40"
              >
                <span>
                  {p.name}
                  {showClinicBadge && isClinicOnly(p) && <span className="ml-1.5 text-xs text-amber-600">ของคลินิก</span>}
                </span>
                <span className="text-xs text-gray-400 shrink-0">
                  ฿{p.price.toLocaleString('th-TH')} {stock !== null && `· เหลือ ${stock}`}
                </span>
              </button>
            )
          })}
        </div>
      )}
      {query.trim() && matches.length === 0 && (
        <p className="text-xs text-gray-400 mt-1">ไม่พบสินค้า</p>
      )}
    </div>
  )

  const sigInput = 'border border-gray-200 rounded px-1.5 py-1 text-xs disabled:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500'

  // ตารางรายการ — showDosage=true สำหรับยา (มีช่องวิธีใช้), false สำหรับค่าบริการ
  const renderItemsTable = (list: VisitItem[], showDosage: boolean, emptyText: string) => {
    const colCount = showDosage ? 6 : 5
    return (
      <table className="w-full">
        <thead className="border-b border-gray-100">
          <tr>
            <th className="text-left text-xs font-medium text-gray-500 py-2">Item</th>
            {showDosage && <th className="text-left text-xs font-medium text-gray-500 py-2 w-56">Dosage / Sig</th>}
            <th className="text-center text-xs font-medium text-gray-500 py-2 w-20">Qty</th>
            <th className="text-right text-xs font-medium text-gray-500 py-2 w-24">Price</th>
            <th className="text-right text-xs font-medium text-gray-500 py-2 w-24">Total</th>
            <th className="w-8"></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-50">
          {list.map((item) => (
            <tr key={item.id}>
              <td className="py-2 text-sm text-gray-900">{item.products?.name ?? 'สินค้าถูกลบแล้ว'}</td>
              {/* วัคซีนฉีดครั้งเดียวจบ ไม่มีขนาด/ความถี่/ก่อน-หลังอาหาร ไม่ต้องมีช่องให้กรอก */}
              {showDosage && item.products && isVaccine(item.products as never) ? (
                <td className="py-2 text-xs text-gray-400">วัคซีน — ไม่ต้องระบุวิธีใช้</td>
              ) : showDosage && item.products && isVolumeDosed(item.products) ? (
                /* ยาฉีด: ฉีดเป็นเศษ ml ได้ แต่บิลคิดเป็น ml เต็ม ปัดขึ้น ขั้นต่ำ 1 ml */
                <td className="py-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-gray-500">ฉีดจริง</span>
                    <input
                      type="number" step="0.01" min="0.01"
                      defaultValue={item.dose_ml ?? ''}
                      disabled={itemsLocked}
                      onBlur={(e) => {
                        const v = e.target.value ? parseFloat(e.target.value) : null
                        if (v === (item.dose_ml ?? null)) return
                        if (v === null) { updateItem(item, { dose_ml: null }); return }
                        if (!(v > 0)) return
                        updateItem(item, { dose_ml: v, quantity: billedMl(v) })
                      }}
                      placeholder="0.00"
                      className={`${sigInput} w-20 text-right`}
                      title="ปริมาณที่ฉีดจริง"
                    />
                    <span className="text-xs text-gray-400">ml</span>
                    {item.dose_ml != null && (
                      <span className="text-xs text-emerald-700">
                        → คิดเงิน {billedMl(item.dose_ml)} ml
                        {billedMl(item.dose_ml) !== item.dose_ml && ' (ปัดขึ้น)'}
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    defaultValue={item.dosage ?? ''}
                    disabled={itemsLocked}
                    onBlur={(e) => {
                      const value = e.target.value.trim() || null
                      if (value !== (item.dosage ?? null)) updateItem(item, { dosage: value })
                    }}
                    placeholder="หมายเหตุ เช่น ฉีดเข้ากล้าม"
                    className="w-full mt-1 border border-gray-200 rounded px-2 py-1 text-xs disabled:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </td>
              ) : showDosage ? (
                <td className="py-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {/* ยาเม็ด: จำนวนเต็ม + เศษ แยกช่อง · ยาน้ำ: ใส่ ml มีทศนิยมได้ · ยาทา: ไม่มีขนาด
                        ยาหยอดตา/หู: ข้างไหน + ครั้งละกี่หยด */}
                    {(formOf(item) === 'eye' || formOf(item) === 'ear') && (
                      <>
                        <select
                          value={item.site ?? ''}
                          disabled={itemsLocked}
                          onChange={(e) => updateSig(item, { site: (e.target.value || null) as VisitItem['site'] })}
                          className={sigInput}
                          title={formOf(item) === 'eye' ? 'หยอดตาข้างไหน' : 'หยอดหูข้างไหน'}
                        >
                          <option value="">{formOf(item) === 'eye' ? 'ตาข้างไหน…' : 'หูข้างไหน…'}</option>
                          {SITE_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>{formOf(item) === 'eye' ? o.eye : o.ear}</option>
                          ))}
                        </select>
                        <span className="text-xs text-gray-400">ครั้งละ</span>
                        <input
                          key={`drops-${item.id}-${item.dose_amount ?? ''}`}
                          type="number" min={1} step={1}
                          defaultValue={item.dose_amount ?? ''}
                          disabled={itemsLocked}
                          onBlur={(e) => {
                            const v = e.target.value === '' ? null : Math.max(0, parseInt(e.target.value, 10) || 0)
                            if (v === (item.dose_amount ?? null)) return
                            updateSig(item, { dose_amount: v && v > 0 ? v : null })
                          }}
                          placeholder="0"
                          className={`${sigInput} w-14 text-right`}
                          title="กี่หยดต่อครั้ง"
                        />
                        <span className="text-xs text-gray-400">หยด</span>
                      </>
                    )}
                    {formOf(item) === 'solid' && (
                      <>
                        <span className="text-xs text-gray-400">ครั้งละ</span>
                        <input
                          // ค่าเปลี่ยนจากช่องเศษด้วย ต้องสร้าง input ใหม่ ไม่งั้นเลขในช่องค้างของเก่า
                          key={`whole-${item.id}-${item.dose_amount ?? ''}`}
                          type="number" min={0} step={1}
                          defaultValue={wholeOf(item.dose_amount)}
                          disabled={itemsLocked}
                          onBlur={(e) => {
                            const whole = e.target.value === '' ? 0 : Math.max(0, parseInt(e.target.value, 10) || 0)
                            setDose(item, whole, fracOf(item.dose_amount))
                          }}
                          placeholder="0"
                          className={`${sigInput} w-14 text-right`}
                          title="จำนวนเต็มต่อครั้ง"
                        />
                        <select
                          value={String(fracOf(item.dose_amount))}
                          disabled={itemsLocked}
                          onChange={(e) => setDose(item, Number(wholeOf(item.dose_amount) || 0), Number(e.target.value))}
                          className={sigInput}
                          title="เศษต่อครั้ง"
                        >
                          {FRACTIONS.map((f) => (
                            <option key={f.value} value={String(f.value)}>{f.label}</option>
                          ))}
                        </select>
                        <span className="text-xs text-gray-400">{item.products?.unit ?? ''}</span>
                      </>
                    )}
                    {formOf(item) === 'liquid' && (
                      <>
                        <span className="text-xs text-gray-400">ครั้งละ</span>
                        <input
                          key={`ml-${item.id}-${item.dose_amount ?? ''}`}
                          type="number" min={0} step="0.01"
                          defaultValue={item.dose_amount ?? ''}
                          disabled={itemsLocked}
                          onBlur={(e) => {
                            const v = e.target.value === '' ? null : parseFloat(e.target.value)
                            if (v === (item.dose_amount ?? null)) return
                            updateSig(item, { dose_amount: v != null && v > 0 ? v : null })
                          }}
                          placeholder="0.00"
                          className={`${sigInput} w-20 text-right`}
                          title="ปริมาณต่อครั้ง (ml)"
                        />
                        <span className="text-xs text-gray-400">ml</span>
                      </>
                    )}

                    <select
                      value={item.frequency ?? ''}
                      disabled={itemsLocked}
                      onChange={(e) => updateSig(item, { frequency: (e.target.value || null) as VisitItem['frequency'] })}
                      className={sigInput}
                      title="ความถี่"
                    >
                      <option value="">ความถี่…</option>
                      {FREQUENCY_OPTIONS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                    </select>

                    {item.frequency === 'q_h' && (
                      <input
                        type="number" min={1} max={24}
                        defaultValue={item.frequency_hours ?? ''}
                        disabled={itemsLocked}
                        onBlur={(e) => {
                          const v = e.target.value ? parseInt(e.target.value, 10) : null
                          if (v !== (item.frequency_hours ?? null)) updateSig(item, { frequency_hours: v })
                        }}
                        placeholder="ชม."
                        className={`${sigInput} w-16`}
                        title="ทุกๆ กี่ชั่วโมง"
                      />
                    )}

                    <select
                      value={item.food_timing ?? ''}
                      disabled={itemsLocked}
                      onChange={(e) => updateSig(item, { food_timing: (e.target.value || null) as VisitItem['food_timing'] })}
                      className={`${sigInput} ${isExternal(formOf(item)) ? 'hidden' : ''}`}
                      title="ก่อน/หลัง/พร้อมอาหาร"
                    >
                      <option value="">อาหาร…</option>
                      {FOOD_OPTIONS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                    </select>

                    <input
                      type="number" min={1}
                      defaultValue={item.duration_days ?? ''}
                      disabled={itemsLocked}
                      onBlur={(e) => {
                        const v = e.target.value ? parseInt(e.target.value, 10) : null
                        if (v !== (item.duration_days ?? null)) updateSig(item, { duration_days: v })
                      }}
                      placeholder="กี่วัน"
                      className={`${sigInput} w-20`}
                      title="จ่ายกี่วัน"
                    />
                  </div>

                  {/* เวลาให้ยา — เดิมระบบเดาให้ตายตัว วันละครั้งเป็น "เช้า" เสมอ แก้ไม่ได้ */}
                  {item.frequency && item.frequency !== 'prn' && item.frequency !== 'q_h' && (
                    <div className="flex flex-wrap items-center gap-1 mt-1">
                      {TIME_SLOTS.map((slot) => {
                        const picked = timesOf(item).includes(slot.value)
                        return (
                          <button
                            key={slot.value}
                            type="button"
                            disabled={itemsLocked}
                            onClick={() => toggleTime(item, slot.value)}
                            className={`rounded-full border px-2 py-0.5 text-xs transition-colors disabled:opacity-50 ${
                              picked
                                ? 'border-blue-500 bg-blue-50 text-blue-700 font-medium'
                                : 'border-gray-200 text-gray-500 hover:border-gray-300'
                            }`}
                          >
                            {slot.th}
                          </button>
                        )
                      })}
                    </div>
                  )}

                  <input
                    type="text"
                    defaultValue={item.dosage ?? ''}
                    disabled={itemsLocked}
                    onBlur={(e) => {
                      const value = e.target.value.trim() || null
                      if (value !== (item.dosage ?? null)) updateItem(item, { dosage: value })
                    }}
                    placeholder="หมายเหตุเพิ่มเติม (ถ้ามี) เช่น เขย่าขวดก่อนใช้"
                    className="w-full mt-1 border border-gray-200 rounded px-2 py-1 text-xs disabled:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />

                  {/* ข้อความที่จะไปขึ้นบนฉลากจริง — หมอเห็นเลยว่าเจ้าของจะอ่านว่าอะไร */}
                  {(item.dose_amount != null || isExternal(formOf(item))) && item.frequency && (
                    <div className="mt-1 text-xs text-emerald-700">
                      <p>
                        ฉลาก: <b>{item.products ? labelName(item.products) : ''}</b>
                        {item.products?.brand ? ` (${item.products.brand})` : ''}
                        {' — '}
                        {sigText({
                          dose_amount: item.dose_amount,
                          frequency: item.frequency,
                          frequency_hours: item.frequency_hours,
                          food_timing: item.food_timing,
                          duration_days: item.duration_days,
                          dose_times: item.dose_times,
                          unit: item.products?.unit ?? '',
                          drug_form: item.products?.drug_form,
                          site: item.site,
                          note: item.dosage,
                        })}
                      </p>
                      {item.products && labelIndication(item.products) && (
                        <p className="text-gray-400">สรรพคุณ: {labelIndication(item.products)}</p>
                      )}
                    </div>
                  )}
                </td>
              ) : null}
              <td className="py-2">
                <input
                  // ช่องนี้ไม่ได้ผูกค่ากับ state (ใช้ defaultValue) พอจำนวนถูกคำนวณใหม่จากวิธีใช้ยา
                  // หรือจากปริมาณที่ฉีดจริง ตัวเลขในช่องจะค้างของเก่าไว้ ทั้งที่ยอดเงินคิดจากค่าใหม่แล้ว
                  // — แล้วพอหมอไปคลิกช่องนี้ onBlur จะเอาเลขเก่าที่ค้างอยู่ไปเขียนทับของจริง
                  // ใส่ key ให้ React สร้าง input ใหม่ทุกครั้งที่จำนวนเปลี่ยน ตัวเลขจะตรงเสมอ
                  key={`qty-${item.id}-${item.quantity}`}
                  type="number"
                  min="1"
                  defaultValue={item.quantity}
                  disabled={itemsLocked}
                  onBlur={(e) => {
                    const value = parseInt(e.target.value)
                    if (value > 0 && value !== item.quantity) updateItem(item, { quantity: value })
                  }}
                  className="w-full border border-gray-200 rounded px-2 py-1 text-sm text-center disabled:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </td>
              <td className="py-2">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  defaultValue={item.unit_price}
                  disabled={itemsLocked}
                  onBlur={(e) => {
                    const value = parseFloat(e.target.value)
                    if (value >= 0 && value !== item.unit_price) updateItem(item, { unit_price: value })
                  }}
                  className="w-full border border-gray-200 rounded px-2 py-1 text-sm text-right disabled:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </td>
              <td className="py-2 text-sm text-right text-gray-900">
                ฿{(item.unit_price * item.quantity).toLocaleString('th-TH', { minimumFractionDigits: 2 })}
              </td>
              <td className="py-2 text-right">
                {!itemsLocked && (
                  <button onClick={() => removeItem(item)} className="p-1 text-gray-300 hover:text-red-600">
                    <Trash2 size={14} />
                  </button>
                )}
              </td>
            </tr>
          ))}
          {list.length === 0 && (
            <tr>
              <td colSpan={colCount} className="py-6 text-center text-sm text-gray-400">{emptyText}</td>
            </tr>
          )}
        </tbody>
      </table>
    )
  }

  return (
    <div className="max-w-4xl">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <Link href="/admin/visits" className="p-1.5 text-gray-400 hover:text-gray-700 rounded">
            <ArrowLeft size={18} />
          </Link>
          <div>
            <h1 className="text-xl font-bold text-gray-900 font-mono">{visit.visit_number}</h1>
            <p className="text-xs text-gray-500">
              {new Date(visit.visit_date).toLocaleString('th-TH', {
                day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit',
              })} น. · {visit.vet?.name ?? 'ไม่ระบุสัตวแพทย์'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={`/print/visit/${visit.id}`}
            target="_blank"
            className="flex items-center gap-1.5 border border-gray-300 text-gray-600 text-sm px-3 py-2 rounded-lg hover:bg-gray-50"
          >
            <Printer size={15} /> พิมพ์
          </a>
          {items.some((i) => i.products && !i.products.is_service) && (
            <a
              href={`/print/label/${visit.id}`}
              target="_blank"
              className="flex items-center gap-1.5 border border-emerald-300 text-emerald-700 bg-emerald-50 text-sm px-3 py-2 rounded-lg hover:bg-emerald-100"
            >
              <Tag size={15} /> ฉลากยา
            </a>
          )}
          {/* ฉลากแปะแฟ้ม/กรง — ข้อมูลสัตว์กับเจ้าของ ไม่ขึ้นกับรายการยาใน VN นี้ */}
          <a
            href={`/print/pet-label/${visit.pet_id}`}
            target="_blank"
            className="flex items-center gap-1.5 border border-gray-300 text-gray-600 text-sm px-3 py-2 rounded-lg hover:bg-gray-50"
          >
            <Tag size={15} /> ฉลากสัตว์ป่วย
          </a>
          {canEdit && (
            <button
              onClick={() => saveVisit()}
              disabled={saving}
              className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg"
            >
              <Save size={15} /> {saving ? 'บันทึก...' : 'บันทึก'}
            </button>
          )}
        </div>
      </div>

      {/* แถบบอกโหมดดูอย่างเดียว */}
      {readOnly && (
        <div className="flex items-center gap-2 bg-gray-100 border border-gray-200 rounded-lg px-4 py-2.5 mb-4 text-sm text-gray-600">
          <Eye size={16} className="shrink-0" />
          <span className="flex-1">
          {examinedByOther
            ? `${visit.vet?.name ?? 'สัตวแพทย์อีกท่าน'} กำลังตรวจอยู่ — ดูได้อย่างเดียว จนกว่าจะตรวจเสร็จ หรือกดรับเคสต่อ`
            : role === 'cashier'
              ? 'โหมดดูอย่างเดียว — แคชเชียร์ดูเวชระเบียนได้แต่แก้ไขไม่ได้'
              : visit.status === 'cancelled'
                ? 'เวชระเบียนนี้ถูกยกเลิกแล้ว'
                : 'ดูได้อย่างเดียว'}
          </span>
          {examinedByOther && canExamine(role) && (
            <button
              onClick={takeOver}
              className="shrink-0 flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-3 py-1.5 rounded-lg"
            >
              <UserCheck size={15} /> รับเคสต่อ
            </button>
          )}
        </div>
      )}

      {/* ข้อมูลสัตว์ + คำเตือน */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 mb-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-lg font-semibold text-gray-900">
              {pet?.name ?? '—'}
              {pet?.hn && <span className="ml-2 text-sm font-mono font-semibold text-gray-500">HN {pet.hn}</span>}
            </p>
            <p className="text-sm text-gray-500">
              {pet && SPECIES_LABELS[pet.species]}
              {pet?.breed && ` · ${pet.breed}`}
              {pet?.sex && ` · ${pet.sex === 'male' ? 'ผู้' : 'เมีย'}`}
              {pet && petAge(pet.birth_date) && ` · ${petAge(pet.birth_date)}`}
              {pet?.sterilized && ' · ทำหมันแล้ว'}
            </p>
            <p className="text-sm text-gray-500 mt-1">
              เจ้าของ: {visit.customers?.name ?? '—'}
              {visit.customers?.phone && <span className="font-mono text-gray-400"> {visit.customers.phone}</span>}
            </p>
          </div>
          <span className={`shrink-0 text-xs px-2.5 py-1 rounded-full font-medium ${
            visit.status === 'paid' ? 'bg-green-50 text-green-700'
              : visit.status === 'pending_payment' ? 'bg-amber-50 text-amber-700'
              : 'bg-blue-50 text-blue-700'
          }`}>
            {VISIT_STATUS_LABELS[visit.status]}
          </span>
        </div>

        {pet && <PetAlert pet={pet} className="mt-3" />}

        {/* สรุปวัคซีนไว้บนสุด — หมอที่มาฉีดแทนจะได้เห็นทันทีโดยไม่ต้องเลื่อนหา */}
        {pet && <VaccineSummary vaccinations={vaccinations} />}

        {/* ลงผลตรวจผิดตัว — ย้ายทั้งใบไปอยู่กับสัตว์ตัวที่ถูก (หมอ/แอดมิน) */}
        {canEdit && (
          <div className="mt-3">
            <MoveVisitButton
              visitId={visit.id}
              visitNumber={visit.visit_number}
              currentPetLabel={`${pet?.hn ? 'HN ' + pet.hn + ' ' : ''}${pet?.name ?? '—'}`}
              currentOwnerId={visit.customer_id}
              vaccineCount={vaccinations.filter((v) => v.visit_id === visit.id).length}
              docCount={docs.filter((d) => d.visit_id === visit.id).length}
              billed={!!visit.transaction_id}
            />
          </div>
        )}
      </div>

      {/* สัญญาณชีพ + บันทึกการตรวจ — ปิดทั้งชุดเมื่อดูอย่างเดียว */}
      <fieldset disabled={readOnly} className="contents">
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 mb-4">
        <h2 className="text-sm font-semibold text-gray-900 mb-3">Vital Signs</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className={labelClass}>Weight (kg)</label>
            <input type="number" step="0.01" value={form.weight} onChange={(e) => set('weight', e.target.value)} className={inputClass} />
            {previousWeight && (
              <p className="text-xs text-gray-400 mt-1">
                ครั้งก่อน {previousWeight.weight} กก.
                {weightDiff !== null && weightDiff !== 0 && (
                  <span className={weightDiff > 0 ? 'text-orange-600' : 'text-blue-600'}>
                    {' '}({weightDiff > 0 ? '+' : ''}{weightDiff.toFixed(2)})
                  </span>
                )}
              </p>
            )}
          </div>
          <div>
            <label className={labelClass}>Temperature (°F)</label>
            <input type="number" step="0.1" value={form.temperature} onChange={(e) => set('temperature', e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Heart Rate (bpm)</label>
            <input type="number" value={form.heart_rate} onChange={(e) => set('heart_rate', e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Respiratory Rate (/min)</label>
            <input type="number" value={form.resp_rate} onChange={(e) => set('resp_rate', e.target.value)} className={inputClass} />
          </div>
        </div>
      </div>

      {/* บันทึกการตรวจ — หัวข้อภาษาอังกฤษ (SOAP) */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 mb-4 space-y-3">
        <div>
          <label className={labelClass}>Chief Complaint</label>
          <textarea rows={2} value={form.symptoms} onChange={(e) => set('symptoms', e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>History Taking</label>
          <textarea rows={2} value={form.history_taking} onChange={(e) => set('history_taking', e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Physical Examination</label>
          <textarea rows={2} value={form.physical_exam} onChange={(e) => set('physical_exam', e.target.value)} className={inputClass} />
        </div>
        <div>
          <div className="flex items-center justify-between gap-3">
            <label className={labelClass}>Assessment / Diagnosis</label>
            {/* ไม่ได้ป่วย — มาฉีดวัคซีน ตรวจสุขภาพ หรือหายจากโรคที่รักษาแล้ว */}
            <label className="flex items-center gap-1.5 text-xs font-medium text-emerald-700 mb-1">
              <input
                type="checkbox"
                checked={form.healthy}
                onChange={(e) => setForm((prev) => ({ ...prev, healthy: e.target.checked }))}
                className="w-4 h-4 accent-emerald-600"
              />
              Healthy — สุขภาพปกติ
            </label>
          </div>
          <DiagnosisSelect value={picked} onChange={setPicked} catalog={diagnosisCatalog} disabled={readOnly} />
          <textarea
            rows={2}
            value={form.diagnosis}
            onChange={(e) => set('diagnosis', e.target.value)}
            placeholder={form.healthy ? 'สุขภาพปกติ — เขียนเพิ่มได้ถ้ามี' : 'รายละเอียดเพิ่มเติม (ถ้ามี)'}
            className={`${inputClass} mt-2`}
          />
        </div>
        <div>
          <label className={labelClass}>Treatment</label>
          <textarea rows={2} value={form.treatment} onChange={(e) => set('treatment', e.target.value)} className={inputClass} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>Notes</label>
            <input type="text" value={form.notes} onChange={(e) => set('notes', e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Follow-up Date</label>
            <input
              type="date"
              value={form.follow_up_date}
              onChange={(e) => set('follow_up_date', e.target.value)}
              className={inputClass}
            />
          </div>
        </div>
        {form.follow_up_date && (
          <div className="border border-gray-200 rounded-lg p-3">
            <div className="flex items-center justify-between gap-3 mb-2">
              <span className="text-xs font-medium text-gray-600">เวลานัด — เลือกช่องเวลา</span>
              <span className="text-[11px] text-gray-400">ตัวเลข = นัดไว้แล้วกี่ตัว (นัดซ้ำได้)</span>
            </div>
            <AppointmentSlotPicker
              date={form.follow_up_date}
              value={followUpTime}
              onChange={setFollowUpTime}
              disabled={readOnly}
              reloadKey={apptReload}
            />
            <button
              type="button"
              onClick={createFollowUp}
              disabled={makingAppt || !followUpTime}
              className="mt-3 w-full sm:w-auto flex items-center justify-center gap-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg"
            >
              <CalendarPlus size={15} />
              {makingAppt
                ? 'กำลังตั้งนัด...'
                : followUpTime
                  ? `ตั้งนัด ${new Date(`${form.follow_up_date}T00:00`).toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short' })} ${followUpTime} น.`
                  : 'ตั้งนัด — เลือกเวลาก่อน'}
            </button>
          </div>
        )}
        {lastApptId && (
          <a
            href={`/print/appointment/${lastApptId}`}
            target="_blank"
            className="inline-flex items-center gap-1.5 border border-gray-300 text-gray-700 text-sm px-3 py-2 rounded-lg hover:bg-gray-50"
          >
            <Printer size={15} /> พิมพ์ใบนัด (สติกเกอร์)
          </a>
        )}
      </div>
      </fieldset>

      {/* รูปแนบ — แนบย้อนหลังได้ และแคชเชียร์แนบได้ด้วย จึงอยู่นอก fieldset ที่ปิดตาม readOnly */}
      <VisitAttachments
        visitId={visit.id}
        initial={attachments}
        userId={userId}
        role={role}
        locked={visit.status === 'cancelled'}
      />

      {/* Service Fee — ค่าบริการ/ค่าหัตถการ (สินค้าที่ตั้ง is_service) */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 mb-4">
        <h2 className="text-sm font-semibold text-gray-900 mb-3">Service Fee</h2>
        {!itemsLocked && renderAddBox(serviceQuery, setServiceQuery, serviceMatches, 'พิมพ์ชื่อค่าบริการ / หัตถการ เพื่อเพิ่มรายการ...')}
        {renderItemsTable(serviceItems, false, 'ยังไม่มีรายการค่าบริการ')}
      </div>

      {/* Prescription (Rx) — ยา (สินค้าที่ไม่ใช่ service) */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 mb-4">
        <h2 className="text-sm font-semibold text-gray-900 mb-3">Prescription (Rx)</h2>
        {!itemsLocked && renderAddBox(rxQuery, setRxQuery, rxMatches, 'พิมพ์ชื่อยา เพื่อเพิ่มรายการ...', false)}
        {renderItemsTable(rxItems, true, 'ยังไม่มีรายการยา')}
      </div>

      {/* Client Education — คำแนะนำ/ให้ความรู้เจ้าของ */}
      <fieldset disabled={readOnly} className="contents">
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 mb-4">
        <h2 className="text-sm font-semibold text-gray-900 mb-3">Client Education</h2>
        <textarea rows={3} value={form.client_education} onChange={(e) => set('client_education', e.target.value)} className={inputClass} />
      </div>
      </fieldset>

      {/* ยอดรวมยา + ค่าบริการ */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 px-4 py-3 mb-4 flex items-center justify-between">
        <span className="text-sm text-gray-500">Total (Service Fee + Rx)</span>
        <span className="text-sm font-semibold text-gray-900">฿{total.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</span>
      </div>

      {/* วัคซีน — บันทึกระหว่างตรวจได้เลย ผูกกับเวชระเบียนใบนี้ */}
      {pet && (
        <div id="vaccines" className="scroll-mt-4 bg-white rounded-xl shadow-sm border border-gray-100 p-4 mb-4">
          <VaccineSection
            petId={visit.pet_id}
            species={pet.species}
            vaccinations={vaccinations}
            vaccines={vaccines}
            userId={userId}
            visitId={visit.id}
            graceDays={vaccineGraceDays}
            readOnly={readOnly}
          />
        </div>
      )}

      {/* เอกสารคลินิก — ใบส่งตัว/ใบยินยอม/ใบรับรอง: กรอก เซฟติด HN แล้วพิมพ์ */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 mb-4">
        <ClinicDocsSection
          petId={visit.pet_id}
          visitId={visit.id}
          docs={docs}
          role={role}
          highlightVisitId={visit.id}
        />
      </div>

      {/* ส่งไปเก็บเงิน */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 mb-4">
        {visit.status === 'waiting' && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-purple-700">
              ลงทะเบียนไว้แล้ว รอเรียกตรวจ{canEdit ? ' — กดเริ่มตรวจเพื่อรับเคสนี้' : ''}
            </p>
            {canEdit && (
              <button
                onClick={startExam}
                className="flex items-center gap-1.5 bg-purple-600 hover:bg-purple-700 text-white text-sm font-medium px-4 py-2 rounded-lg"
              >
                <Stethoscope size={15} /> เริ่มตรวจ
              </button>
            )}
          </div>
        )}
        {visit.status === 'open' && (
          canEdit ? (
            total > 0 ? (
              <button
                onClick={sendToPayment}
                className="w-full flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white font-bold py-3 rounded-xl transition-colors"
              >
                <Send size={18} /> ส่งไปเก็บเงิน (฿{total.toLocaleString('th-TH', { minimumFractionDigits: 2 })})
              </button>
            ) : (
              <button
                onClick={finishNoCharge}
                className="w-full flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white font-bold py-3 rounded-xl transition-colors"
              >
                <Check size={18} /> จบการรักษา (ไม่คิดเงิน)
              </button>
            )
          ) : (
            <p className="text-sm text-gray-500">กำลังตรวจอยู่</p>
          )
        )}
        {visit.status === 'pending_payment' && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-amber-700">
              ส่งไปเก็บเงินแล้ว — รอแคชเชียร์ดึงเข้าตะกร้าที่หน้าขาย
            </p>
            {canEdit && (
              <button
                onClick={backToOpen}
                className="flex items-center gap-1.5 border border-gray-300 text-gray-600 text-sm px-3 py-2 rounded-lg hover:bg-gray-50"
              >
                <X size={15} /> ดึงกลับมาแก้ไข
              </button>
            )}
          </div>
        )}
        {visit.status === 'paid' && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-green-700">{visit.transaction_id ? 'เก็บเงินเรียบร้อยแล้ว' : 'จบการรักษาแล้ว (ไม่คิดเงิน)'}</p>
            {visit.transaction_id && (
              <a
                href={`/print/receipt/${visit.transaction_id}`}
                target="_blank"
                className="flex items-center gap-1.5 border border-gray-300 text-gray-600 text-sm px-3 py-2 rounded-lg hover:bg-gray-50"
              >
                <Printer size={15} /> ใบเสร็จ
              </a>
            )}
          </div>
        )}
      </div>

      {/* ประวัติการรักษาครั้งก่อน */}
      {history.length > 0 && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <h2 className="text-sm font-semibold text-gray-900 mb-3">ประวัติการรักษาของ {pet?.name}</h2>
          <div className="divide-y divide-gray-50">
            {history.map((h) => (
              <Link key={h.id} href={`/admin/visits/${h.id}`} className="block py-2 hover:bg-gray-50 rounded px-1">
                <p className="text-xs text-gray-400 font-mono">
                  {h.visit_number} · {new Date(h.visit_date).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })}
                </p>
                <p className="text-sm text-gray-700">{visitSummaryText(h) || h.treatment || 'ไม่ได้บันทึกการวินิจฉัย'}</p>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* ยกเลิกใบที่เปิดผิด — ใบที่ยังรอตรวจแคชเชียร์ก็ยกเลิกเองได้ (เป็นคนส่งเข้าคิวมา) */}
      {canCancel && (
        <div className="text-center mt-6">
          <button onClick={cancelVisit} className="text-sm text-gray-400 hover:text-red-600">
            ยกเลิกเวชระเบียนใบนี้ (เปิดผิด)
          </button>
        </div>
      )}
    </div>
  )
}

const fmtShortDate = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })

/** เข็มล่าสุดของวัคซีนแต่ละชนิด + วันนัดกระตุ้น — กดแล้วเลื่อนลงไปหัวข้อวัคซีนเต็ม */
function VaccineSummary({ vaccinations }: { vaccinations: PetVaccination[] }) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
  const latest = new Map<string, PetVaccination>()
  for (const v of vaccinations) {
    const cur = latest.get(v.vaccine_name)
    if (!cur || v.dose_date > cur.dose_date) latest.set(v.vaccine_name, v)
  }
  const rows = [...latest.values()].sort((a, b) => b.dose_date.localeCompare(a.dose_date))

  return (
    <div className="mt-3 border border-gray-200 rounded-lg p-3">
      <div className="flex items-center justify-between gap-3 mb-1.5">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-gray-700">
          <Syringe size={14} /> ประวัติวัคซีน
          <span className="font-normal text-gray-400">({vaccinations.length} เข็ม)</span>
        </span>
        <a href="#vaccines" className="text-xs text-blue-600 hover:underline">
          {vaccinations.length > 0 ? 'ดูทั้งหมด / บันทึก ↓' : 'บันทึกวัคซีน ↓'}
        </a>
      </div>
      {rows.length === 0 ? (
        <p className="text-xs text-gray-400">ยังไม่มีประวัติวัคซีน</p>
      ) : (
        <div className="divide-y divide-gray-50">
          {rows.map((v) => {
            const overdue = !!v.next_due_date && v.next_due_date < today
            return (
              <div key={v.id} className="flex items-baseline justify-between gap-3 py-1 text-xs">
                <span className="text-gray-800 font-medium truncate">{v.vaccine_name}</span>
                <span className="shrink-0 text-gray-500">
                  ล่าสุด {fmtShortDate(v.dose_date)}
                  {v.dose_date === today && <span className="text-emerald-600"> (วันนี้)</span>}
                  {v.next_due_date && (
                    <span className={overdue ? 'text-red-600 font-medium' : 'text-gray-400'}>
                      {' · '}นัดถัดไป {fmtShortDate(v.next_due_date)}{overdue && ' (เลยกำหนด)'}
                    </span>
                  )}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
