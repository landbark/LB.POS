'use server'

// ภาษีร้าน — เจ้าของเท่านั้น: เช็ค getAdmin() ทุกครั้ง และ RLS ของตาราง tax_* เป็น is_admin() อีกชั้น
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getAdmin } from '@/lib/require-staff'
import {
  NO_VENDOR,
  PAYMENT_METHODS,
  TAX_TX_COLUMNS,
  type MonthlyIncome,
  type MonthlySalary,
  type PaymentMethodKey,
  type TaxSettings,
  type TaxTransaction,
  type TaxTransactionStatus,
  type TaxTransactionType,
  type VendorSummary,
} from '@/lib/tax/types'

async function db() {
  if (!(await getAdmin())) throw new Error('เฉพาะเจ้าของร้านเท่านั้น')
  return createClient()
}

function revalidateTax() {
  revalidatePath('/admin/tax', 'layout')
}

function yearRange(year: number, month?: number) {
  const from = month ? `${year}-${String(month).padStart(2, '0')}-01` : `${year}-01-01`
  const to = month
    ? (month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`)
    : `${year + 1}-01-01`
  return { from, to }
}

export async function listTransactions(filters: {
  year?: number
  month?: number
  status?: TaxTransactionStatus
  vendor?: string
} = {}): Promise<TaxTransaction[]> {
  const supabase = await db()
  let query = supabase.from('tax_transactions').select(TAX_TX_COLUMNS).order('transaction_date', { ascending: false })
  if (filters.status) query = query.eq('status', filters.status)
  if (filters.vendor) {
    query = filters.vendor === NO_VENDOR ? query.is('vendor', null) : query.eq('vendor', filters.vendor)
  }
  if (filters.year) {
    const { from, to } = yearRange(filters.year, filters.month)
    query = query.gte('transaction_date', from).lt('transaction_date', to)
  }
  const { data, error } = await query
  if (error) throw error
  return data as TaxTransaction[]
}

export async function getTransaction(id: string): Promise<TaxTransaction | null> {
  const supabase = await db()
  const { data } = await supabase.from('tax_transactions').select(TAX_TX_COLUMNS).eq('id', id).maybeSingle()
  return (data as TaxTransaction | null) ?? null
}

export async function countByStatus(status: TaxTransactionStatus): Promise<number> {
  const supabase = await db()
  const { count } = await supabase
    .from('tax_transactions')
    .select('id', { count: 'exact', head: true })
    .eq('status', status)
  return count ?? 0
}

export interface TransactionInput {
  type: TaxTransactionType
  amount: number
  vendor?: string | null
  transaction_date: string
  category?: string | null
  description?: string | null
}

function clean(input: Partial<TransactionInput>) {
  const out: Record<string, unknown> = { ...input }
  if ('vendor' in input) out.vendor = input.vendor?.trim() || null
  if ('category' in input) out.category = input.category || null
  if ('description' in input) out.description = input.description?.trim() || null
  if ('amount' in input && !(Number(input.amount) > 0)) throw new Error('กรุณากรอกจำนวนเงิน')
  return out
}

export async function createTransaction(input: TransactionInput) {
  const supabase = await db()
  const { error } = await supabase.from('tax_transactions').insert({
    ...clean(input),
    source: 'manual',
    status: 'confirmed',
    confirmed_at: new Date().toISOString(),
  })
  if (error) throw new Error(error.message)
  revalidateTax()
}

export async function updateTransaction(id: string, input: Partial<TransactionInput>) {
  const supabase = await db()
  const { error } = await supabase.from('tax_transactions').update(clean(input)).eq('id', id)
  if (error) throw new Error(error.message)
  revalidateTax()
}

// คืนรายการรอตรวจถัดไปในรอบเดียว — ถ้าแยกไปเรียก list อีกรอบจะแข่งกับ revalidate แล้วบางทีไม่ไปต่อ
export async function confirmTransaction(id: string, input: Partial<TransactionInput>): Promise<{ nextPendingId: string | null }> {
  const supabase = await db()
  const { error } = await supabase
    .from('tax_transactions')
    .update({ ...clean(input), status: 'confirmed', confirmed_at: new Date().toISOString() })
    .eq('id', id)
  if (error) throw new Error(error.message)
  revalidateTax()

  const { data: next } = await supabase
    .from('tax_transactions')
    .select('id')
    .eq('status', 'pending')
    .order('transaction_date', { ascending: false })
    .limit(1)
  return { nextPendingId: next?.[0]?.id ?? null }
}

// ตัดสินเอกสารที่บอทพักไว้ว่าอาจซ้ำ
// separate — คนละรายการที่ยอดบังเอิญเท่ากัน: กลับเข้าคิวรอตรวจตามปกติ
// merge    — ชุดเดียวกัน เก็บใบเดิม: ลบใบใหม่ (ย้ายรูปไปใบเดิมก่อนถ้าใบเดิมไม่มีรูป)
// keep_new — ชุดเดียวกัน แต่ใบใหม่ชัดกว่า: เอารูปใบใหม่ไปแทนใบเดิม แล้วลบใบใหม่ (ยอด/วันที่/บริษัทของใบเดิมคงเดิม)
export async function resolveDuplicate(id: string, action: 'separate' | 'merge' | 'keep_new') {
  const supabase = await db()

  if (action === 'separate') {
    const { error } = await supabase.from('tax_transactions').update({ status: 'pending', duplicate_of: null }).eq('id', id)
    if (error) throw new Error(error.message)
    revalidateTax()
    return
  }

  const { data: dup, error: dupError } = await supabase
    .from('tax_transactions')
    .select('duplicate_of, receipt_image_url, items, ai_raw')
    .eq('id', id)
    .single()
  if (dupError) throw new Error(dupError.message)
  const fresh = dup as { duplicate_of: string | null; receipt_image_url: string | null; items: unknown; ai_raw: unknown }

  if (action === 'keep_new') {
    if (!fresh.duplicate_of) throw new Error('ไม่พบรายการเดิมแล้ว — เลือก "คนละรายการ" แทน')
    const { error } = await supabase
      .from('tax_transactions')
      // ใบใหม่ไม่มีรูปก็ห้ามลบรูปของใบเดิม
      .update({
        ...(fresh.receipt_image_url ? { receipt_image_url: fresh.receipt_image_url } : {}),
        items: fresh.items,
        ai_raw: fresh.ai_raw,
      })
      .eq('id', fresh.duplicate_of)
    if (error) throw new Error(error.message)
  } else if (fresh.duplicate_of && fresh.receipt_image_url) {
    const { data: target } = await supabase
      .from('tax_transactions')
      .select('receipt_image_url')
      .eq('id', fresh.duplicate_of)
      .maybeSingle()
    if (target && !target.receipt_image_url) {
      await supabase.from('tax_transactions').update({ receipt_image_url: fresh.receipt_image_url }).eq('id', fresh.duplicate_of)
    }
  }

  const { error } = await supabase.from('tax_transactions').delete().eq('id', id)
  if (error) throw new Error(error.message)
  revalidateTax()
}

export async function deleteTransaction(id: string) {
  const supabase = await db()
  const { error } = await supabase.from('tax_transactions').delete().eq('id', id)
  if (error) throw new Error(error.message)
  revalidateTax()
}

export async function getTaxSettings(): Promise<TaxSettings> {
  const supabase = await db()
  const { data, error } = await supabase.from('tax_settings').select('*').eq('id', 1).single()
  if (error) throw error
  return data as TaxSettings
}

export async function updateTaxSettings(input: {
  deduction_method: 'flat60' | 'actual'
  personal_allowance: number
  other_deductions: number
}) {
  const supabase = await db()
  const { error } = await supabase
    .from('tax_settings')
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq('id', 1)
  if (error) throw new Error(error.message)
  revalidateTax()
}

export async function getMonthlyIncome(year: number): Promise<MonthlyIncome[]> {
  const supabase = await db()
  const { data, error } = await supabase.from('tax_monthly_income').select('*').eq('year', year)
  if (error) throw error
  const byMonth = new Map((data as MonthlyIncome[]).map((r) => [r.month, r]))
  return Array.from({ length: 12 }, (_, i) => {
    const existing = byMonth.get(i + 1)
    const row = { year, month: i + 1 } as MonthlyIncome
    for (const m of PAYMENT_METHODS) row[m.key] = Number(existing?.[m.key] ?? 0)
    return row
  })
}

export async function saveMonthlyIncome(year: number, entries: (Record<PaymentMethodKey, number> & { month: number })[]) {
  const supabase = await db()
  const { error } = await supabase.from('tax_monthly_income').upsert(
    entries.map((e) => ({
      year,
      month: e.month,
      ...Object.fromEntries(PAYMENT_METHODS.map((m) => [m.key, e[m.key]])),
      updated_at: new Date().toISOString(),
    })),
    { onConflict: 'year,month' },
  )
  if (error) throw new Error(error.message)
  revalidateTax()
}

export async function getMonthlySalary(year: number): Promise<MonthlySalary[]> {
  const supabase = await db()
  const { data, error } = await supabase.from('tax_monthly_salary').select('*').eq('year', year)
  if (error) throw error
  const byMonth = new Map((data as MonthlySalary[]).map((r) => [r.month, r]))
  return Array.from({ length: 12 }, (_, i) => ({ year, month: i + 1, amount: Number(byMonth.get(i + 1)?.amount ?? 0) }))
}

export async function saveMonthlySalary(year: number, entries: { month: number; amount: number }[]) {
  const supabase = await db()
  const { error } = await supabase.from('tax_monthly_salary').upsert(
    entries.map((e) => ({ year, month: e.month, amount: e.amount, updated_at: new Date().toISOString() })),
    { onConflict: 'year,month' },
  )
  if (error) throw new Error(error.message)
  revalidateTax()
}

// ยอดรวมทั้งปีที่ใช้คำนวณภาษี: รายการที่ยืนยันแล้ว + ยอดขายรายเดือน + เงินเดือนพนักงาน
export async function getYearTotals(year: number) {
  const supabase = await db()
  const { from, to } = yearRange(year)
  const { data, error } = await supabase
    .from('tax_transactions')
    .select('type, amount')
    .eq('status', 'confirmed')
    .gte('transaction_date', from)
    .lt('transaction_date', to)
  if (error) throw error

  const rows = data as { type: TaxTransactionType; amount: number }[]
  const txIncome = rows.filter((r) => r.type === 'income').reduce((s, r) => s + Number(r.amount), 0)
  const txExpense = rows.filter((r) => r.type === 'expense').reduce((s, r) => s + Number(r.amount), 0)

  const [monthly, salary] = await Promise.all([getMonthlyIncome(year), getMonthlySalary(year)])
  const salesIncome = monthly.reduce((s, m) => s + PAYMENT_METHODS.reduce((sub, pm) => sub + Number(m[pm.key]), 0), 0)
  const salaryTotal = salary.reduce((s, m) => s + Number(m.amount), 0)

  return { income: txIncome + salesIncome, expense: txExpense + salaryTotal }
}

export async function getVendorSummary(year: number): Promise<VendorSummary[]> {
  const expenses = (await listTransactions({ year, status: 'confirmed' })).filter((t) => t.type === 'expense')
  const byVendor = new Map<string, VendorSummary>()
  for (const t of expenses) {
    const vendor = t.vendor?.trim() || NO_VENDOR
    const row = byVendor.get(vendor) ?? { vendor, total: 0, count: 0 }
    row.total += Number(t.amount)
    row.count += 1
    byVendor.set(vendor, row)
  }
  return [...byVendor.values()].sort((a, b) => b.total - a.total)
}

// ชื่อบริษัทที่เคยบันทึก (ใช้บ่อยขึ้นก่อน) — ให้ช่องบริษัทเลือกชื่อเดิม ไม่แตกเป็นหลายชื่อไทย/อังกฤษ
export async function getVendorNames(): Promise<string[]> {
  const supabase = await db()
  const { data, error } = await supabase.from('tax_transactions').select('vendor').eq('type', 'expense').not('vendor', 'is', null)
  if (error) throw error
  const byKey = new Map<string, { name: string; count: number }>()
  for (const row of data as { vendor: string | null }[]) {
    const vendor = row.vendor?.trim()
    if (!vendor) continue
    const key = vendor.toLowerCase().replace(/\s+/g, ' ')
    const entry = byKey.get(key) ?? { name: vendor, count: 0 }
    entry.count += 1
    byKey.set(key, entry)
  }
  return [...byKey.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'th'))
    .map((v) => v.name)
}

// รวมหลายชื่อบริษัท (ที่ AI อ่านมาไม่ตรงกัน) ให้เป็นชื่อเดียว — เลือก NO_VENDOR = ใส่ชื่อให้รายการที่ไม่มีบริษัท
export async function renameVendors(oldVendors: string[], newName: string): Promise<number> {
  const target = newName.trim()
  if (!target) throw new Error('ชื่อบริษัทห้ามว่าง')
  if (oldVendors.length === 0) return 0

  const supabase = await db()
  const { data, error } = await supabase.from('tax_transactions').select('id, vendor').eq('type', 'expense')
  if (error) throw new Error(error.message)

  const names = new Set(oldVendors.map((v) => v.trim()).filter(Boolean))
  const includeEmpty = names.has(NO_VENDOR)
  const ids = (data as { id: string; vendor: string | null }[])
    .filter((t) => {
      const v = t.vendor?.trim() ?? ''
      return v ? names.has(v) && v !== target : includeEmpty
    })
    .map((t) => t.id)
  if (ids.length === 0) return 0

  const { error: updateError } = await supabase.from('tax_transactions').update({ vendor: target }).in('id', ids)
  if (updateError) throw new Error(updateError.message)
  revalidateTax()
  return ids.length
}
