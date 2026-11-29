/**
 * นัดฉีดวัคซีน ↔ วันครบกำหนดในประวัติวัคซีน (pet_vaccinations.next_due_date)
 *
 * สองที่นี้ไม่มีคอลัมน์ผูกกัน — จับคู่ด้วย "สัตว์ตัวเดียวกัน + วันเดียวกัน + นัดประเภท vaccine ที่ยังไม่มา"
 * หนึ่งวันมีนัดวัคซีนได้นัดเดียว ฉีดหลายเข็มก็รวมชื่อไว้ในหมายเหตุนัดนั้น
 *
 * วันที่ทั้งหมดเป็น 'YYYY-MM-DD' ตามเวลาเครื่อง เหมือนช่องเลือกเวลานัด (AppointmentSlotPicker)
 * และหน้านัดหมาย
 */
import type { createClient } from '@/lib/supabase/client'

type Supabase = ReturnType<typeof createClient>

const PREFIX = 'ฉีดวัคซีน: '

function dayRange(date: string) {
  const start = new Date(`${date}T00:00`)
  const end = new Date(start)
  end.setDate(end.getDate() + 1)
  return { from: start.toISOString(), to: end.toISOString() }
}

const hhmm = (iso: string) => {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** เติมชื่อวัคซีนที่ยังไม่มีเข้าไปในหมายเหตุนัด — "ฉีดวัคซีน: A, B" */
export function mergeVaccineNotes(notes: string | null, names: string[]): string {
  const cur = (notes ?? '').trim()
  const missing = names.filter((n) => n && !cur.includes(n))
  if (missing.length === 0) return cur || `${PREFIX}${names.join(', ')}`
  if (!cur) return `${PREFIX}${missing.join(', ')}`
  if (cur.startsWith(PREFIX) && !cur.includes('\n')) return `${cur}, ${missing.join(', ')}`
  return `${cur}\n${PREFIX}${missing.join(', ')}`
}

async function findVaccineAppt(supabase: Supabase, petId: string, date: string) {
  const { from, to } = dayRange(date)
  const { data } = await supabase
    .from('appointments')
    .select('id, scheduled_at, notes')
    .eq('pet_id', petId)
    .eq('type', 'vaccine')
    .eq('status', 'scheduled')
    .gte('scheduled_at', from)
    .lt('scheduled_at', to)
    .order('scheduled_at')
    .limit(1)
    .maybeSingle()
  return data as { id: string; scheduled_at: string; notes: string | null } | null
}

/**
 * ให้มีนัดฉีดวัคซีนวันนี้ของสัตว์ตัวนี้ — มีอยู่แล้วก็เติมชื่อวัคซีนเข้านัดเดิม (คงเวลาเดิมไว้)
 * ไม่มีก็สร้างใหม่ตามเวลาที่เลือก · created = true ให้คนเรียกส่ง Telegram แจ้งเจ้าของ
 */
export async function ensureVaccineAppointment(
  supabase: Supabase,
  opts: { petId: string; date: string; time: string; names: string[]; vetId: string | null; visitId: string | null; userId: string | null },
): Promise<{ id: string; created: boolean; time: string } | { error: string }> {
  const existing = await findVaccineAppt(supabase, opts.petId, opts.date)
  if (existing) {
    const notes = mergeVaccineNotes(existing.notes, opts.names)
    if (notes !== (existing.notes ?? '')) {
      const { error } = await supabase.from('appointments').update({ notes }).eq('id', existing.id)
      if (error) return { error: error.message }
    }
    return { id: existing.id, created: false, time: hhmm(existing.scheduled_at) }
  }

  const { data: pet } = await supabase.from('pets').select('customer_id').eq('id', opts.petId).maybeSingle()
  const { data, error } = await supabase
    .from('appointments')
    .insert({
      pet_id: opts.petId,
      customer_id: pet?.customer_id ?? null,
      vet_id: opts.vetId || null,
      scheduled_at: new Date(`${opts.date}T${opts.time}`).toISOString(),
      type: 'vaccine',
      notes: mergeVaccineNotes(null, opts.names),
      visit_id: opts.visitId,
      created_by: opts.userId || null,
    })
    .select('id')
    .maybeSingle()
  if (error || !data) return { error: error?.message ?? 'insert failed' }
  return { id: data.id, created: true, time: opts.time }
}

/** แจ้งเจ้าของทาง Telegram — ล้มเหลวก็ไม่เป็นไร นัดบันทึกไปแล้ว */
export function notifyAppointmentCreated(appointmentId: string) {
  fetch('/api/notify/appointment-created', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ appointmentId }),
  }).catch(() => {})
}

/**
 * เลื่อนวันครบกำหนดในประวัติวัคซีนแล้ว → ย้ายนัดวัคซีนของวันเดิมตามไป (เวลาเดิม)
 *
 * ย้ายเฉพาะตอนไม่มีเข็มไหนของสัตว์ตัวนี้ยังครบกำหนดวันเดิมอยู่ — ไม่งั้นเข็มที่เหลือจะไม่มีนัด
 * ถ้าวันใหม่มีนัดวัคซีนอยู่แล้ว รวมหมายเหตุเข้านัดนั้นแล้วยกเลิกนัดเดิม ไม่ให้วันเดียวมีสองนัด
 * คืนค่า true ถ้ามีนัดถูกย้าย/รวม
 */
export async function moveVaccineAppointment(supabase: Supabase, petId: string, oldDate: string, newDate: string): Promise<boolean> {
  if (!oldDate || !newDate || oldDate === newDate) return false
  const old = await findVaccineAppt(supabase, petId, oldDate)
  if (!old) return false

  const { count } = await supabase
    .from('pet_vaccinations')
    .select('id', { count: 'exact', head: true })
    .eq('pet_id', petId)
    .eq('next_due_date', oldDate)
  if ((count ?? 0) > 0) return false

  const target = await findVaccineAppt(supabase, petId, newDate)
  if (target) {
    const names = (old.notes ?? '').replace(PREFIX, '').split(',').map((s) => s.trim()).filter(Boolean)
    await supabase.from('appointments').update({ notes: mergeVaccineNotes(target.notes, names) }).eq('id', target.id)
    await supabase.from('appointments').update({ status: 'cancelled' }).eq('id', old.id)
    return true
  }

  const { error } = await supabase
    .from('appointments')
    .update({ scheduled_at: new Date(`${newDate}T${hhmm(old.scheduled_at)}`).toISOString() })
    .eq('id', old.id)
  return !error
}

/**
 * เลื่อนนัดวัคซีนในหน้านัดหมายแล้ว → ขยับวันครบกำหนดของเข็มที่นัดวันเดิมตามไป
 * ไม่งั้นระบบเตือนวัคซีน (Dashboard / Telegram) ยังนับจากวันเก่า แล้วบอกเจ้าของคนละวันกับนัด
 */
export async function syncVaccineDueDates(supabase: Supabase, petId: string, oldDate: string, newDate: string) {
  if (!oldDate || !newDate || oldDate === newDate) return
  await supabase.from('pet_vaccinations').update({ next_due_date: newDate }).eq('pet_id', petId).eq('next_due_date', oldDate)
}
