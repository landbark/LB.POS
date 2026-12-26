// ฝังเข็มตามบ้าน — ชนิดข้อมูล ค่าคงที่ และสูตรเงิน (ใช้ได้ทั้งฝั่ง server และ client)
// กติกาทั้งหมดบังคับซ้ำที่ DB: supabase-migration-home-acu.sql

import type { Customer, Pet } from '@/lib/types'

export const MIN_FEE = 2000
export const MIN_FIXED_TRAVEL = 500
export const DEFAULT_SHARE_PCT = 15

export type AcuCaseStatus = 'offered' | 'accepted' | 'confirmed' | 'done' | 'declined' | 'cancelled'
export type DocStatus = 'none' | 'pending' | 'approved' | 'rejected'
export type PayMethod = 'transfer' | 'cash'

export const CASE_STATUS: Record<AcuCaseStatus, { label: string; tone: string }> = {
  offered: { label: 'รอหมอตอบรับ', tone: 'bg-amber-50 text-amber-700' },
  accepted: { label: 'รอมัดจำ', tone: 'bg-orange-50 text-orange-700' },
  confirmed: { label: 'นัดแล้ว', tone: 'bg-blue-50 text-blue-700' },
  done: { label: 'เสร็จแล้ว', tone: 'bg-green-50 text-green-700' },
  declined: { label: 'หมอไม่รับ', tone: 'bg-gray-100 text-gray-500' },
  cancelled: { label: 'ยกเลิก', tone: 'bg-gray-100 text-gray-500' },
}

export const DOC_STATUS: Record<DocStatus, { label: string; tone: string }> = {
  none: { label: 'ยังไม่ส่ง', tone: 'bg-gray-100 text-gray-500' },
  pending: { label: 'รอเจ้าของร้านตรวจ', tone: 'bg-amber-50 text-amber-700' },
  approved: { label: 'อนุมัติแล้ว', tone: 'bg-green-50 text-green-700' },
  rejected: { label: 'ไม่ผ่าน', tone: 'bg-red-50 text-red-700' },
}

export const THAI_BANKS = [
  'กสิกรไทย', 'ไทยพาณิชย์', 'กรุงเทพ', 'กรุงไทย', 'กรุงศรีอยุธยา', 'ทหารไทยธนชาต (ttb)', 'ออมสิน',
  'ธ.ก.ส.', 'อาคารสงเคราะห์', 'ยูโอบี', 'ซีไอเอ็มบี ไทย', 'แลนด์ แอนด์ เฮ้าส์', 'เกียรตินาคินภัทร',
  'ทิสโก้', 'ไอซีบีซี (ไทย)', 'อิสลามแห่งประเทศไทย', 'พร้อมเพย์',
]

export interface AcuVet {
  user_id: string
  display_name: string | null
  phone: string | null
  license_no: string | null
  photo_path: string | null
  accepting: boolean
  fee: number
  travel_mode: 'distance' | 'fixed'
  travel_fixed_fee: number | null
  share_pct: number
  bank_name: string | null
  bank_account_no: string | null
  bank_account_name: string | null
  bank_doc_path: string | null
  bank_status: DocStatus
  bank_note: string | null
  cert_doc_path: string | null
  cert_status: DocStatus
  cert_note: string | null
}

export interface AcuCase {
  id: string
  case_number: string
  public_token: string
  customer_id: string
  pet_id: string
  vet_id: string
  visit_id: string | null
  scheduled_at: string
  address: string | null
  map_url: string | null
  symptoms: string | null
  status: AcuCaseStatus
  status_note: string | null
  treatment_fee: number
  travel_fee: number
  distance_km: number | null
  total: number
  deposit_amount: number
  deposit_slip_path: string | null
  deposit_submitted_at: string | null
  deposit_received_at: string | null
  deposit_note: string | null
  final_method: PayMethod | null
  final_amount: number | null
  done_at: string | null
  share_pct: number
  share_amount: number
  created_at: string
  customers?: Pick<Customer, 'id' | 'name' | 'full_name' | 'phone' | 'address'> | null
  pets?: Pet | null
  vet?: { name: string } | null
}

export interface AcuPayout {
  id: string
  vet_id: string
  amount: number
  slip_path: string | null
  note: string | null
  status: 'pending' | 'confirmed' | 'rejected'
  reject_reason: string | null
  reviewed_at: string | null
  created_at: string
  slip_url?: string | null
}

export type PointSide = 'L' | 'R' | 'B' | null
export type PointTech = 'DN' | 'EA' | 'AQ' | 'MX' | 'LS'

export interface AcuPoint {
  code: string
  side: PointSide
  tech: PointTech
  note?: string
}

export const TECHS: { value: PointTech; label: string; short: string }[] = [
  { value: 'DN', label: 'เข็มแห้ง (Dry needle)', short: 'เข็มแห้ง' },
  { value: 'EA', label: 'กระตุ้นไฟฟ้า (Electro)', short: 'ไฟฟ้า' },
  { value: 'AQ', label: 'ฉีดเข้าจุด (Aqua)', short: 'ฉีด' },
  { value: 'MX', label: 'รมยา (Moxa)', short: 'รมยา' },
  { value: 'LS', label: 'เลเซอร์ (Laser)', short: 'เลเซอร์' },
]

export const SIDES: { value: 'L' | 'R' | 'B' | ''; label: string }[] = [
  { value: 'B', label: 'สองข้าง' },
  { value: 'L', label: 'ซ้าย' },
  { value: 'R', label: 'ขวา' },
  { value: '', label: 'กลางลำตัว' },
]

export const CONSTITUTIONS = [
  { value: 'wood', label: 'ไม้ (Wood)' },
  { value: 'fire', label: 'ไฟ (Fire)' },
  { value: 'earth', label: 'ดิน (Earth)' },
  { value: 'metal', label: 'ทอง (Metal)' },
  { value: 'water', label: 'น้ำ (Water)' },
]

export interface AcuRecord {
  tongue: string | null
  pulse: string | null
  pattern: string | null
  constitution: string | null
  points: AcuPoint[]
  needle_count: number | null
  duration_min: number | null
  ea_setting: string | null
  aqua_solution: string | null
  pain_before: number | null
  pain_after: number | null
  response: string | null
  next_plan: string | null
}

/** อนุมัติบัญชี + ใบ certificate ครบ และเปิดรับงาน — ถึงจะส่งงานให้ได้ */
export const docsApproved = (v: Pick<AcuVet, 'bank_status' | 'cert_status'>) =>
  v.bank_status === 'approved' && v.cert_status === 'approved'
export const isReady = (v: Pick<AcuVet, 'bank_status' | 'cert_status' | 'accepting'>) =>
  v.accepting && docsApproved(v)

/** ค่าเดินทาง: 50 + 8 บาท/กม. ไป-กลับ (สูตรเดิม) หรือราคาเหมาที่หมอตั้งเอง */
export function travelFee(v: Pick<AcuVet, 'travel_mode' | 'travel_fixed_fee'>, km: number | null): number {
  if (v.travel_mode === 'fixed') return Number(v.travel_fixed_fee ?? MIN_FIXED_TRAVEL)
  return km == null ? 0 : Math.round(50 + 8 * 2 * km)
}

export const defaultDeposit = (total: number) => Math.round(total / 2)

/** ยอดที่เก็บวันงาน — หักเฉพาะมัดจำที่หมอยืนยันว่าเงินเข้าแล้ว */
export function amountDue(total: number, deposit: number, received: boolean): number {
  return Math.round((total - (received ? deposit : 0)) * 100) / 100
}

export const baht = (n: number | string | null | undefined) =>
  '฿' + Number(n ?? 0).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })

export const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit',
  }) + ' น.'

/** timestamptz → ค่าของ <input type="datetime-local"> ตามเวลาไทย */
export const toLocalInput = (iso: string) =>
  new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString().slice(0, 16)

export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }
