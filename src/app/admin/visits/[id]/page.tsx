import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchLots, getCatalog, withLots } from '@/lib/catalog'
import { isClinicOnly } from '@/lib/clinic'
import VisitDetail from './VisitDetail'
import { graceDaysFrom } from '@/lib/vaccines'
import type { ClinicDocument, VisitAttachment } from '@/lib/types'

export default async function VisitPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  const { data: visit } = await supabase
    .from('visits')
    .select(`
      *,
      pets(*, customers(id, name, phone)),
      customers(id, name, phone),
      vet:profiles!visits_vet_id_fkey(name),
      visit_items(*, products(id, name, unit, price, is_service, is_vaccine, booster_type, booster_interval_days, label_name, label_name_en, indication, indication_en, brand, drug_form, categories(is_vaccine))),
      visit_diagnoses(id, visit_id, diagnosis_id, created_at, diagnoses(*))
    `)
    .eq('id', id)
    .single()

  if (!visit) notFound()

  // ใบของงานฝังเข็มตามบ้าน (กดมาจากประวัติสัตว์) — เปิดในหน้าของมันเอง หน้านี้มีปุ่มส่งเก็บเงินเข้าร้าน
  if (visit.kind === 'home_acu') {
    const { data: acuCase } = await createAdminClient().from('acu_cases').select('id').eq('visit_id', id).maybeSingle()
    if (acuCase) redirect(`/admin/acu/cases/${acuCase.id}/treat`)
  }

  const [catalog, lots, { data: history }, { data: vaccinations }, { data: vaccines }, { data: diagnosisCatalog }, { data: profile }, { data: notifySettings }, { data: attachmentRows }, { data: docs }] = await Promise.all([
    // หน้านี้โหลดใหม่ทุกครั้งที่กดบันทึก — ตัวสินค้าใช้สำเนา ดึงสดแค่สต็อก (ดู lib/catalog)
    getCatalog(supabase),
    fetchLots(supabase),
    // ประวัติการรักษาครั้งก่อนของสัตว์ตัวนี้
    supabase
      .from('visits')
      .select('id, visit_number, visit_date, diagnosis, treatment, weight, healthy, visit_diagnoses(diagnoses(*))')
      .eq('pet_id', visit.pet_id)
      .neq('id', id)
      .order('visit_date', { ascending: false })
      .limit(10),
    supabase.from('pet_vaccinations').select('*').eq('pet_id', visit.pet_id).order('dose_date', { ascending: false }),
    supabase.from('vaccines').select('*').order('name'),
    supabase.from('diagnoses').select('*').order('name'),
    supabase.from('profiles').select('role').eq('id', user?.id ?? '').single(),
    // เลยกำหนดเกินกี่วันแล้วเลิกขึ้นแถบเตือนวัคซีน — ตั้งไว้ที่หน้าแจ้งเตือน
    supabase.from('notify_settings').select('*').eq('id', 1).maybeSingle(),
    // รูปแนบ — แยก query ไว้ ไม่ embed ในก้อนบน เพื่อให้หน้านี้ยังเปิดได้ถ้ายังไม่ได้รัน migration
    supabase.from('visit_attachments').select('*').eq('visit_id', id).order('created_at'),
    // เอกสารคลินิกของสัตว์ตัวนี้ (ติดตาม HN ไม่ใช่ติดใบตรวจ) — แยก query เผื่อยังไม่ได้รัน migration
    supabase
      .from('clinic_documents')
      .select('*')
      .eq('pet_id', visit.pet_id)
      .order('created_at', { ascending: false })
      .limit(20),
  ])

  // รูปแนบอยู่ในบัคเก็ตส่วนตัว — ต้องออก URL ชั่วคราวด้วย service role (แบบเดียวกับสลิปโอนเงิน)
  const rawAttachments = (attachmentRows ?? []) as VisitAttachment[]
  let attachments: VisitAttachment[] = rawAttachments
  if (rawAttachments.length > 0) {
    const { data: signed } = await createAdminClient()
      .storage.from('visit-attachments')
      .createSignedUrls(rawAttachments.map((a) => a.path), 60 * 60 * 2)
    const urlByPath = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]))
    attachments = rawAttachments.map((a) => ({ ...a, url: urlByPath.get(a.path) ?? null }))
  }

  // ช่องสั่งจ่ายค้นได้แค่บริการกับของคลินิก (ดู matchProducts ใน VisitDetail) ของเพ็ทช็อปไม่ต้องส่งไป browser
  const products = withLots(
    catalog.filter((p) => p.active && (p.is_service || isClinicOnly(p))),
    lots,
  )

  // น้ำหนักครั้งก่อน — ไว้เทียบว่าขึ้นหรือลง
  const previous = (history ?? []).find((h) => h.weight != null)

  // PostgREST คืน relation แบบ many-to-one เป็น object แต่ type ที่ infer มาเป็น array — cast เหมือนหน้าอื่นในโปรเจกต์
  return (
    <VisitDetail
      visit={visit}
      products={products as never}
      history={history ?? []}
      previousWeight={previous ? { weight: previous.weight, date: previous.visit_date } : null}
      userId={user?.id ?? ''}
      role={profile?.role ?? 'cashier'}
      vaccinations={vaccinations ?? []}
      vaccines={vaccines ?? []}
      vaccineGraceDays={graceDaysFrom(notifySettings)}
      diagnosisCatalog={diagnosisCatalog ?? []}
      attachments={attachments}
      docs={(docs ?? []) as ClinicDocument[]}
    />
  )
}
