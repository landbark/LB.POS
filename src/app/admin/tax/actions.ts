'use server'

// ภาษีร้าน — เจ้าของเท่านั้น: เช็ค getAdmin() ทุกครั้ง และ RLS ของตาราง tax_* เป็น is_admin() อีกชั้น
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getAdmin } from '@/lib/require-staff'
import {
  monthFromPos,
  monthlyIncomeTotal,
  NO_VENDOR,
  PAYMENT_METHODS,
  purchaseTolerance,
  TAX_TX_COLUMNS,
  type MonthlyIncome,
  type MonthlySalary,
  type PaymentMethodKey,
  type PurchaseDoc,
  type PurchaseDocStatus,
  DOCUMENT_TYPES,
  type DocumentType,
  type SupplierOption,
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
  /** supplier id */
  supplier?: string
  /** ชื่อในเอกสารของรายการที่ยังไม่ผูกซัพพลายเออร์ */
  vendor?: string
} = {}): Promise<TaxTransaction[]> {
  const supabase = await db()
  let query = supabase.from('tax_transactions').select(TAX_TX_COLUMNS).order('transaction_date', { ascending: false })
  if (filters.status) query = query.eq('status', filters.status)
  if (filters.supplier) query = query.eq('supplier_id', filters.supplier)
  else if (filters.vendor) {
    query = query.is('supplier_id', null)
    query = filters.vendor === NO_VENDOR ? query.is('vendor', null) : query.eq('vendor', filters.vendor)
  }
  if (filters.year) {
    const { from, to } = yearRange(filters.year, filters.month)
    query = query.gte('transaction_date', from).lt('transaction_date', to)
  }
  const { data, error } = await query
  if (error) throw error
  return data as unknown as TaxTransaction[]
}

export async function getTransaction(id: string): Promise<TaxTransaction | null> {
  const supabase = await db()
  const { data } = await supabase.from('tax_transactions').select(TAX_TX_COLUMNS).eq('id', id).maybeSingle()
  return (data as unknown as TaxTransaction | null) ?? null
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
  supplier_id?: string | null
  purchase_id?: string | null
  document_types?: DocumentType[]
  transaction_date: string
  category?: string | null
  description?: string | null
}

function clean(input: Partial<TransactionInput>) {
  const out: Record<string, unknown> = { ...input }
  if ('supplier_id' in input) out.supplier_id = input.supplier_id || null
  if ('purchase_id' in input) out.purchase_id = input.purchase_id || null
  if ('document_types' in input) out.document_types = (input.document_types ?? []).filter((t) => (DOCUMENT_TYPES as readonly string[]).includes(t))
  if ('category' in input) out.category = input.category || null
  if ('description' in input) out.description = input.description?.trim() || null
  if ('amount' in input && !(Number(input.amount) > 0)) throw new Error('กรุณากรอกจำนวนเงิน')
  return out
}

// เอกสารประกอบ (เช่น ใบเสร็จที่ตามมา) ผูกใบนำเข้าเดียวกับใบหลักเสมอ — ไม่งั้นใบนำเข้าไม่ติ๊ก "ใบเสร็จ"
async function syncAttached(supabase: Awaited<ReturnType<typeof db>>, id: string, input: { purchase_id?: string | null }) {
  if (!('purchase_id' in input)) return
  const { error } = await supabase
    .from('tax_transactions')
    .update({ purchase_id: input.purchase_id || null })
    .eq('duplicate_of', id)
    .eq('status', 'attached')
  if (error) throw new Error(error.message)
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
  await syncAttached(supabase, id, input)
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
  await syncAttached(supabase, id, input)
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
// attach   — ชุดเดียวกัน เก็บไว้ทั้งสองใบ: ใบใหม่เป็น "เอกสารประกอบ" ของใบเดิม (ไม่นับยอด) — ใช้กับใบเสร็จที่ตามมาทีหลัง
export async function resolveDuplicate(id: string, action: 'separate' | 'merge' | 'keep_new' | 'attach') {
  const supabase = await db()

  if (action === 'separate') {
    const { error } = await supabase.from('tax_transactions').update({ status: 'pending', duplicate_of: null }).eq('id', id)
    if (error) throw new Error(error.message)
    revalidateTax()
    return
  }

  const { data: dup, error: dupError } = await supabase
    .from('tax_transactions')
    .select('duplicate_of, receipt_image_url, items, ai_raw, document_types, purchase_id')
    .eq('id', id)
    .single()
  if (dupError) throw new Error(dupError.message)
  const fresh = dup as {
    duplicate_of: string | null
    receipt_image_url: string | null
    items: unknown
    ai_raw: unknown
    document_types: DocumentType[]
    purchase_id: string | null
  }
  if (!fresh.duplicate_of && action !== 'merge') throw new Error('ไม่พบรายการเดิมแล้ว — เลือก "คนละรายการ" แทน')

  const { data: target } = fresh.duplicate_of
    ? await supabase.from('tax_transactions').select('receipt_image_url, document_types, purchase_id').eq('id', fresh.duplicate_of).maybeSingle()
    : { data: null }
  const original = target as { receipt_image_url: string | null; document_types: DocumentType[]; purchase_id: string | null } | null

  if (action === 'attach') {
    const { error } = await supabase
      .from('tax_transactions')
      .update({ status: 'attached', purchase_id: fresh.purchase_id ?? original?.purchase_id ?? null, confirmed_at: new Date().toISOString() })
      .eq('id', id)
    if (error) throw new Error(error.message)
    // ใบนำเข้าเดียวกันทั้งชุด
    if (original && !original.purchase_id && fresh.purchase_id) {
      await supabase.from('tax_transactions').update({ purchase_id: fresh.purchase_id }).eq('id', fresh.duplicate_of!)
    }
    revalidateTax()
    return
  }

  // เก็บใบเดียว: ชนิดเอกสารของใบที่ลบไปรวมเข้าใบที่เหลือ (ไม่งั้นใบเสร็จที่ส่งตามมาจะหายจากสถานะ)
  if (fresh.duplicate_of && original) {
    const types = [...new Set([...(original.document_types ?? []), ...(fresh.document_types ?? [])])]
    await supabase
      .from('tax_transactions')
      .update({ document_types: types, purchase_id: original.purchase_id ?? fresh.purchase_id })
      .eq('id', fresh.duplicate_of)
  }

  if (action === 'keep_new') {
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
    if (original && !original.receipt_image_url) {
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

const POS_METHOD_KEY: Record<string, PaymentMethodKey> = {
  cash: 'cash_amount',
  transfer: 'transfer_amount',
  qr: 'qr_amount',
  card: 'credit_amount',
}

// ยอดขายรายเดือน: เดือนก่อน POS_SALES_FROM = ที่กรอกเองทั้งหมด
// ตั้งแต่ POS_SALES_FROM = 4 ช่องแรกจาก POS (หักเงินคืนลูกค้า) + Shopee/Lazada ที่กรอกเอง
export async function getMonthlyIncome(year: number): Promise<MonthlyIncome[]> {
  const supabase = await db()
  const usesPos = monthFromPos(year, 12)
  const [{ data, error }, pos] = await Promise.all([
    supabase.from('tax_monthly_income').select('*').eq('year', year),
    usesPos ? supabase.rpc('tax_pos_monthly_sales', { p_year: year }) : Promise.resolve({ data: [], error: null }),
  ])
  if (error) throw error
  if (pos.error) throw new Error(`ดึงยอดขายจาก POS ไม่ได้ (รัน supabase-migration-tax-pos-sales.sql แล้วหรือยัง?): ${pos.error.message}`)

  const byMonth = new Map((data as Record<string, number>[]).map((r) => [r.month, r]))
  const posRows = (pos.data ?? []) as { month_no: number; method: string; amount: number }[]
  return Array.from({ length: 12 }, (_, i) => {
    const month = i + 1
    const existing = byMonth.get(month)
    const fromPos = monthFromPos(year, month)
    const row = { year, month, fromPos, refund: 0 } as MonthlyIncome
    for (const m of PAYMENT_METHODS) row[m.key] = fromPos && m.pos ? 0 : Number(existing?.[m.key] ?? 0)
    if (fromPos) {
      for (const r of posRows.filter((p) => p.month_no === month)) {
        if (r.method === 'refund') row.refund += Number(r.amount)
        else {
          const key = POS_METHOD_KEY[r.method]
          if (key) row[key] += Number(r.amount)
        }
      }
    }
    return row
  })
}

// บันทึกเฉพาะช่องที่กรอกเอง — เดือนที่ดึงจาก POS เก็บแค่ Shopee/Lazada
export async function saveMonthlyIncome(year: number, entries: (Record<PaymentMethodKey, number> & { month: number })[]) {
  const supabase = await db()
  const now = new Date().toISOString()
  const pick = (e: Record<PaymentMethodKey, number> & { month: number }, all: boolean) => ({
    year,
    month: e.month,
    ...Object.fromEntries(PAYMENT_METHODS.filter((m) => all || !m.pos).map((m) => [m.key, Number(e[m.key]) || 0])),
    updated_at: now,
  })
  const manual = entries.filter((e) => !monthFromPos(year, e.month)).map((e) => pick(e, true))
  const marketplaceOnly = entries.filter((e) => monthFromPos(year, e.month)).map((e) => pick(e, false))
  for (const rows of [manual, marketplaceOnly]) {
    if (rows.length === 0) continue
    const { error } = await supabase.from('tax_monthly_income').upsert(rows, { onConflict: 'year,month' })
    if (error) throw new Error(error.message)
  }
  revalidateTax()
}

// เงินเดือนจากหน้าเงินเดือนของ POS — ยอดรวมก่อนหัก (gross) ของทุกคนในเดือนนั้น
export async function getMonthlySalary(year: number): Promise<MonthlySalary[]> {
  const supabase = await db()
  const { data, error } = await supabase
    .from('payroll_months')
    .select('period, status, payroll_items(gross)')
    .gte('period', `${year}-01-01`)
    .lt('period', `${year + 1}-01-01`)
  if (error) throw error
  const byMonth = new Map(
    (data as { period: string; status: 'draft' | 'paid'; payroll_items: { gross: number }[] }[]).map((p) => [
      Number(p.period.slice(5, 7)),
      { status: p.status, amount: p.payroll_items.reduce((s, i) => s + Number(i.gross), 0) },
    ]),
  )
  return Array.from({ length: 12 }, (_, i) => {
    const m = byMonth.get(i + 1)
    return { year, month: i + 1, amount: m?.amount ?? 0, status: m?.status ?? null }
  })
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
  const salesIncome = monthly.reduce((s, m) => s + monthlyIncomeTotal(m), 0)
  const salaryTotal = salary.reduce((s, m) => s + Number(m.amount), 0)

  return { income: txIncome + salesIncome, expense: txExpense + salaryTotal }
}

export async function getVendorSummary(year: number): Promise<VendorSummary[]> {
  const expenses = (await listTransactions({ year, status: 'confirmed' })).filter((t) => t.type === 'expense')
  const byKey = new Map<string, VendorSummary>()
  for (const t of expenses) {
    const vendor = t.vendor?.trim() || NO_VENDOR
    const key = t.supplier ? `s:${t.supplier.id}` : `v:${vendor}`
    const row = byKey.get(key) ?? { key, vendor: t.supplier?.name ?? vendor, linked: !!t.supplier, total: 0, count: 0 }
    row.total += Number(t.amount)
    row.count += 1
    byKey.set(key, row)
  }
  return [...byKey.values()].sort((a, b) => b.total - a.total)
}

// ซัพพลายเออร์ทั้งหมดของ POS — ที่ใช้ในภาษีบ่อยขึ้นก่อน
export async function getSuppliers(): Promise<SupplierOption[]> {
  const supabase = await db()
  const [{ data, error }, { data: used }] = await Promise.all([
    supabase.from('suppliers').select('id, name').order('name'),
    supabase.from('tax_transactions').select('supplier_id').not('supplier_id', 'is', null),
  ])
  if (error) throw error
  const uses = new Map<string, number>()
  for (const r of (used ?? []) as { supplier_id: string }[]) uses.set(r.supplier_id, (uses.get(r.supplier_id) ?? 0) + 1)
  return (data as SupplierOption[]).sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0) || a.name.localeCompare(b.name, 'th'))
}

// เพิ่มซัพพลายเออร์จากหน้าภาษี — ไปโผล่ในหน้าซัพพลายเออร์และตอนเปิดใบนำเข้าด้วย; ชื่อซ้ำ (ไม่สนตัวพิมพ์) ใช้ตัวเดิม
export async function createSupplier(name: string): Promise<SupplierOption> {
  const clean = name.trim().replace(/\s+/g, ' ')
  if (!clean) throw new Error('ชื่อบริษัทห้ามว่าง')
  const supabase = await db()
  const { data: existing } = await supabase.from('suppliers').select('id, name').ilike('name', clean.replace(/[%_\\]/g, '\\$&')).limit(1)
  if (existing?.[0]) return existing[0] as SupplierOption
  const { data, error } = await supabase.from('suppliers').insert({ name: clean }).select('id, name').single()
  if (error) throw new Error(error.message)
  revalidatePath('/admin/suppliers')
  return data as SupplierOption
}

// ผูกหลายแถวในหน้าแยกตามบริษัทเข้าซัพพลายเออร์เดียว (keys จาก VendorSummary.key)
export async function assignSupplier(keys: string[], supplierId: string): Promise<number> {
  if (!supplierId) throw new Error('กรุณาเลือกซัพพลายเออร์')
  const supabase = await db()
  let total = 0
  for (const key of keys) {
    const value = key.slice(2)
    let query = supabase.from('tax_transactions').update({ supplier_id: supplierId }, { count: 'exact' }).eq('type', 'expense')
    if (key.startsWith('s:')) {
      if (value === supplierId) continue
      query = query.eq('supplier_id', value)
    } else {
      query = query.is('supplier_id', null)
      query = value === NO_VENDOR ? query.is('vendor', null) : query.eq('vendor', value)
    }
    const { error, count } = await query
    if (error) throw new Error(error.message)
    total += count ?? 0
  }
  revalidateTax()
  return total
}

// ---------- ใบนำเข้า (purchases) ----------

const PO_SELECT =
  'id, purchase_number, total_cost, status, created_at, received_at, supplier:suppliers(id, name), tax_transactions(id, amount, transaction_date, status, document_types)'

type PurchaseRow = Omit<PurchaseDocStatus, 'docs' | 'hasTaxInvoice' | 'hasReceipt' | 'docTotal' | 'amountCovered'> & { tax_transactions: PurchaseDoc[] }

function toDocStatus({ tax_transactions, ...rest }: PurchaseRow): PurchaseDocStatus {
  // "อาจซ้ำ" ยังไม่ได้ตัดสิน ไม่นับ · "เอกสารประกอบ" นับชนิดเอกสารแต่ไม่นับยอด
  const docs = (tax_transactions ?? []).filter((d) => d.status !== 'duplicate')
  const types = new Set(docs.flatMap((d) => d.document_types ?? []))
  const totalCost = Number(rest.total_cost)
  const docTotal = docs.filter((d) => d.status !== 'attached').reduce((s, d) => s + Number(d.amount), 0)
  return {
    ...rest,
    total_cost: totalCost,
    docs,
    hasTaxInvoice: types.has('tax_invoice'),
    hasReceipt: types.has('receipt'),
    docTotal,
    // บิลเกินยอดใบนำเข้าไม่กัน (เช่น บิลรวม VAT แต่ทุนใน POS ไม่รวม) — กันเฉพาะบิลยังมาไม่ครบ
    amountCovered: docTotal >= totalCost - purchaseTolerance(totalCost),
  }
}

/** ใบนำเข้าทั้งหมด พร้อมเอกสารที่ผูกไว้ — ใหม่สุดก่อน */
export async function getPurchaseDocStatuses(): Promise<PurchaseDocStatus[]> {
  const supabase = await db()
  const { data, error } = await supabase.from('purchases').select(PO_SELECT).order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data as unknown as PurchaseRow[]).map(toDocStatus)
}

/** ใบนำเข้าของบริษัทนี้ให้เลือกในฟอร์ม — ช่วงวันใกล้เอกสาร ใกล้สุดก่อน */
export async function getPurchaseOptions(supplierId: string, date: string): Promise<PurchaseDocStatus[]> {
  if (!supplierId) return []
  const supabase = await db()
  const d = new Date(`${date}T00:00:00+07:00`).getTime()
  const { data, error } = await supabase
    .from('purchases')
    .select(PO_SELECT)
    .eq('supplier_id', supplierId)
    .gte('created_at', new Date(d - 75 * 864e5).toISOString())
    .lt('created_at', new Date(d + 45 * 864e5).toISOString())
  if (error) throw new Error(error.message)
  return (data as unknown as PurchaseRow[])
    .map(toDocStatus)
    .sort((a, b) => Math.abs(new Date(a.created_at).getTime() - d) - Math.abs(new Date(b.created_at).getTime() - d))
}

/** เอกสารรายจ่ายที่ยังไม่ผูกใบนำเข้า (ช่วงที่ POS มีใบนำเข้าแล้ว) — ให้หน้าใบนำเข้าเสนอจับคู่ */
export async function getUnlinkedDocs(): Promise<(PurchaseDoc & { supplier_id: string | null })[]> {
  const supabase = await db()
  const { data, error } = await supabase
    .from('tax_transactions')
    .select('id, amount, transaction_date, status, document_types, supplier_id')
    .eq('type', 'expense')
    .is('purchase_id', null)
    .in('status', ['pending', 'confirmed', 'attached'])
    .gte('transaction_date', '2026-09-15')
  if (error) throw new Error(error.message)
  return data as (PurchaseDoc & { supplier_id: string | null })[]
}

export async function linkDocument(transactionId: string, purchaseId: string | null) {
  const supabase = await db()
  const { error } = await supabase.from('tax_transactions').update({ purchase_id: purchaseId }).eq('id', transactionId)
  if (error) throw new Error(error.message)
  await syncAttached(supabase, transactionId, { purchase_id: purchaseId })
  revalidateTax()
}
