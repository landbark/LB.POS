import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { canUseExpress, isAcuVet } from '@/lib/roles'
import { primaryCustomerHost } from '@/lib/staff-host'
import type { AcuCase, AcuPayout, AcuVet } from './types'

/**
 * ฝังเข็มตามบ้าน — ประตูเดียวที่เข้าถึงตาราง acu_*
 *
 * ตารางพวกนี้ไม่มี policy ให้ใครเลย ทุกอย่างวิ่งผ่าน service role ในไฟล์นี้กับ actions.ts
 * จึงต้องเช็คเองทุกครั้งว่า "คนนี้คือใคร และงานนี้เป็นของเขาไหม" ก่อนแตะข้อมูล
 */

export const ACU_BUCKET = 'acu-docs'

export interface AcuUser {
  userId: string
  name: string | null
  role: string
  /** หมอฝังเข็ม (คนนอก) — เห็นเฉพาะงานของตัวเอง */
  isVet: boolean
  isAdmin: boolean
}

/** คนที่ใช้เมนูนี้ได้ = เจ้าของร้าน + หมอของร้าน + หมอฝังเข็ม ที่บัญชียังเปิดใช้งาน — แคชเชียร์ไม่เห็นเลย */
export async function getAcuUser(): Promise<AcuUser | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: p } = await supabase.from('profiles').select('role, name, active').eq('id', user.id).maybeSingle()
  if (!p || p.active !== true) return null
  if (!canUseExpress(p.role)) return null
  return { userId: user.id, name: p.name, role: p.role, isVet: isAcuVet(p.role), isAdmin: p.role === 'admin' }
}

export async function requireAcuUser(): Promise<AcuUser> {
  const user = await getAcuUser()
  if (!user) redirect('/login')
  return user
}

const CASE_SELECT = `*,
  customers(id, name, full_name, phone, address),
  pets(*),
  vet:profiles!acu_cases_vet_id_fkey(name)`

/** งานหนึ่งใบ — หมอเปิดได้เฉพาะของตัวเอง คนอื่นได้ null เหมือนไม่มีอยู่ */
export async function getCase(user: AcuUser, id: string): Promise<AcuCase | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  let q = createAdminClient().from('acu_cases').select(CASE_SELECT).eq('id', id)
  if (user.isVet) q = q.eq('vet_id', user.userId)
  const { data } = await q.maybeSingle()
  return (data as unknown as AcuCase | null) ?? null
}

export async function listCases(
  user: AcuUser,
  opts: { status?: string[]; limit?: number; ascending?: boolean; petId?: string } = {},
): Promise<AcuCase[]> {
  let q = createAdminClient()
    .from('acu_cases')
    .select(CASE_SELECT)
    .order('scheduled_at', { ascending: opts.ascending ?? false })
    .limit(opts.limit ?? 200)
  if (user.isVet) q = q.eq('vet_id', user.userId)
  if (opts.status) q = q.in('status', opts.status)
  if (opts.petId) q = q.eq('pet_id', opts.petId)
  const { data } = await q
  return (data as unknown as AcuCase[] | null) ?? []
}

/** ข้อมูลหมอ — เข้ามาครั้งแรกยังไม่มีแถว สร้างให้ด้วยค่าเริ่มต้น */
export async function getOwnVet(user: AcuUser): Promise<AcuVet> {
  const admin = createAdminClient()
  const { data } = await admin.from('acu_vets').select('*').eq('user_id', user.userId).maybeSingle()
  if (data) return data as AcuVet
  await admin.from('acu_vets').upsert(
    { user_id: user.userId, display_name: user.name },
    { onConflict: 'user_id', ignoreDuplicates: true },
  )
  const { data: created, error } = await admin.from('acu_vets').select('*').eq('user_id', user.userId).single()
  if (error) throw new Error(error.message)
  return created as AcuVet
}

export type VetWithProfile = AcuVet & { profile_name: string }

/** หมอฝังเข็มทุกคนที่บัญชียังเปิดอยู่ (คนที่ยังไม่เคยล็อกอินจะยังไม่มีชื่อในนี้) */
export async function listVets(): Promise<VetWithProfile[]> {
  const admin = createAdminClient()
  const { data: profiles } = await admin
    .from('profiles').select('id, name').eq('role', 'acu_vet').eq('active', true).order('name')
  const ids = (profiles ?? []).map((p) => p.id)
  if (ids.length === 0) return []
  await admin.from('acu_vets').upsert(
    (profiles ?? []).map((p) => ({ user_id: p.id, display_name: p.name })),
    { onConflict: 'user_id', ignoreDuplicates: true },
  )
  const { data: vets } = await admin.from('acu_vets').select('*').in('user_id', ids)
  const nameById = new Map((profiles ?? []).map((p) => [p.id, p.name as string]))
  return ((vets ?? []) as AcuVet[]).map((v) => ({ ...v, profile_name: nameById.get(v.user_id) ?? '' }))
}

/** ลูกค้าที่หมอคนนี้ดูแลอยู่ */
export async function vetCustomerIds(vetId: string): Promise<string[]> {
  const { data } = await createAdminClient().from('acu_vet_customers').select('customer_id').eq('vet_id', vetId).limit(1000)
  return (data ?? []).map((r) => r.customer_id)
}

export async function vetHasCustomer(vetId: string, customerId: string): Promise<boolean> {
  const { data } = await createAdminClient()
    .from('acu_vet_customers').select('customer_id').eq('vet_id', vetId).eq('customer_id', customerId).maybeSingle()
  return !!data
}

export interface MonthRow { vet_id: string; month: string; jobs: number; treatment: number; travel: number; share: number }
export interface Balance { share: number; confirmed: number; pending: number; owed: number }

/** ยอดสะสม: ส่วนแบ่งของงานที่เสร็จแล้วทั้งหมด − ที่โอนเข้าร้านและยืนยันแล้ว */
export async function getTotals(vetId?: string): Promise<{ months: MonthRow[]; balance: (vetId: string) => Balance }> {
  const admin = createAdminClient()
  let m = admin.rpc('acu_monthly').select('*')
  let p = admin.rpc('acu_paid').select('*')
  if (vetId) {
    m = m.eq('vet_id', vetId)
    p = p.eq('vet_id', vetId)
  }
  const [{ data: monthly, error: e1 }, { data: paid, error: e2 }] = await Promise.all([m, p])
  if (e1 || e2) throw new Error((e1 ?? e2)!.message)
  const months = ((monthly ?? []) as MonthRow[]).map((r) => ({
    ...r, jobs: Number(r.jobs), treatment: Number(r.treatment), travel: Number(r.travel), share: Number(r.share),
  }))
  const paidRows = (paid ?? []) as { vet_id: string; confirmed: number; pending: number }[]
  return {
    months,
    balance: (id) => {
      const share = months.filter((r) => r.vet_id === id).reduce((s, r) => s + r.share, 0)
      const row = paidRows.find((r) => r.vet_id === id)
      const confirmed = Number(row?.confirmed ?? 0)
      return { share, confirmed, pending: Number(row?.pending ?? 0), owed: Math.round((share - confirmed) * 100) / 100 }
    },
  }
}

export async function listPayouts(opts: { vetId?: string; status?: string; limit?: number } = {}): Promise<AcuPayout[]> {
  let q = createAdminClient().from('acu_payouts').select('*').order('created_at', { ascending: false }).limit(opts.limit ?? 50)
  if (opts.vetId) q = q.eq('vet_id', opts.vetId)
  if (opts.status) q = q.eq('status', opts.status)
  const { data } = await q
  const rows = (data ?? []) as AcuPayout[]
  const urls = await signedUrls(rows.map((r) => r.slip_path))
  return rows.map((r) => ({ ...r, slip_url: r.slip_path ? urls.get(r.slip_path) ?? null : null }))
}

/** ไฟล์ทั้งหมดอยู่ในบัคเก็ตส่วนตัว — ออกลิงก์ชั่วคราว 1 ชม. หลังเช็คสิทธิ์แล้วเท่านั้น */
export async function signedUrls(paths: (string | null | undefined)[]): Promise<Map<string, string>> {
  const list = [...new Set(paths.filter((p): p is string => !!p))]
  if (list.length === 0) return new Map()
  const { data } = await createAdminClient().storage.from(ACU_BUCKET).createSignedUrls(list, 60 * 60)
  return new Map((data ?? []).flatMap((s) => (s.path && s.signedUrl ? [[s.path, s.signedUrl] as const] : [])))
}

/** ลิงก์ที่ส่งให้ลูกค้าทาง LINE — อยู่บนโดเมนลูกค้า ไม่ใช่โดเมนหลังร้าน */
export function publicLink(token: string): string {
  const origin = process.env.NODE_ENV === 'production' ? `https://${primaryCustomerHost()}` : 'http://localhost:3000'
  return `${origin}/acu/${token}`
}
