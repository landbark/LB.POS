import { createAdminClient } from '@/lib/supabase/admin'
import { sumByMethod, type PaidTransaction } from '@/lib/payments'
import { checkChannels } from '@/lib/shiftCash'
import { dueVaccinations, graceDaysFrom, groupDueByPet } from '@/lib/vaccines'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { isOwnMoney, CHANNEL_LABEL, totalsByChannelGroup, type ChannelGroup } from '@/lib/salesChannel'
import type { SalesChannel } from '@/lib/types'

const MAX_ITEMS_PER_SECTION = 15

interface LowStockItem {
  name: string
  total: number
  minStock: number
  unit: string
}

interface ExpiryItem {
  name: string
  lotNumber: string | null
  quantity: number
  unit: string
  expiryDate: string
}

export interface StockAlerts {
  lowStock: LowStockItem[]
  expiring: ExpiryItem[]
  expired: ExpiryItem[]
  expiryDays: number
}

interface ProductWithLots {
  name: string
  unit: string
  min_stock: number
  product_lots: { lot_number: string | null; quantity: number; expiry_date: string | null }[]
}

const todayThai = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })

const dateTh = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().split('T')[0]
}

export async function gatherStockAlerts(
  admin: ReturnType<typeof createAdminClient>,
  expiryDays: number
): Promise<StockAlerts> {
  const { data } = await admin
    .from('products')
    .select('name, unit, min_stock, product_lots(lot_number, quantity, expiry_date)')
    .eq('active', true)
    // ค่าบริการไม่มีสต็อค — ไม่งั้นจะขึ้นเตือน "สต็อคต่ำ" ทุกวัน
    .eq('is_service', false)

  const products = (data ?? []) as ProductWithLots[]
  const today = todayThai()
  const expiryLimit = addDays(today, expiryDays)

  const lowStock: LowStockItem[] = []
  const expiring: ExpiryItem[] = []
  const expired: ExpiryItem[] = []

  for (const p of products) {
    const lots = p.product_lots ?? []
    const total = lots.reduce((sum, lot) => sum + lot.quantity, 0)

    // เกณฑ์เดียวกับ badge สต็อคต่ำในหน้าสินค้า
    if (total <= p.min_stock) {
      lowStock.push({ name: p.name, total, minStock: p.min_stock, unit: p.unit })
    }

    for (const lot of lots) {
      if (lot.quantity <= 0 || !lot.expiry_date) continue
      const item: ExpiryItem = {
        name: p.name,
        lotNumber: lot.lot_number,
        quantity: lot.quantity,
        unit: p.unit,
        expiryDate: lot.expiry_date,
      }
      if (lot.expiry_date < today) expired.push(item)
      else if (lot.expiry_date <= expiryLimit) expiring.push(item)
    }
  }

  lowStock.sort((a, b) => a.total - b.total)
  expiring.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))
  expired.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))

  return { lowStock, expiring, expired, expiryDays }
}

// ---- นัดหมายพรุ่งนี้ ----

const APPOINTMENT_TYPE_TH: Record<string, string> = {
  checkup: 'ตรวจรักษา',
  vaccine: 'ฉีดวัคซีน',
  surgery: 'ผ่าตัด',
  follow_up: 'ติดตามอาการ',
  other: 'อื่นๆ',
}

interface AppointmentReminder {
  time: string
  petName: string
  ownerName: string | null
  ownerPhone: string | null
  type: string
  notes: string | null
}

// นัดหมายของวันที่ระบุ (YYYY-MM-DD เวลาไทย) — แปลงเป็น UTC ไว้ query scheduled_at (timestamptz)
export async function gatherAppointmentsOn(
  admin: ReturnType<typeof createAdminClient>,
  date: string
): Promise<AppointmentReminder[]> {
  // ไทย = UTC+7 → 00:00 ของวันนั้น (ไทย) = 17:00 ของวันก่อนหน้า (UTC)
  const startUtc = new Date(`${date}T00:00:00+07:00`).toISOString()
  const endUtc = new Date(`${addDays(date, 1)}T00:00:00+07:00`).toISOString()

  const { data } = await admin
    .from('appointments')
    .select('scheduled_at, type, notes, pets(name), customers(name, phone)')
    .eq('status', 'scheduled')
    .gte('scheduled_at', startUtc)
    .lt('scheduled_at', endUtc)
    .order('scheduled_at')

  return (data ?? []).map((a) => {
    const pet = a.pets as unknown as { name: string } | null
    const owner = a.customers as unknown as { name: string; phone: string } | null
    return {
      time: new Date(a.scheduled_at).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' }),
      petName: pet?.name ?? '—',
      ownerName: owner?.name ?? null,
      ownerPhone: owner?.phone ?? null,
      type: a.type,
      notes: a.notes,
    }
  })
}

export function buildAppointmentMessage(
  appointments: AppointmentReminder[],
  { date, heading }: { date: string; heading: string }
): string | null {
  if (appointments.length === 0) return null

  const headerDate = new Date(`${date}T00:00:00`).toLocaleDateString('th-TH', {
    day: 'numeric', month: 'short', year: '2-digit',
  })

  const lines = appointments.map((a) => {
    const who = [a.ownerName, a.ownerPhone].filter(Boolean).join(' ')
    return `• ${a.time} — ${a.petName} (${APPOINTMENT_TYPE_TH[a.type] ?? a.type})${who ? ` · ${who}` : ''}${a.notes ? `\n   ${a.notes}` : ''}`
  })

  return [`${heading} (${headerDate}) — ${appointments.length} นัด`, ...capped(lines)].join('\n')
}

// ---- วัคซีนครบกำหนด ----

interface VaccineDueRow {
  pet_id: string
  vaccine_name: string
  dose_date: string
  next_due_date: string | null
  pets: { name: string; active: boolean; customers: { name: string; phone: string } | null } | null
}

// วัคซีนที่ครบกำหนดกระตุ้นภายใน 7 วัน + ที่เพิ่งเลยกำหนด (เลยนานกว่า graceDays แล้วเลิกเตือน)
export async function gatherDueVaccines(admin: ReturnType<typeof createAdminClient>, graceDays?: number) {
  // วัคซีนสะสมโตขึ้นทุกปี — .limit() ไม่ช่วย เซิร์ฟเวอร์ตัดที่ 1000 แถวอยู่ดี ต้องไล่ทีละหน้า
  const data = await fetchAll((from, to) =>
    admin
      .from('pet_vaccinations')
      .select('pet_id, vaccine_name, dose_date, next_due_date, pets!inner(name, active, customers(name, phone))')
      .eq('pets.active', true)
      .order('id')
      .range(from, to)
  )

  const rows = data as unknown as VaccineDueRow[]
  return dueVaccinations(rows, todayThai(), 7, graceDays)
}

export function buildVaccineMessage(due: Awaited<ReturnType<typeof gatherDueVaccines>>): string | null {
  if (due.length === 0) return null

  // รวมตามสัตว์ — ตัวเดียวมักครบหลายเข็มพร้อมกัน แยกบรรทัดแล้วโทรตามซ้ำและโดน capped() ตัดทิ้งเร็ว
  const pets = groupDueByPet(due)

  const lines = pets.map((g) => {
    const pet = g.doses[0].row.pets
    const owner = [pet?.customers?.name, pet?.customers?.phone].filter(Boolean).join(' ')
    const tag = g.overdue ? '⚠️เกินกำหนด' : '⏰'
    const doses = g.doses
      .map((d) => `${d.row.vaccine_name}${d.row.next_due_date ? ` (${dateTh(d.row.next_due_date)})` : ''}`)
      .join('\n     ')
    return `• ${tag} ${pet?.name ?? '—'}\n     ${doses}${owner ? `\n   ${owner}` : ''}`
  })

  return [`💉 LANDBARK วัคซีนครบกำหนด — ${pets.length} ตัว (${due.length} เข็ม)`, ...capped(lines)].join('\n')
}

/** ตัดรายการยาว ๆ ให้เหลือเท่าที่อ่านไหว — รายละเอียดทั้งหมดดูในเว็บเอา */
function capped(lines: string[]): string[] {
  const shown = lines.slice(0, MAX_ITEMS_PER_SECTION)
  const more = lines.length - shown.length
  return more > 0 ? [...shown, `  …และอีก ${more} รายการ`] : shown
}

function section(title: string, lines: string[]): string {
  return [`${title} (${lines.length} รายการ)`, ...capped(lines)].join('\n')
}

export function buildAlertMessage(alerts: StockAlerts): string | null {
  const { lowStock, expiring, expired, expiryDays } = alerts
  if (lowStock.length === 0 && expiring.length === 0 && expired.length === 0) return null

  const headerDate = new Date().toLocaleDateString('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })

  const sections: string[] = [`🐾 LANDBARK แจ้งเตือนสต็อค (${headerDate})`]

  if (expired.length > 0) {
    sections.push(section('❌ หมดอายุแล้ว', expired.map(
      (i) => `• ${i.name}${i.lotNumber ? ` [${i.lotNumber}]` : ''} — ${i.quantity} ${i.unit} หมดอายุ ${dateTh(i.expiryDate)}`
    )))
  }
  if (expiring.length > 0) {
    sections.push(section(`⏰ ใกล้หมดอายุใน ${expiryDays} วัน`, expiring.map(
      (i) => `• ${i.name}${i.lotNumber ? ` [${i.lotNumber}]` : ''} — ${i.quantity} ${i.unit} หมดอายุ ${dateTh(i.expiryDate)}`
    )))
  }
  if (lowStock.length > 0) {
    sections.push(section('🔴 สต็อคต่ำ', lowStock.map(
      (i) => `• ${i.name} — เหลือ ${i.total} ${i.unit} (ขั้นต่ำ ${i.minStock})`
    )))
  }

  return sections.join('\n\n')
}

// ---- Telegram delivery ----

const telegramApi = (method: string) =>
  `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`

// Telegram รับข้อความละไม่เกิน 4096 "ตัวอักษร" (ไม่ใช่ไบต์ — ภาษาไทยจึงไม่ได้เสียเปรียบ)
// ยาวเกินแล้วมันปฏิเสธทั้งก้อน ไม่ได้ตัดให้ ข้อความทั้งฉบับจะหายไปเฉย ๆ
const TELEGRAM_MAX_CHARS = 4096
/** เผื่อที่ให้ป้าย "(1/2)" ที่ต่อท้ายตอนหั่น */
const SPLIT_BUDGET = 3900

/** หั่นตามบรรทัด ไม่ตัดกลางรายการ — บรรทัดเดียวที่ยาวเกินจริง ๆ ค่อยตัดดิบ */
export function splitForTelegram(text: string, budget = SPLIT_BUDGET): string[] {
  if ([...text].length <= TELEGRAM_MAX_CHARS) return [text]

  const parts: string[] = []
  let buffer = ''

  const flush = () => { if (buffer) { parts.push(buffer); buffer = '' } }

  for (const line of text.split('\n')) {
    if ([...line].length > budget) {
      flush()
      const chars = [...line]
      for (let i = 0; i < chars.length; i += budget) parts.push(chars.slice(i, i + budget).join(''))
      continue
    }
    if ([...buffer].length + [...line].length + 1 > budget) flush()
    buffer = buffer ? `${buffer}\n${line}` : line
  }
  flush()

  return parts
}

async function postMessage(chatId: string, text: string) {
  const res = await fetch(telegramApi('sendMessage'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
  })
  const data = await res.json()
  if (!data.ok) throw new Error(`Telegram (${chatId}): ${data.description ?? res.status}`)
}

export async function sendTelegramMessage(chatId: string, text: string) {
  if (!process.env.TELEGRAM_BOT_TOKEN) throw new Error('ยังไม่ได้ตั้งค่า TELEGRAM_BOT_TOKEN')

  const parts = splitForTelegram(text)
  for (const [i, part] of parts.entries()) {
    await postMessage(chatId, parts.length > 1 ? `${part}\n\n(${i + 1}/${parts.length})` : part)
  }
}

export interface SendResult {
  sent: boolean
  reason?: 'disabled' | 'no_recipients' | 'nothing_to_alert'
  recipients?: number
  failed?: number
  counts?: { lowStock: number; expiring: number; expired: number }
}

// ใช้ร่วมกันทั้ง cron และปุ่มทดสอบ — sendWhenEmpty: ส่งข้อความยืนยันแม้ไม่มีรายการ (โหมดทดสอบ)
export async function sendStockAlerts(
  { ignoreDisabled = false, sendWhenEmpty = false } = {}
): Promise<SendResult> {
  const admin = createAdminClient()

  const [{ data: settings }, { data: recipients }] = await Promise.all([
    admin.from('notify_settings').select('*').eq('id', 1).maybeSingle(),
    admin.from('telegram_recipients').select('chat_id').eq('approved', true),
  ])

  if (!ignoreDisabled && settings?.enabled === false) {
    return { sent: false, reason: 'disabled' }
  }

  // สรุปรอบเช้ารวมสต็อก+นัด+วัคซีน ไม่มีเรื่องเงิน — ส่งทุกคนที่อนุมัติแล้วไม่แยก role
  const chatIds = (recipients ?? []).map((r) => r.chat_id)
  if (chatIds.length === 0) return { sent: false, reason: 'no_recipients' }

  const today = todayThai()
  const tomorrow = addDays(today, 1)
  const [alerts, todayAppointments, tomorrowAppointments, vaccineDue] = await Promise.all([
    gatherStockAlerts(admin, settings?.expiry_days ?? 30),
    gatherAppointmentsOn(admin, today),
    gatherAppointmentsOn(admin, tomorrow),
    gatherDueVaccines(admin, graceDaysFrom(settings)),
  ])
  const counts = {
    lowStock: alerts.lowStock.length,
    expiring: alerts.expiring.length,
    expired: alerts.expired.length,
  }

  // รวมแจ้งเตือนสต็อค + นัดพรุ่งนี้ + วัคซีนครบกำหนด ไว้ในข้อความเดียว (ส่งถ้ามีอย่างใดอย่างหนึ่ง)
  const parts = [
    // นัดวันนี้ขึ้นก่อน — เป็นสิ่งที่ต้องลงมือทำภายในวัน
    buildAppointmentMessage(todayAppointments, { date: today, heading: '📅 LANDBARK นัดหมายวันนี้' }),
    buildAlertMessage(alerts),
    buildAppointmentMessage(tomorrowAppointments, { date: tomorrow, heading: '🗓️ นัดหมายพรุ่งนี้' }),
    buildVaccineMessage(vaccineDue),
  ].filter(Boolean) as string[]
  let message: string | null = parts.length > 0 ? parts.join('\n\n———\n\n') : null
  if (!message) {
    if (!sendWhenEmpty) return { sent: false, reason: 'nothing_to_alert', counts }
    message = '🐾 LANDBARK — ทดสอบแจ้งเตือนสำเร็จ ✅\nตอนนี้ไม่มีสินค้าสต็อคต่ำ/ใกล้หมดอายุ และไม่มีนัดหมายวันนี้/พรุ่งนี้'
  }

  const results = await Promise.allSettled(chatIds.map((id) => sendTelegramMessage(id, message!)))
  const failed = results.filter((r) => r.status === 'rejected').length

  return { sent: true, recipients: chatIds.length, failed, counts }
}

// ---- แจ้งเตือนทันเหตุการณ์ (ออเดอร์ใหม่ / สลิป / ปิดกะ / สรุปยอดวัน) ----

export type NotifyEvent =
  | 'new_order' | 'payment_slip' | 'new_appointment' | 'shift_close' | 'shift_open' | 'daily_sales'
  | 'sale' | 'purchase_order' | 'stock_received' | 'receipt_cancelled' | 'product_return'
  | 'member_link' | 'stock_count_edit' | 'lazada_unbilled' | 'leave_request'

const EVENT_COLUMN: Record<NotifyEvent, string> = {
  new_order: 'notify_new_order',
  payment_slip: 'notify_payment_slip',
  new_appointment: 'notify_new_appointment',
  shift_close: 'notify_shift_close',
  shift_open: 'notify_shift_open',
  daily_sales: 'notify_daily_sales',
  sale: 'notify_sale',
  purchase_order: 'notify_purchase_order',
  stock_received: 'notify_stock_received',
  receipt_cancelled: 'notify_receipt_cancelled',
  product_return: 'notify_product_return',
  member_link: 'notify_member_link',
  stock_count_edit: 'notify_stock_count_edit',
  // ยังไม่มีคอลัมน์นี้ใน notify_settings — ไม่มีคอลัมน์ = เปิดไว้เสมอ
  lazada_unbilled: 'notify_lazada_unbilled',
  // ไม่มีคอลัมน์ใน notify_settings = เปิดไว้เสมอ
  leave_request: 'notify_leave_request',
}

export type RecipientRole = 'owner' | 'staff' | 'vet'

export const RECIPIENT_ROLE_LABEL: Record<RecipientRole, string> = {
  owner: 'เจ้าของ',
  staff: 'พนักงาน',
  vet: 'สัตวแพทย์',
}

// ใครได้ข้อความเรื่องไหน — ยอดขาย/เงินในกะ ส่งเจ้าของอย่างเดียว, นัดหมายส่งหมอด้วย
const EVENT_ROLES: Record<NotifyEvent, readonly RecipientRole[]> = {
  new_order: ['owner', 'staff'],
  payment_slip: ['owner', 'staff'],
  new_appointment: ['owner', 'staff', 'vet'],
  shift_close: ['owner'],
  // เงินในเก๊ะเช้านี้ไม่ตรงกับที่กะเมื่อวานเหลือไว้ — เรื่องเงินหาย ส่งเจ้าของคนเดียว
  shift_open: ['owner'],
  daily_sales: ['owner'],
  sale: ['owner'],
  purchase_order: ['owner', 'staff'],
  stock_received: ['owner', 'staff'],
  // ยกเลิกบิล/รับคืนของเป็นเงินออกจากร้าน — เจ้าของต้องเห็นทุกใบ ไม่ใช่มารู้ตอนปิดกะ
  receipt_cancelled: ['owner'],
  product_return: ['owner'],
  // ลูกค้ามักยืนรออยู่หน้าร้านตอนขอผูก — พนักงานที่อยู่ตรงนั้นต้องเห็นด้วย ไม่ใช่เจ้าของคนเดียว
  member_link: ['owner', 'staff'],
  // คำขอแก้ผลนับของรอบที่ปรับสต็อกแล้ว — คนที่อนุมัติได้คือเจ้าของร้านคนเดียว
  stock_count_edit: ['owner'],
  // พนักงานคือคนที่ต้องไปเปิดบิล — ส่งให้เห็นด้วย ไม่ใช่เจ้าของคนเดียว
  lazada_unbilled: ['owner', 'staff'],
  // คนอนุมัติวันลาคือเจ้าของร้าน
  leave_request: ['owner'],
}

/** role ของผู้รับ — รองรับข้อมูลเก่าที่ยังมีแต่ธง is_owner (ก่อนรัน migration) */
export function recipientRole(r: { recipient_role?: string | null; is_owner?: boolean | null }): RecipientRole {
  if (r.recipient_role === 'owner' || r.recipient_role === 'staff' || r.recipient_role === 'vet') {
    return r.recipient_role
  }
  return r.is_owner ? 'owner' : 'staff'
}

/** ลิงก์กลับเข้าหลังร้าน — ตั้ง NEXT_PUBLIC_SITE_URL บน Vercel ไว้ให้ลิงก์ในข้อความกดได้ */
export function adminLink(path: string): string {
  const origin = (process.env.NEXT_PUBLIC_SITE_URL ?? '').replace(/\/$/, '')
  return origin ? `\n${origin}${path}` : ''
}

/**
 * ส่งแจ้งเตือนเหตุการณ์ให้ผู้รับที่อนุมัติแล้ว
 * ไม่ throw ออกไปเด็ดขาด — แจ้งเตือนล้มเหลวต้องไม่ทำให้ลูกค้าสั่งของไม่ได้
 * dedupeKey: กันส่งซ้ำตอน Vercel retry (ใช้ PK ของ notify_log กันชนกัน)
 */
export async function notifyEvent(
  event: NotifyEvent,
  text: string,
  { dedupeKey }: { dedupeKey?: string } = {}
): Promise<void> {
  try {
    if (!process.env.TELEGRAM_BOT_TOKEN) return
    const admin = createAdminClient()

    // select('*') กันพังช่วงก่อนรัน migration (คอลัมน์ notify_* อาจยังไม่มี)
    const { data } = await admin.from('notify_settings').select('*').eq('id', 1).maybeSingle()
    const settings = data as Record<string, unknown> | null

    if (settings?.enabled === false) return
    // ยังไม่ได้รัน migration → คอลัมน์ไม่มี = undefined, ถือว่าเปิด
    if (settings?.[EVENT_COLUMN[event]] === false) return

    if (dedupeKey) {
      const { error } = await admin.from('notify_log').insert({ event_key: dedupeKey })
      if (error) return // ชน PK = เคยส่งไปแล้ว
    }

    // select('*') กันพังช่วงก่อนรัน migration (คอลัมน์ is_owner อาจยังไม่มี)
    const { data: recipients } = await admin
      .from('telegram_recipients')
      .select('*')
      .eq('approved', true)

    // ไม่มี fallback ตั้งใจ: ถ้ายังไม่มีใครเป็นเจ้าของ ข้อความเรื่องเงินจะไม่ถูกส่ง
    // ดีกว่าเผลอส่งยอดขายให้พนักงาน — หน้าแจ้งเตือนจะขึ้นเตือนให้ไปตั้งเอง
    const roles = EVENT_ROLES[event]
    const list = (recipients ?? []).filter((r) => roles.includes(recipientRole(r)))

    const chatIds = list.map((r) => r.chat_id)
    if (chatIds.length === 0) return

    await Promise.allSettled(chatIds.map((id) => sendTelegramMessage(id, text)))
  } catch {
    // แจ้งเตือนเป็นงานเสริม — เงียบไว้ ไม่ให้ล้มงานหลัก
  }
}

const baht = (n: number) => `฿${n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const timeThai = () =>
  new Date().toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' })

export interface NewOrderInfo {
  orderNumber: string
  orderId: string
  customerName: string | null
  total: number
  itemCount: number
  fulfillment: 'delivery' | 'pickup'
  province?: string | null
  note?: string | null
}

export function buildNewOrderMessage(o: NewOrderInfo): string {
  const where = o.fulfillment === 'pickup' ? '🏠 รับที่ร้าน' : `🚚 จัดส่ง${o.province ? ` · ${o.province}` : ''}`
  return [
    `🛒 ออเดอร์ออนไลน์ใหม่ — ${o.orderNumber}`,
    `${o.customerName ?? 'ลูกค้า'} · ${o.itemCount} รายการ · ${baht(o.total)}`,
    where,
    ...(o.note ? [`📝 ${o.note}`] : []),
    `⏰ ${timeThai()} น. — รอลูกค้าชำระเงิน`,
  ].join('\n') + adminLink(`/admin/orders/${o.orderId}`)
}

export function buildPaymentSlipMessage(o: {
  orderNumber: string
  orderId: string
  customerName: string | null
  total: number
}): string {
  return [
    `💸 ลูกค้าแจ้งโอนแล้ว — ${o.orderNumber}`,
    `${o.customerName ?? 'ลูกค้า'} · ${baht(o.total)}`,
    `⏰ ${timeThai()} น. — รอตรวจสลิปและยืนยันออเดอร์`,
  ].join('\n') + adminLink(`/admin/orders/${o.orderId}`)
}

export interface NewAppointmentInfo {
  petName: string
  ownerName: string | null
  ownerPhone: string | null
  type: string
  scheduledAt: string
  notes: string | null
  createdBy: string | null
}

export function buildNewAppointmentMessage(a: NewAppointmentInfo): string {
  const when = new Date(a.scheduledAt).toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    weekday: 'short', day: 'numeric', month: 'short', year: '2-digit',
    hour: '2-digit', minute: '2-digit',
  })
  const who = [a.ownerName, a.ownerPhone].filter(Boolean).join(' ')

  return [
    '🗓️ นัดใหม่ถูกบันทึก',
    `${a.petName} (${APPOINTMENT_TYPE_TH[a.type] ?? a.type})`,
    `📅 ${when} น.`,
    ...(who ? [who] : []),
    ...(a.notes ? [`📝 ${a.notes}`] : []),
    ...(a.createdBy ? [`บันทึกโดย: ${a.createdBy}`] : []),
  ].join('\n') + adminLink('/admin/appointments')
}

export interface ShiftCloseInfo {
  closedBy: string | null
  expectedCash: number
  countedCash: number
  difference: number
  cashToOwner: number
  salesTotal: number
  txCount: number
  notes: string | null
  /** ยอดขายแยกตามช่องทางรับเงินในกะนี้ (เฉพาะหน้าร้าน) */
  byMethod?: Record<string, number>
  /** ยอดที่ควรเข้าบัญชี = โอน + QR */
  bankExpected?: number
  /** ยอดที่คนปิดกะเช็คได้จากแอปจริง · null = ไม่ได้เช็ค */
  bankActual?: number | null
}

export function buildShiftCloseMessage(s: ShiftCloseInfo): string {
  // เช็คยอดบัญชีมาด้วยแล้วต้องตัดสินจากสองฝั่งรวมกัน — เงินสดขาดเท่าที่บัญชีเกิน = กดช่องทางผิด ไม่ใช่เงินหาย
  const bankDiff = s.bankActual != null ? s.bankActual - (s.bankExpected ?? 0) : 0
  const { swapped, matched, total } = checkChannels(s.difference, bankDiff)
  const diffLine =
    swapped > 0
      ? `✅ เงินครบ — แต่ลงช่องทางผิด ${baht(swapped)}`
      : matched
        ? '✅ เงินตรงพอดี'
        : total > 0
          ? `🔵 เงินเกิน ${baht(total)}`
          : `🔴 เงินขาด ${baht(Math.abs(total))}`
  const methodLines = Object.entries(s.byMethod ?? {})
    .filter(([, amount]) => amount)
    .map(([method, amount]) => `  · ${PAYMENT_TH[method] ?? method}: ${baht(amount)}`)

  return [
    `🧾 ปิดกะแล้ว — ${timeThai()} น.`,
    `ผู้ปิดกะ: ${s.closedBy ?? '—'}`,
    '',
    `ยอดขายในกะ: ${baht(s.salesTotal)} (${s.txCount} บิล)`,
    ...methodLines,
    `เงินสดที่ควรมี: ${baht(s.expectedCash)}`,
    `นับได้จริง: ${baht(s.countedCash)}`,
    ...(s.bankActual != null
      ? [`เข้าบัญชีจริง: ${baht(s.bankActual)} (ในระบบ ${baht(s.bankExpected ?? 0)})`]
      : []),
    diffLine,
    // ติดลบ = วันที่เงินทอนขาดแล้วเจ้าของเอาเงินมาเติมเข้าเก๊ะ ไม่ใช่หยิบออก
    ...(s.cashToOwner > 0 ? [`👜 แยกให้เจ้าของ: ${baht(s.cashToOwner)}`] : []),
    ...(s.cashToOwner < 0 ? [`👜 เจ้าของเติมเงินทอนเข้าเก๊ะ: ${baht(-s.cashToOwner)}`] : []),
    ...(s.notes ? ['', `📝 ${s.notes}`] : []),
  ].join('\n') + adminLink('/admin/daily')
}

export interface ShiftOpenInfo {
  openedBy: string | null
  /** เงินที่กะที่แล้วเหลือไว้ */
  carry: number
  carryClosedAt: string
  carryCounted: number
  toOwner: number
  /** เงินสดสุทธิที่ขยับหลังปิดกะ */
  pending: number
  pendingBills: number
  /** ที่มาของ pending แยกทาง — ติดลบ = ออกจากเก๊ะ */
  pendingParts?: { label: string; amount: number }[]
  expected: number
  counted: number
  /** counted − expected · บวก = เกิน, ลบ = ขาด */
  diff: number
  reason: string
}

/**
 * เงินในเก๊ะเช้านี้ไม่ตรงกับที่กะเมื่อวานเหลือไว้
 *
 * ต้องเด้งเช้าวันนั้นเลย เพราะคนที่ปิดกะเมื่อคืนยังจำได้ว่าทอนใครไปเท่าไหร่ แลกแบงค์กับใคร
 * ถามตอนสิ้นเดือนไม่มีใครตอบได้ และตอนปิดกะเย็นนี้ยอดจะขึ้นว่าตรงพอดี เพราะส่วนต่างถูกซึม
 * เข้าไปในยอดตั้งต้นแล้ว — ไม่เด้งตอนนี้ก็ไม่มีจังหวะอื่นให้รู้อีก
 */
export function buildShiftOpenMessage(s: ShiftOpenInfo): string {
  const short = (iso: string) =>
    new Date(iso).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' })
  return [
    `${s.diff < 0 ? '🔴' : '🔵'} เปิดกะแล้ว — เงินในเก๊ะไม่ตรง ${timeThai()} น.`,
    `ผู้เปิดกะ: ${s.openedBy ?? '—'}`,
    '',
    `ยกมาจากกะที่แล้ว: ${baht(s.carry)}`,
    `  · ปิดกะ ${short(s.carryClosedAt)} นับได้ ${baht(s.carryCounted)}` +
      (s.toOwner > 0 ? ` − แยกให้เจ้าของ ${baht(s.toOwner)}` : '') +
      (s.toOwner < 0 ? ` + เจ้าของเติมเข้า ${baht(-s.toOwner)}` : ''),
    ...(s.pending !== 0 || (s.pendingParts?.length ?? 0) > 0
      ? [
          `เงินสดที่ขยับหลังปิดกะ: ${baht(s.pending)}`,
          // แยกทางให้เห็น — "ขาด ฿25" ที่มีเงินหยิบออก ฿25 บันทึกไว้แล้วคือเรื่องคนละเรื่องกับเงินหาย
          ...(s.pendingParts ?? []).map(
            (x) =>
              `  · ${x.label} ${x.amount < 0 ? '−' : ''}${baht(Math.abs(x.amount))}` +
              (x.label === 'ขายเงินสด' && s.pendingBills ? ` (${s.pendingBills} บิล)` : ''),
          ),
        ]
      : []),
    `เงินที่ควรมีเช้านี้: ${baht(s.expected)}`,
    `นับได้จริง: ${baht(s.counted)}`,
    s.diff < 0 ? `🔴 ขาด ${baht(-s.diff)}` : `🔵 เกิน ${baht(s.diff)}`,
    ...(s.reason ? ['', `📝 ${s.reason}`] : []),
  ].join('\n') + adminLink('/admin/shift')
}

/** สรุปยอดขายของวัน (เวลาไทย) สำหรับ cron รอบเย็น */
export async function gatherDailySales(admin: ReturnType<typeof createAdminClient>, date: string) {
  const startISO = new Date(`${date}T00:00:00+07:00`).toISOString()
  const endISO = new Date(`${addDays(date, 1)}T00:00:00+07:00`).toISOString()

  const [{ data: completed }, { data: cancelled }, { data: items }] = await Promise.all([
    admin
      .from('transactions')
      .select('total, sales_channel, payment_method, transaction_payments(method, amount)')
      .eq('status', 'completed')
      .gte('created_at', startISO)
      .lt('created_at', endISO),
    admin
      .from('transactions')
      .select('total, sales_channel')
      .eq('status', 'cancelled')
      .gte('cancelled_at', startISO)
      .lt('cancelled_at', endISO),
    admin
      .from('transaction_items')
      .select('base_quantity, subtotal, product_id, products(name), transactions!inner(status, created_at)')
      .eq('transactions.status', 'completed')
      .gte('transactions.created_at', startISO)
      .lt('transactions.created_at', endISO),
  ])

  // ขายผ่านแพลตฟอร์มไม่ใช่เงินที่ร้านได้จริง (โดนหักค่าธรรมเนียม/ค่าส่ง) — แยกไปอีกบรรทัด
  // ไม่รวมในยอดขายรวม/วิธีชำระ ให้ตรงกับหน้า /admin/daily
  const tx = (completed ?? []).filter((t) => isOwnMoney(t.sales_channel))
  const platformTx = (completed ?? []).filter((t) => !isOwnMoney(t.sales_channel))
  const cancelledOwn = (cancelled ?? []).filter((t) => isOwnMoney(t.sales_channel))
  const total = tx.reduce((s, t) => s + t.total, 0)

  const byMethodMap = sumByMethod(tx as PaidTransaction[])

  const platformMap: Record<string, { amount: number; count: number }> = {}
  for (const t of platformTx) {
    const c = (platformMap[t.sales_channel] ??= { amount: 0, count: 0 })
    c.amount += t.total
    c.count += 1
  }

  // รวมตาม product_id ไม่ใช่ชื่อ — สินค้าคนละตัวที่ชื่อซ้ำกันต้องแยกแถว (ให้ตรงกับหน้า /admin/daily)
  const sellerMap: Record<string, { name: string; qty: number; revenue: number }> = {}
  for (const it of (items ?? []) as unknown as {
    base_quantity: number
    subtotal: number
    product_id: string
    products: { name: string } | null
  }[]) {
    const s = (sellerMap[it.product_id] ??= {
      name: it.products?.name ?? 'สินค้าที่ถูกลบ',
      qty: 0,
      revenue: 0,
    })
    s.qty += it.base_quantity
    s.revenue += it.subtotal
  }

  // เรียงตามจำนวนชิ้นเหมือนหน้า /admin/daily — คนละเกณฑ์แล้วอันดับไม่ตรงกัน คนอ่านงง
  const bestSellers = Object.values(sellerMap)
    .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)
    .slice(0, 5)

  return {
    date,
    total,
    txCount: tx.length,
    // แยก หน้าร้าน / ออกบูธ / ออนไลน์ ให้ตรงกับหน้า /admin/daily (นับทุกบิล รวมแพลตฟอร์ม)
    byGroup: totalsByChannelGroup(completed ?? []),
    byMethod: Object.entries(byMethodMap).map(([method, amount]) => ({ method, amount })),
    platform: Object.entries(platformMap)
      .map(([channel, v]) => ({ channel, ...v }))
      .sort((a, b) => b.amount - a.amount),
    cancelledCount: cancelledOwn.length,
    cancelledTotal: cancelledOwn.reduce((s, t) => s + t.total, 0),
    bestSellers,
  }
}

const GROUP_EMOJI: Record<ChannelGroup, string> = {
  store: '🏪',
  booth: '🎪',
  online: '🌐',
}

const PAYMENT_TH: Record<string, string> = {
  cash: 'เงินสด',
  transfer: 'โอนเงิน',
  card: 'บัตรเครดิต',
  qr: 'QR Code',
}

export function buildDailySalesMessage(s: Awaited<ReturnType<typeof gatherDailySales>>): string | null {
  if (s.txCount === 0 && s.cancelledCount === 0) return null

  const label = new Date(`${s.date}T00:00:00+07:00`).toLocaleDateString('th-TH', {
    timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short',
  })

  const lines = [
    `📊 สรุปยอดขายวันนี้ (${label})`,
    '',
    `💰 ยอดขายรวม ${baht(s.total)} · ${s.txCount} บิล`,
  ]

  if (s.byMethod.length > 0) {
    lines.push(...s.byMethod
      .sort((a, b) => b.amount - a.amount)
      .map((m) => `   • ${PAYMENT_TH[m.method] ?? m.method} ${baht(m.amount)}`))
  }

  // ขายทางไหนมาบ้าง — เฉพาะกลุ่มที่มีบิลวันนั้น (วันไม่ออกบูธไม่ต้องมีบรรทัดศูนย์บาท)
  const groupsWithSales = s.byGroup.filter((g) => g.count > 0)
  if (groupsWithSales.length > 1) {
    lines.push('', '🧭 แยกช่องทาง (ยอดตามราคาที่ลงบิล)')
    lines.push(...groupsWithSales.map((g) =>
      `   • ${GROUP_EMOJI[g.group]} ${g.label} ${baht(g.amount)} · ${g.count} บิล`))
  }

  // ยอดแพลตฟอร์มแยกไว้ล่างสุดของบล็อกยอด — POS ตัดสต็อกให้เท่านั้น เงินจริงดูสรุปของแพลตฟอร์ม
  if (s.platform.length > 0) {
    lines.push('', '🛒 ขายผ่านแพลตฟอร์ม (ไม่รวมยอดข้างบน)')
    lines.push(...s.platform.map((p) =>
      `   • ${CHANNEL_LABEL[p.channel as SalesChannel] ?? p.channel} ${baht(p.amount)} · ${p.count} บิล`))
  }

  if (s.cancelledCount > 0) {
    lines.push('', `❌ ยกเลิก ${s.cancelledCount} บิล (${baht(s.cancelledTotal)})`)
  }

  if (s.bestSellers.length > 0) {
    lines.push('', '🏆 ขายดีวันนี้')
    lines.push(...s.bestSellers.map((b, i) => `   ${i + 1}. ${b.name} — ${b.qty} ชิ้น ${baht(b.revenue)}`))
  }

  return lines.join('\n') + adminLink('/admin/daily')
}

export interface SaleInfo {
  transactionNumber: string
  total: number
  itemCount: number
  paymentLabel: string
  channelLabel: string | null
  cashier: string | null
  customer: string | null
  /** บิลที่คีย์ย้อนหลัง — วันเวลาที่ขายจริง (ดู lib/backdate) · null = บิลปกติ */
  soldAt?: string | null
}

export function buildSaleMessage(s: SaleInfo): string {
  const lines = [
    `🧾 ขายแล้ว ${s.transactionNumber}`,
    `ยอด ${baht(s.total)} · ${s.itemCount} รายการ`,
    `รับเงิน: ${s.paymentLabel}${s.channelLabel ? ` · ${s.channelLabel}` : ''}`,
  ]
  if (s.customer) lines.push(`ลูกค้า: ${s.customer}`)
  if (s.cashier) lines.push(`พนักงาน: ${s.cashier}`)
  // บิลย้อนหลังต้องบอกทั้งสองเวลา ไม่งั้นเจ้าของเห็นแจ้งเตือนตอนดึกแล้วคิดว่ามีคนขายของอยู่
  if (s.soldAt) {
    lines.push(`↩ คีย์ย้อนหลัง — ขายจริง ${s.soldAt} น.`)
  }
  lines.push(`เวลา ${timeThai()} น.`)
  return lines.join('\n') + adminLink('/admin/documents')
}

export interface PurchaseInfo {
  purchaseNumber: string
  supplier: string | null
  itemCount: number
  totalCost: number
  by: string | null
}

export function buildPurchaseOrderMessage(p: PurchaseInfo): string {
  return [
    `📝 ใบสั่งซื้อใหม่ ${p.purchaseNumber}`,
    `ซัพพลายเออร์: ${p.supplier ?? 'ไม่ระบุ'}`,
    `${p.itemCount} รายการ · ทุนรวม ${baht(p.totalCost)}`,
    p.by ? `บันทึกโดย: ${p.by}` : null,
    `เวลา ${timeThai()} น.`,
  ].filter(Boolean).join('\n') + adminLink('/admin/receiving')
}

export function buildStockReceivedMessage(p: PurchaseInfo): string {
  return [
    `📦 รับของเข้าสต็อกแล้ว ${p.purchaseNumber}`,
    `ซัพพลายเออร์: ${p.supplier ?? 'ไม่ระบุ'}`,
    `${p.itemCount} รายการ · ทุนรวม ${baht(p.totalCost)}`,
    p.by ? `รับโดย: ${p.by}` : null,
    `เวลา ${timeThai()} น.`,
  ].filter(Boolean).join('\n') + adminLink('/admin/inventory')
}

export interface CancelInfo {
  transactionNumber: string
  total: number
  /** เงินที่คืนลูกค้าไป — บิลที่จ่ายด้วยเครดิตบางส่วนจะน้อยกว่ายอดบิล */
  refundLabel: string
  restocked: boolean
  reason: string | null
  by: string | null
  customer: string | null
  /** วันที่ขายจริงของบิลที่ถูกยกเลิก — บิลข้ามวันต้องเห็นชัด ยอดของวันนั้นจะขยับ */
  soldAt: string
  /** true = บิลไม่ได้ขายวันนี้ (ยกเลิกข้ามวัน ยอดวันเก่า/VAT เดือนเก่าเปลี่ยนย้อนหลัง) */
  crossDay: boolean
}

export function buildCancelMessage(c: CancelInfo): string {
  const lines = [
    `🚫 ยกเลิกใบเสร็จ ${c.transactionNumber}`,
    `ยอด ${baht(c.total)} · คืนเงิน: ${c.refundLabel}`,
    c.restocked ? '📦 คืนของเข้าสต็อกแล้ว' : '⚠️ ไม่ได้คืนของเข้าสต็อก',
  ]
  if (c.customer) lines.push(`ลูกค้า: ${c.customer}`)
  if (c.reason) lines.push(`เหตุผล: ${c.reason}`)
  if (c.by) lines.push(`ยกเลิกโดย: ${c.by}`)
  // ยกเลิกบิลของวันก่อนทำให้ยอดขายวันนั้นกับ VAT เดือนนั้นเปลี่ยนย้อนหลัง — ต้องเตือนให้รู้ตัว
  if (c.crossDay) {
    lines.push(`⚠️ บิลของ ${c.soldAt} — ยอดขายวันนั้นและ VAT เดือนนั้นเปลี่ยนย้อนหลัง`)
  }
  lines.push(`เวลา ${timeThai()} น.`)
  return lines.join('\n') + adminLink('/admin/documents')
}

export interface ReturnInfo {
  returnNumber: string
  transactionNumber: string
  /** บิลใหม่ที่เกิดจากการเปลี่ยนสินค้า · null = คืนของล้วน */
  exchangeNumber: string | null
  itemLines: string[]
  returnValue: number
  /** ส่วนที่หักกับบิลใหม่ */
  offsetAmount: number
  /** ส่วนที่คืนลูกค้าเป็นเงิน/เครดิต */
  refundAmount: number
  refundLabel: string | null
  /** เงินที่ลูกค้าจ่ายเพิ่มในบิลใหม่ (บวก = เก็บเพิ่ม) */
  extraPaid: number
  restocked: boolean
  reason: string | null
  by: string | null
  customer: string | null
}

export function buildReturnMessage(r: ReturnInfo): string {
  const lines = [
    r.exchangeNumber
      ? `🔄 เปลี่ยนสินค้า ${r.returnNumber}`
      : `↩️ รับคืนสินค้า ${r.returnNumber}`,
    `บิลเดิม ${r.transactionNumber}${r.exchangeNumber ? ` → บิลใหม่ ${r.exchangeNumber}` : ''}`,
    '',
    '📥 ของที่รับคืน',
    ...r.itemLines.slice(0, MAX_ITEMS_PER_SECTION).map((l) => `   • ${l}`),
  ]
  if (r.itemLines.length > MAX_ITEMS_PER_SECTION) {
    lines.push(`   … อีก ${r.itemLines.length - MAX_ITEMS_PER_SECTION} รายการ`)
  }
  lines.push('', `มูลค่าที่รับคืน ${baht(r.returnValue)}`)
  if (r.offsetAmount > 0) lines.push(`หักกับบิลใหม่ ${baht(r.offsetAmount)}`)
  if (r.extraPaid > 0) lines.push(`💰 ลูกค้าจ่ายเพิ่ม ${baht(r.extraPaid)}`)
  if (r.refundAmount > 0) lines.push(`💸 คืนลูกค้า ${baht(r.refundAmount)}${r.refundLabel ? ` (${r.refundLabel})` : ''}`)
  lines.push(r.restocked ? '📦 คืนของเข้าสต็อกแล้ว' : '⚠️ ไม่ได้คืนของเข้าสต็อก')
  if (r.customer) lines.push(`ลูกค้า: ${r.customer}`)
  if (r.reason) lines.push(`เหตุผล: ${r.reason}`)
  if (r.by) lines.push(`ทำโดย: ${r.by}`)
  lines.push(`เวลา ${timeThai()} น.`)
  return lines.join('\n') + adminLink('/admin/documents?tab=return')
}

export interface StockCountEditRequestInfo {
  countNumber: string
  countName: string | null
  productName: string
  unit: string
  from: number
  to: number
  /** ส่วนต่างที่จะปรับเข้าสต็อกถ้าอนุมัติ (+ เพิ่ม / - ลด) */
  stockDelta: number
  by: string | null
  path: string
}

/** คำขอแก้ผลนับที่ปรับสต็อกไปแล้ว — ต้องบอกให้ชัดว่าอนุมัติแล้วสต็อกจะขยับเท่าไหร่ */
export function buildStockCountEditMessage(r: StockCountEditRequestInfo): string {
  const delta = r.stockDelta > 0 ? `+${r.stockDelta}` : String(r.stockDelta)
  return [
    '📝 ขอแก้ผลนับสต็อก (รออนุมัติ)',
    `รอบ: ${r.countName ? `${r.countName} · ` : ''}${r.countNumber}`,
    `สินค้า: ${r.productName}`,
    `นับได้: ${r.from} → ${r.to} ${r.unit}`,
    `อนุมัติแล้วสต็อกจะขยับ ${delta} ${r.unit}`,
    r.by ? `ผู้ขอ: ${r.by}` : null,
    `เวลา ${timeThai()} น.`,
  ]
    .filter(Boolean)
    .join('\n') + adminLink(r.path)
}
