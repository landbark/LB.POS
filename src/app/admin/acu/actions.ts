'use server'

// ฝังเข็มตามบ้าน — ทุก action เช็คเองว่าใครเรียก และงาน/สัตว์/ลูกค้าเป็นของหมอคนนั้นจริง
// (ตาราง acu_* ไม่มี RLS policy ให้ใคร จึงไม่มีด่านอื่นคอยกันแทน)
import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { pushAppNotification } from '@/lib/appNotify'
import { getAcuUser, getCase, getOwnVet, getTotals, vetCustomerIds, vetHasCustomer, type AcuUser } from '@/lib/acu/server'
import {
  amountDue, baht, defaultDeposit, docsApproved, fmtDateTime, isReady, MIN_FEE, MIN_FIXED_TRAVEL, SIDES, TECHS, THAI_BANKS, travelFee,
  type AcuPoint, type AcuVet, type ActionResult, type PayMethod,
} from '@/lib/acu/types'
import { SPECIES_LABELS, type Diagnosis, type PetSpecies } from '@/lib/types'
import { hasThai } from '@/lib/diagnoses'

const fail = (error: string) => ({ ok: false as const, error })
const DENIED = 'ไม่มีสิทธิ์ทำรายการนี้ ลองเข้าสู่ระบบใหม่'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const text = (v: unknown, max = 2000) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
/** ตัวเลขจากฟอร์ม — ช่องว่าง = null, พิมพ์มั่ว/ติดลบ = NaN ให้ผู้เรียกปัดตก */
function num(v: unknown): number | null {
  if (v === '' || v === null || v === undefined) return null
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : NaN
}
const money = (v: unknown) => {
  const n = num(v)
  return n === null || Number.isNaN(n) || n > 1_000_000 ? null : Math.round(n * 100) / 100
}
/** 'YYYY-MM-DDTHH:mm' เวลาไทย → ISO */
function thaiTime(v: unknown): string | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null
  const d = new Date(`${v}:00+07:00`)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}
const safeUrl = (v: unknown) => {
  const t = text(v, 500)
  return t && /^https?:\/\//i.test(t) ? t : null
}
/** ไฟล์ต้องเป็นของที่คนนี้อัปโหลดเอง และเป็นชนิดที่ถูก (ดู /api/acu/upload) */
const ownFile = (user: AcuUser, kind: string, path: unknown) =>
  typeof path === 'string' && new RegExp(`^${user.userId}/${kind}-[0-9a-f-]{36}\\.(jpg|png|webp)$`).test(path) ? path : null

const done = () => revalidatePath('/admin/acu', 'layout')

async function notifyShop(title: string, body: string, link: string) {
  await pushAppNotification(createAdminClient(), { kind: 'home_acu', title, body, link })
}

// ── ค้นสัตว์/เจ้าของ ─────────────────────────────────────────────────────────

export interface PetOption {
  id: string
  name: string
  hn: string | null
  species: PetSpecies
  breed: string | null
  customer: { id: string; name: string; phone: string; address: string | null }
}

export async function searchPets(query: string): Promise<PetOption[]> {
  const user = await getAcuUser()
  if (!user) return []
  const admin = createAdminClient()
  // ตัดอักขระที่มีความหมายใน filter ของ PostgREST ออก
  const q = String(query ?? '').trim().slice(0, 60).replace(/[,()%*\\"]/g, ' ').trim()

  let allowed: string[] | null = null
  if (user.isVet) {
    allowed = await vetCustomerIds(user.userId)
    if (allowed.length === 0) return []
  }

  const select = 'id, name, hn, species, breed, customers!inner(id, name, full_name, phone, address)'
  const base = () => {
    let b = admin.from('pets').select(select).eq('active', true).order('created_at', { ascending: false }).limit(15)
    if (allowed) b = b.in('customer_id', allowed)
    return b
  }
  const results = q
    ? await Promise.all([
        base().or(`name.ilike.%${q}%,hn.ilike.%${q}%`),
        base().or(`full_name.ilike.%${q}%,phone.ilike.%${q}%`, { referencedTable: 'customers' }),
      ])
    : [await base()]

  const seen = new Map<string, PetOption>()
  for (const r of results) {
    for (const row of (r.data ?? []) as unknown as (Omit<PetOption, 'customer'> & {
      customers: { id: string; name: string; full_name: string | null; phone: string; address: string | null }
    })[]) {
      const { customers: c, ...pet } = row
      seen.set(row.id, { ...pet, customer: { id: c.id, name: c.full_name || c.name, phone: c.phone, address: c.address } })
    }
  }
  return [...seen.values()].slice(0, 20)
}

// ── งาน ─────────────────────────────────────────────────────────────────────

export async function createCase(input: {
  pet_id: string
  vet_id?: string
  scheduled_at: string
  address?: string
  map_url?: string
  symptoms?: string
  distance_km?: string
  treatment_fee?: string
  travel_fee?: string
  deposit_amount?: string
}): Promise<ActionResult<{ id: string }>> {
  const user = await getAcuUser()
  if (!user) return fail(DENIED)
  const admin = createAdminClient()

  const vetId = user.isVet ? user.userId : input.vet_id
  if (!vetId || !UUID.test(vetId)) return fail('เลือกหมอก่อน')
  if (!UUID.test(String(input.pet_id))) return fail('เลือกสัตว์เลี้ยงก่อน')
  const when = thaiTime(input.scheduled_at)
  if (!when) return fail('เลือกวันและเวลานัด')

  const [{ data: pet }, { data: vet }, { data: profile }] = await Promise.all([
    admin.from('pets').select('id, name, customer_id').eq('id', input.pet_id).maybeSingle(),
    admin.from('acu_vets').select('*').eq('user_id', vetId).maybeSingle(),
    admin.from('profiles').select('id').eq('id', vetId).eq('role', 'acu_vet').eq('active', true).maybeSingle(),
  ])
  if (!pet) return fail('ไม่พบสัตว์เลี้ยงตัวนี้')
  if (!vet || !profile) return fail('ไม่พบหมอคนนี้')
  if (user.isVet) {
    if (!(await vetHasCustomer(user.userId, pet.customer_id))) return fail('สัตว์ตัวนี้ไม่ได้อยู่ในรายชื่อของคุณ')
    if (!docsApproved(vet as AcuVet)) return fail('ต้องให้เจ้าของร้านอนุมัติบัญชีและใบ certificate ก่อน')
  } else if (!isReady(vet as AcuVet)) {
    return fail('หมอคนนี้ยังไม่พร้อมรับงาน')
  }

  const km = num(input.distance_km)
  if (Number.isNaN(km)) return fail('ระยะทางไม่ถูกต้อง')
  // ราคาเป็นของหมอ — พนักงานเปิดงานให้ได้แต่แก้ราคาไม่ได้
  const fee = user.isVet ? money(input.treatment_fee) ?? Number(vet.fee) : Number(vet.fee)
  if (fee < MIN_FEE) return fail(`ค่ารักษาขั้นต่ำ ${baht(MIN_FEE)}`)
  if (!user.isVet && vet.travel_mode === 'distance' && km === null) return fail('ใส่ระยะทางก่อน เพื่อคิดค่าเดินทาง')
  const travel = user.isVet ? money(input.travel_fee) ?? travelFee(vet as AcuVet, km) : travelFee(vet as AcuVet, km)
  const deposit = money(input.deposit_amount) ?? defaultDeposit(fee + travel)
  if (deposit > fee + travel) return fail('มัดจำมากกว่ายอดรวม')

  const row = {
    public_token: crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 8),
    customer_id: pet.customer_id,
    pet_id: pet.id,
    vet_id: vetId,
    scheduled_at: when,
    address: text(input.address, 500),
    map_url: safeUrl(input.map_url),
    symptoms: text(input.symptoms),
    // หมอเปิดงานเอง = รับอยู่แล้ว, ไม่เก็บมัดจำ = พร้อมไปเลย
    status: user.isVet ? (deposit > 0 ? 'accepted' : 'confirmed') : 'offered',
    treatment_fee: fee,
    travel_fee: travel,
    distance_km: km,
    deposit_amount: deposit,
    share_pct: vet.share_pct,
    created_by: user.userId,
  }

  // สองคนเปิดงานพร้อมกันอาจได้เลขเดียวกัน — ชนแล้วขอเลขใหม่
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: number, error: numberError } = await admin.rpc('next_acu_case_number')
    if (numberError) return fail('ออกเลขที่งานไม่สำเร็จ')
    const { data, error } = await admin.from('acu_cases').insert({ ...row, case_number: number }).select('id').single()
    if (!error) {
      done()
      return { ok: true, id: data.id }
    }
    if (error.code !== '23505') return fail('เปิดงานไม่สำเร็จ: ' + error.message)
  }
  return fail('เปิดงานไม่สำเร็จ ลองอีกครั้ง')
}

export async function respondCase(id: string, accept: boolean, note?: string): Promise<ActionResult> {
  const user = await getAcuUser()
  if (!user?.isVet) return fail(DENIED)
  const c = await getCase(user, id)
  if (!c || c.status !== 'offered') return fail('งานนี้ตอบไปแล้ว หรือถูกยกเลิก')
  if (accept && !docsApproved(await getOwnVet(user))) return fail('ต้องให้เจ้าของร้านอนุมัติบัญชีและใบ certificate ก่อน')

  const admin = createAdminClient()
  const status = accept ? (Number(c.deposit_amount) > 0 ? 'accepted' : 'confirmed') : 'declined'
  const { data } = await admin.from('acu_cases')
    .update({ status, status_note: accept ? null : text(note, 300) })
    .eq('id', id).eq('status', 'offered').select('id')
  if (!data?.length) return fail('งานนี้ตอบไปแล้ว หรือถูกยกเลิก')

  // รับงานแล้วถึงจะเห็นเจ้าของ/สัตว์ในเมนูของตัวเอง
  if (accept) {
    await admin.from('acu_vet_customers').upsert(
      { vet_id: user.userId, customer_id: c.customer_id }, { onConflict: 'vet_id,customer_id', ignoreDuplicates: true })
  }
  await notifyShop(
    accept ? `หมอ${user.name ?? ''} รับงาน ${c.case_number}` : `หมอ${user.name ?? ''} ไม่รับงาน ${c.case_number}`,
    `${c.pets?.name ?? ''} · ${fmtDateTime(c.scheduled_at)}`, `/admin/acu/cases/${id}`)
  done()
  return { ok: true }
}

/** แก้นัด/ราคา — แก้ยอดเงินได้เฉพาะหมอ และเฉพาะก่อนลูกค้าส่งสลิปมัดจำ */
export async function updateCase(id: string, input: {
  scheduled_at: string; address?: string; map_url?: string
  treatment_fee?: string; travel_fee?: string; deposit_amount?: string
}): Promise<ActionResult> {
  const user = await getAcuUser()
  if (!user) return fail(DENIED)
  const c = await getCase(user, id)
  if (!c || !['offered', 'accepted', 'confirmed'].includes(c.status)) return fail('งานนี้แก้ไม่ได้แล้ว')
  const when = thaiTime(input.scheduled_at)
  if (!when) return fail('เลือกวันและเวลานัด')

  const patch: Record<string, unknown> = {
    scheduled_at: when, address: text(input.address, 500), map_url: safeUrl(input.map_url),
  }
  const moneyOpen = !c.deposit_submitted_at && !c.deposit_received_at
  if (user.isVet && moneyOpen && input.treatment_fee !== undefined) {
    const fee = money(input.treatment_fee)
    const travel = money(input.travel_fee)
    const deposit = money(input.deposit_amount)
    if (fee === null || travel === null || deposit === null) return fail('กรอกยอดเงินให้ครบ')
    if (fee < MIN_FEE) return fail(`ค่ารักษาขั้นต่ำ ${baht(MIN_FEE)}`)
    if (deposit > fee + travel) return fail('มัดจำมากกว่ายอดรวม')
    Object.assign(patch, { treatment_fee: fee, travel_fee: travel, deposit_amount: deposit })
    if (c.status !== 'offered') patch.status = deposit > 0 ? 'accepted' : 'confirmed'
  }
  let q = createAdminClient().from('acu_cases').update(patch).eq('id', id).eq('status', c.status)
  if ('treatment_fee' in patch) q = q.is('deposit_submitted_at', null).is('deposit_received_at', null)
  const { data, error } = await q.select('id')
  if (error) return fail('บันทึกไม่สำเร็จ: ' + error.message)
  if (!data?.length) return fail('มีการเปลี่ยนแปลงระหว่างนี้ เปิดหน้าใหม่แล้วลองอีกครั้ง')
  done()
  return { ok: true }
}

/** หมอเช็คบัญชีตัวเองแล้วว่ามัดจำเข้าจริง — พนักงานกดแทนไม่ได้ เพราะเงินเข้าบัญชีหมอ */
export async function confirmDeposit(id: string): Promise<ActionResult> {
  const user = await getAcuUser()
  if (!user?.isVet) return fail(DENIED)
  const c = await getCase(user, id)
  if (!c || c.status !== 'accepted') return fail('งานนี้ไม่ได้รอมัดจำอยู่')
  const { data } = await createAdminClient().from('acu_cases')
    .update({ status: 'confirmed', deposit_received_at: new Date().toISOString(), deposit_note: null })
    .eq('id', id).eq('status', 'accepted').select('id')
  if (!data?.length) return fail('สถานะเปลี่ยนไปแล้ว เปิดหน้าใหม่อีกครั้ง')
  done()
  return { ok: true }
}

export async function rejectSlip(id: string, note: string): Promise<ActionResult> {
  const user = await getAcuUser()
  if (!user?.isVet) return fail(DENIED)
  const c = await getCase(user, id)
  if (!c || c.status !== 'accepted' || !c.deposit_submitted_at) return fail('ไม่มีสลิปรอตรวจ')
  await createAdminClient().from('acu_cases')
    .update({ deposit_submitted_at: null, deposit_note: text(note, 300) ?? 'ยังไม่พบยอดเงินเข้า กรุณาส่งสลิปใหม่' })
    .eq('id', id).eq('status', 'accepted')
  done()
  return { ok: true }
}

export async function cancelCase(id: string, reason: string): Promise<ActionResult> {
  const user = await getAcuUser()
  if (!user) return fail(DENIED)
  const c = await getCase(user, id)
  if (!c || !['offered', 'accepted', 'confirmed'].includes(c.status)) return fail('งานนี้ยกเลิกไม่ได้')
  const admin = createAdminClient()
  const { data } = await admin.from('acu_cases')
    .update({ status: 'cancelled', status_note: text(reason, 300) })
    .eq('id', id).eq('status', c.status).select('id')
  if (!data?.length) return fail('สถานะเปลี่ยนไปแล้ว เปิดหน้าใหม่อีกครั้ง')
  if (c.visit_id) await admin.from('visits').update({ status: 'cancelled' }).eq('id', c.visit_id)
  if (user.isVet) await notifyShop(`หมอ${user.name ?? ''} ยกเลิกงาน ${c.case_number}`, text(reason, 200) ?? '', `/admin/acu/cases/${id}`)
  done()
  return { ok: true }
}

/** หน้าขาย: สรุปยอด หักมัดจำ รับเงินส่วนที่เหลือ แล้วปิดงาน */
export async function finishCase(id: string, input: { treatment_fee: string; travel_fee: string; method: PayMethod }): Promise<ActionResult> {
  const user = await getAcuUser()
  if (!user?.isVet) return fail(DENIED)
  const c = await getCase(user, id)
  if (!c || !['accepted', 'confirmed'].includes(c.status)) return fail('งานนี้ปิดไปแล้ว หรือยังไม่ได้รับงาน')
  if (c.deposit_submitted_at && !c.deposit_received_at) return fail('ลูกค้าส่งสลิปมัดจำมาแล้ว กดยืนยันว่าเงินเข้าหรือไม่เข้าก่อน')

  const fee = money(input.treatment_fee)
  const travel = money(input.travel_fee)
  if (fee === null || travel === null) return fail('กรอกค่ารักษาและค่าเดินทาง')
  if (fee < MIN_FEE) return fail(`ค่ารักษาขั้นต่ำ ${baht(MIN_FEE)}`)
  if (input.method !== 'transfer' && input.method !== 'cash') return fail('เลือกวิธีรับเงิน')
  const received = !!c.deposit_received_at
  const due = amountDue(fee + travel, Number(c.deposit_amount), received)
  if (due < 0) return fail('ยอดรวมน้อยกว่ามัดจำที่รับมาแล้ว')

  const admin = createAdminClient()
  const { data, error } = await admin.from('acu_cases')
    .update({
      status: 'done', treatment_fee: fee, travel_fee: travel, final_method: input.method, final_amount: due,
      done_at: new Date().toISOString(),
      // ไม่เคยได้รับมัดจำ = ไม่มีมัดจำ (กันบิลโชว์ยอดที่ไม่ได้จ่าย)
      ...(received ? {} : { deposit_amount: 0 }),
    })
    .eq('id', id).eq('status', c.status).select('id')
  if (error) return fail('ปิดงานไม่สำเร็จ: ' + error.message)
  if (!data?.length) return fail('สถานะเปลี่ยนไปแล้ว เปิดหน้าใหม่อีกครั้ง')
  if (c.visit_id) await admin.from('visits').update({ status: 'paid' }).eq('id', c.visit_id)
  done()
  return { ok: true }
}

/** ปิดงานผิด — เจ้าของร้านเท่านั้น เพราะยอดส่วนแบ่งจะหายไปจากยอดสะสม */
export async function reopenCase(id: string): Promise<ActionResult> {
  const user = await getAcuUser()
  if (!user?.isAdmin) return fail(DENIED)
  const c = await getCase(user, id)
  if (!c || c.status !== 'done') return fail('งานนี้ยังไม่ได้ปิด')
  const admin = createAdminClient()
  await admin.from('acu_cases')
    .update({ status: 'confirmed', final_method: null, final_amount: null, done_at: null }).eq('id', id).eq('status', 'done')
  if (c.visit_id) await admin.from('visits').update({ status: 'open' }).eq('id', c.visit_id)
  done()
  return { ok: true }
}

// ── หน้ารักษา ────────────────────────────────────────────────────────────────

export interface TreatmentInput {
  weight: string; temperature: string; heart_rate: string; resp_rate: string
  symptoms: string; history_taking: string; physical_exam: string; diagnosis: string; healthy: boolean
  treatment: string; client_education: string; notes: string; follow_up_date: string
  diagnosis_ids: string[]
  tongue: string; pulse: string; pattern: string; constitution: string
  points: AcuPoint[]
  needle_count: string; duration_min: string; ea_setting: string; aqua_solution: string
  pain_before: string; pain_after: string; response: string; next_plan: string
}

/** เปิดเวชระเบียนของงานนี้ — เก็บในตาราง visits เดียวกับร้าน ประวัติสัตว์จะได้ต่อกัน */
export async function startTreatment(caseId: string): Promise<ActionResult> {
  const user = await getAcuUser()
  if (!user?.isVet) return fail(DENIED)
  const c = await getCase(user, caseId)
  if (!c || !['accepted', 'confirmed', 'done'].includes(c.status)) return fail('ต้องรับงานก่อนถึงจะบันทึกการรักษาได้')
  if (c.visit_id) return { ok: true }

  const admin = createAdminClient()
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: number, error: numberError } = await admin.rpc('next_visit_number')
    if (numberError) return fail('ออกเลขที่ใบตรวจไม่สำเร็จ')
    const { data: visit, error } = await admin.from('visits').insert({
      visit_number: number, kind: 'home_acu', pet_id: c.pet_id, customer_id: c.customer_id, vet_id: user.userId,
      status: c.status === 'done' ? 'paid' : 'open', symptoms: c.symptoms, created_by: user.userId,
    }).select('id').single()
    if (error) {
      if (error.code === '23505') continue
      return fail('เปิดใบตรวจไม่สำเร็จ: ' + error.message)
    }
    const { data: linked } = await admin.from('acu_cases')
      .update({ visit_id: visit.id }).eq('id', caseId).is('visit_id', null).select('id')
    // กดสองครั้งซ้อน — อีกครั้งผูกไปก่อนแล้ว ทิ้งใบเปล่านี้
    if (!linked?.length) await admin.from('visits').delete().eq('id', visit.id)
    else await admin.from('visit_acupuncture').insert({ visit_id: visit.id })
    done()
    return { ok: true }
  }
  return fail('เปิดใบตรวจไม่สำเร็จ ลองอีกครั้ง')
}

export async function saveTreatment(caseId: string, input: TreatmentInput): Promise<ActionResult> {
  const user = await getAcuUser()
  if (!user?.isVet) return fail(DENIED)
  const c = await getCase(user, caseId)
  if (!c?.visit_id || c.status === 'cancelled') return fail('เวชระเบียนนี้แก้ไม่ได้')

  const n = {
    weight: num(input.weight), temperature: num(input.temperature), heart_rate: num(input.heart_rate), resp_rate: num(input.resp_rate),
    needle_count: num(input.needle_count), duration_min: num(input.duration_min),
    pain_before: num(input.pain_before), pain_after: num(input.pain_after),
  }
  if (Object.values(n).some((v) => Number.isNaN(v))) return fail('มีช่องตัวเลขที่กรอกไม่ถูกต้อง')
  if ((n.pain_before ?? 0) > 10 || (n.pain_after ?? 0) > 10) return fail('คะแนนความปวดต้องอยู่ระหว่าง 0-10')
  const int = (v: number | null) => (v === null ? null : Math.round(v))
  const points = (Array.isArray(input.points) ? input.points : []).slice(0, 100).flatMap((p) => {
    const code = text(p?.code, 40)
    if (!code) return []
    return [{
      code,
      side: SIDES.some((s) => s.value && s.value === p.side) ? p.side : null,
      tech: TECHS.some((t) => t.value === p.tech) ? p.tech : 'DN',
      ...(text(p.note, 200) ? { note: text(p.note, 200)! } : {}),
    }]
  })

  const admin = createAdminClient()
  const { error } = await admin.from('visits').update({
    weight: n.weight, temperature: n.temperature, heart_rate: int(n.heart_rate), resp_rate: int(n.resp_rate),
    symptoms: text(input.symptoms), history_taking: text(input.history_taking), physical_exam: text(input.physical_exam),
    diagnosis: text(input.diagnosis), healthy: input.healthy === true, treatment: text(input.treatment, 5000),
    client_education: text(input.client_education, 5000), notes: text(input.notes),
    follow_up_date: /^\d{4}-\d{2}-\d{2}$/.test(input.follow_up_date) ? input.follow_up_date : null,
  }).eq('id', c.visit_id).eq('kind', 'home_acu')
  if (error) return fail('บันทึกไม่สำเร็จ: ' + error.message)

  const { error: acuError } = await admin.from('visit_acupuncture').upsert({
    visit_id: c.visit_id, tongue: text(input.tongue), pulse: text(input.pulse), pattern: text(input.pattern),
    constitution: ['wood', 'fire', 'earth', 'metal', 'water'].includes(input.constitution) ? input.constitution : null,
    points, needle_count: int(n.needle_count), duration_min: int(n.duration_min),
    ea_setting: text(input.ea_setting, 300), aqua_solution: text(input.aqua_solution, 300),
    pain_before: int(n.pain_before), pain_after: int(n.pain_after),
    response: text(input.response), next_plan: text(input.next_plan), updated_at: new Date().toISOString(),
  })
  if (acuError) return fail('บันทึกข้อมูลฝังเข็มไม่สำเร็จ: ' + acuError.message)

  const ids = [...new Set((input.diagnosis_ids ?? []).filter((x) => UUID.test(x)))].slice(0, 30)
  const { data: current } = await admin.from('visit_diagnoses').select('diagnosis_id').eq('visit_id', c.visit_id)
  const have = new Set((current ?? []).map((d) => d.diagnosis_id as string))
  const gone = [...have].filter((x) => !ids.includes(x))
  const added = ids.filter((x) => !have.has(x))
  if (gone.length) await admin.from('visit_diagnoses').delete().eq('visit_id', c.visit_id).in('diagnosis_id', gone)
  if (added.length) {
    const { error: dxError } = await admin.from('visit_diagnoses').insert(added.map((diagnosis_id) => ({ visit_id: c.visit_id, diagnosis_id })))
    if (dxError) return fail('บันทึกชื่อโรคไม่สำเร็จ: ' + dxError.message)
  }
  done()
  return { ok: true }
}

export async function addDiagnosis(name: string): Promise<ActionResult<{ diagnosis: Diagnosis }>> {
  const user = await getAcuUser()
  const clean = text(name, 120)
  if (!user?.isVet || !clean) return fail(DENIED)
  const admin = createAdminClient()
  const { data, error } = await admin.from('diagnoses')
    .insert({ name: clean, name_en: hasThai(clean) ? null : clean, name_th: hasThai(clean) ? clean : null }).select().single()
  if (!error) return { ok: true, diagnosis: data as Diagnosis }
  if (error.code === '23505') {
    const { data: existing } = await admin.from('diagnoses').select('*').ilike('name', clean.replace(/[%_\\]/g, '\\$&')).maybeSingle()
    if (existing) return { ok: true, diagnosis: existing as Diagnosis }
  }
  return fail('เพิ่มชื่อโรคไม่สำเร็จ')
}

// ── เจ้าของ / สัตว์เลี้ยง ของหมอ ──────────────────────────────────────────────

export async function saveOwner(input: { id?: string; name: string; last_name?: string; phone: string; address?: string }): Promise<ActionResult<{ id: string }>> {
  const user = await getAcuUser()
  if (!user?.isVet) return fail(DENIED)
  const admin = createAdminClient()
  const name = text(input.name, 100)
  const phone = text(input.phone, 20)
  if (!name || !phone) return fail('กรอกชื่อและเบอร์โทร')
  const digits = phone.replace(/\D/g, '')
  if (digits.length < 9 || digits.length > 10) return fail('เบอร์โทรไม่ถูกต้อง')
  const row = { name, last_name: text(input.last_name, 100), phone, address: text(input.address, 500) }

  if (input.id && !(UUID.test(input.id) && (await vetHasCustomer(user.userId, input.id)))) return fail('ไม่พบเจ้าของคนนี้ในรายชื่อของคุณ')

  // เบอร์ในระบบมีทั้งแบบมีขีดและไม่มี ต้องเช็คทั้งสองแบบ
  const dashed = digits.length === 10 ? `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}` : digits
  const { data: same } = await admin.from('customers').select('id').in('phone', [...new Set([phone, digits, dashed])]).limit(1)
  if (same?.length && same[0].id !== input.id) {
    if (await vetHasCustomer(user.userId, same[0].id)) return fail('มีเบอร์นี้ในรายชื่อของคุณแล้ว')
    return fail('เบอร์นี้เป็นลูกค้าของร้านอยู่แล้ว ให้ทางร้านเปิดงานให้ แล้วชื่อจะเข้ามาในรายการเอง')
  }

  if (input.id) {
    const { error } = await admin.from('customers').update(row).eq('id', input.id)
    if (error) return fail('บันทึกไม่สำเร็จ: ' + error.message)
    done()
    return { ok: true, id: input.id }
  }
  const { data, error } = await admin.from('customers').insert(row).select('id').single()
  if (error) return fail(error.code === '23505' ? 'เบอร์นี้มีในระบบแล้ว' : 'บันทึกไม่สำเร็จ: ' + error.message)
  await admin.from('acu_vet_customers').insert({ vet_id: user.userId, customer_id: data.id })
  done()
  return { ok: true, id: data.id }
}

export async function savePet(input: {
  id?: string; customer_id: string; name: string; species: string; breed?: string; sex?: string; birth_date?: string
  sterilized?: boolean; allergies?: string; chronic_conditions?: string; caution?: string; notes?: string
}): Promise<ActionResult<{ id: string }>> {
  const user = await getAcuUser()
  if (!user?.isVet) return fail(DENIED)
  const name = text(input.name, 100)
  if (!name) return fail('กรอกชื่อสัตว์')
  if (!(input.species in SPECIES_LABELS)) return fail('เลือกชนิดสัตว์')
  const admin = createAdminClient()

  let customerId = input.customer_id
  if (input.id) {
    if (!UUID.test(input.id)) return fail('ไม่พบสัตว์ตัวนี้')
    const { data: pet } = await admin.from('pets').select('customer_id').eq('id', input.id).maybeSingle()
    if (!pet) return fail('ไม่พบสัตว์ตัวนี้')
    customerId = pet.customer_id
  }
  if (!UUID.test(String(customerId)) || !(await vetHasCustomer(user.userId, customerId))) return fail('เจ้าของคนนี้ไม่ได้อยู่ในรายชื่อของคุณ')

  const row = {
    name, species: input.species, breed: text(input.breed, 100),
    sex: input.sex === 'male' || input.sex === 'female' ? input.sex : null,
    birth_date: /^\d{4}-\d{2}-\d{2}$/.test(input.birth_date ?? '') ? input.birth_date : null,
    sterilized: input.sterilized === true,
    allergies: text(input.allergies, 500), chronic_conditions: text(input.chronic_conditions, 500),
    caution: text(input.caution, 500), notes: text(input.notes, 1000),
  }
  const { data, error } = input.id
    ? await admin.from('pets').update(row).eq('id', input.id).select('id').single()
    : await admin.from('pets').insert({ ...row, customer_id: customerId }).select('id').single()
  if (error) return fail('บันทึกไม่สำเร็จ: ' + error.message)
  done()
  return { ok: true, id: data.id }
}

// ── ตั้งค่าของหมอ ─────────────────────────────────────────────────────────────

export async function saveVetSettings(input: {
  display_name: string; phone: string; license_no: string; fee: string
  travel_mode: string; travel_fixed_fee: string; accepting: boolean; photo_path?: string
}): Promise<ActionResult> {
  const user = await getAcuUser()
  if (!user?.isVet) return fail(DENIED)
  const vet = await getOwnVet(user)
  const fee = money(input.fee)
  if (fee === null || fee < MIN_FEE) return fail(`ค่ารักษาขั้นต่ำ ${baht(MIN_FEE)}`)
  const mode = input.travel_mode === 'fixed' ? 'fixed' : 'distance'
  const fixed = money(input.travel_fixed_fee)
  if (mode === 'fixed' && (fixed === null || fixed < MIN_FIXED_TRAVEL)) return fail(`ค่าเดินทางแบบเหมาขั้นต่ำ ${baht(MIN_FIXED_TRAVEL)}`)
  if (!text(input.display_name)) return fail('กรอกชื่อที่จะให้ลูกค้าเห็น')
  if (input.accepting && !docsApproved(vet)) return fail('เปิดรับงานได้หลังเจ้าของร้านอนุมัติบัญชีและใบ certificate')
  const photo = ownFile(user, 'photo', input.photo_path)

  const { error } = await createAdminClient().from('acu_vets').update({
    display_name: text(input.display_name, 100), phone: text(input.phone, 20), license_no: text(input.license_no, 50),
    fee, travel_mode: mode, travel_fixed_fee: mode === 'fixed' ? fixed : vet.travel_fixed_fee, accepting: input.accepting === true,
    ...(photo ? { photo_path: photo } : {}), updated_at: new Date().toISOString(),
  }).eq('user_id', user.userId)
  if (error) return fail('บันทึกไม่สำเร็จ: ' + error.message)
  done()
  return { ok: true }
}

/** เปลี่ยนบัญชี = ต้องส่งรูป book bank ใหม่ทุกครั้ง และรออนุมัติใหม่ ระหว่างนี้ลูกค้าจะไม่เห็นเลขบัญชี */
export async function submitBank(input: { bank_name: string; bank_account_no: string; bank_account_name: string; path: string }): Promise<ActionResult> {
  const user = await getAcuUser()
  if (!user?.isVet) return fail(DENIED)
  await getOwnVet(user)
  const no = String(input.bank_account_no ?? '').replace(/[\s-]/g, '')
  const path = ownFile(user, 'bank', input.path)
  if (!THAI_BANKS.includes(input.bank_name)) return fail('เลือกธนาคาร')
  if (!/^\d{9,15}$/.test(no)) return fail('เลขบัญชีไม่ถูกต้อง')
  if (!text(input.bank_account_name)) return fail('กรอกชื่อบัญชี')
  if (!path) return fail('แนบรูปหน้า book bank ด้วย')
  const { error } = await createAdminClient().from('acu_vets').update({
    bank_name: input.bank_name, bank_account_no: no, bank_account_name: text(input.bank_account_name, 100),
    bank_doc_path: path, bank_status: 'pending', bank_note: null, accepting: false, updated_at: new Date().toISOString(),
  }).eq('user_id', user.userId)
  if (error) return fail('ส่งไม่สำเร็จ: ' + error.message)
  await notifyShop(`หมอ${user.name ?? ''} ส่งบัญชีรับเงินให้ตรวจ`, 'ฝังเข็มตามบ้าน — รอเจ้าของร้านอนุมัติ', '/admin/acu/vets')
  done()
  return { ok: true }
}

export async function submitCert(pathInput: string): Promise<ActionResult> {
  const user = await getAcuUser()
  if (!user?.isVet) return fail(DENIED)
  await getOwnVet(user)
  const path = ownFile(user, 'cert', pathInput)
  if (!path) return fail('แนบรูปใบ certificate ด้วย')
  const { error } = await createAdminClient().from('acu_vets').update({
    cert_doc_path: path, cert_status: 'pending', cert_note: null, accepting: false, updated_at: new Date().toISOString(),
  }).eq('user_id', user.userId)
  if (error) return fail('ส่งไม่สำเร็จ: ' + error.message)
  await notifyShop(`หมอ${user.name ?? ''} ส่งใบ certificate ให้ตรวจ`, 'ฝังเข็มตามบ้าน — รอเจ้าของร้านอนุมัติ', '/admin/acu/vets')
  done()
  return { ok: true }
}

// ── โอนส่วนแบ่งเข้าร้าน ───────────────────────────────────────────────────────

export async function createPayout(input: { amount: string; note?: string; path: string }): Promise<ActionResult> {
  const user = await getAcuUser()
  if (!user?.isVet) return fail(DENIED)
  const amount = money(input.amount)
  const path = ownFile(user, 'payout', input.path)
  if (!amount) return fail('กรอกยอดที่โอน')
  if (!path) return fail('แนบสลิปการโอนด้วย')
  const b = (await getTotals(user.userId)).balance(user.userId)
  const left = Math.round((b.owed - b.pending) * 100) / 100
  if (amount > left) return fail(`ยอดค้างที่โอนได้ตอนนี้ ${baht(Math.max(0, left))}`)
  const { error } = await createAdminClient().from('acu_payouts')
    .insert({ vet_id: user.userId, amount, slip_path: path, note: text(input.note, 300) })
  if (error) return fail('บันทึกไม่สำเร็จ: ' + error.message)
  await notifyShop(`หมอ${user.name ?? ''} แจ้งโอนส่วนแบ่งเข้าร้าน`, 'รอเจ้าของร้านเช็คเงินเข้าแล้วกดยืนยัน', '/admin/acu')
  done()
  return { ok: true }
}

export async function reviewPayout(id: string, approve: boolean, reason?: string): Promise<ActionResult> {
  const user = await getAcuUser()
  if (!user?.isAdmin || !UUID.test(id)) return fail(DENIED)
  const { data } = await createAdminClient().from('acu_payouts').update({
    status: approve ? 'confirmed' : 'rejected', reject_reason: approve ? null : text(reason, 300),
    reviewed_by: user.userId, reviewed_at: new Date().toISOString(),
  }).eq('id', id).eq('status', 'pending').select('id')
  if (!data?.length) return fail('รายการนี้ตรวจไปแล้ว')
  done()
  return { ok: true }
}

// ── เจ้าของร้านจัดการหมอ ──────────────────────────────────────────────────────

export async function reviewVetDoc(vetId: string, kind: 'bank' | 'cert', path: string, approve: boolean, note?: string): Promise<ActionResult> {
  const user = await getAcuUser()
  if (!user?.isAdmin || !UUID.test(vetId) || (kind !== 'bank' && kind !== 'cert')) return fail(DENIED)
  // ผูกกับ path ของรูปที่เจ้าของเห็นอยู่ — หมอส่งรูปใหม่เข้ามาระหว่างเปิดดู จะไม่หลุดอนุมัติไปด้วย
  const { data } = await createAdminClient().from('acu_vets').update({
    [`${kind}_status`]: approve ? 'approved' : 'rejected',
    [`${kind}_note`]: approve ? null : text(note, 300),
    ...(approve ? {} : { accepting: false }),
  }).eq('user_id', vetId).eq(`${kind}_doc_path`, path).select('user_id')
  if (!data?.length) return fail('หมอเพิ่งส่งเอกสารใหม่ เปิดหน้าใหม่แล้วตรวจอีกครั้ง')
  done()
  return { ok: true }
}

export async function setSharePct(vetId: string, pct: string): Promise<ActionResult> {
  const user = await getAcuUser()
  if (!user?.isAdmin || !UUID.test(vetId)) return fail(DENIED)
  const n = num(pct)
  if (n === null || Number.isNaN(n) || n > 100) return fail('ใส่ตัวเลข 0-100')
  const { error } = await createAdminClient().from('acu_vets').update({ share_pct: n }).eq('user_id', vetId)
  if (error) return fail('บันทึกไม่สำเร็จ')
  done()
  return { ok: true }
}
