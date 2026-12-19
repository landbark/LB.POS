// ครั้งเดียว: เอกสารภาษีช่วงที่ POS มีใบนำเข้าแล้ว (ตั้งแต่ 15 ก.ย. 2026) — ให้ AI อ่านรูปซ้ำเพื่อเติมชนิดเอกสาร
// + เลข PO แล้วผูกกับใบนำเข้า: เลข PO บนเอกสาร หรือบริษัทเดียวกัน + ยอดใกล้เคียง (มีใบเดียวเท่านั้น) เหมือนบอท
// ไม่แตะยอด/วันที่/สถานะ · ข้ามรายการที่ผูกแล้ว · ข้าม "อาจซ้ำ" (เป็นรูปซ้ำของใบที่มีอยู่)
//
//   ./node_modules/.bin/esbuild scripts/tax-link-purchases.ts --bundle --platform=node --format=esm \
//     --alias:@=./src --outfile=/tmp/tax-link.mjs && ANTHROPIC_API_KEY=... node /tmp/tax-link.mjs [--dry-run]
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'
import { extract } from '@/lib/tax/extract'
import type { DocumentType } from '@/lib/tax/types'

const DRY = process.argv.includes('--dry-run')
const env: Record<string, string> = {}
for (const l of readFileSync('.env.local', 'utf8').split('\n')) {
  const m = l.match(/^([A-Z0-9_]+)=(.*)$/)
  if (m) env[m[1]] = m[2].trim().replace(/^"|"$/g, '')
}
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

type Doc = {
  id: string
  amount: number
  transaction_date: string
  supplier_id: string | null
  purchase_id: string | null
  document_types: DocumentType[]
  receipt_image_url: string | null
  status: string
}
type PO = { id: string; purchase_number: string; total_cost: number; created_at: string; supplier_id: string | null }

const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(5, b * 0.02)

const { data: docsRaw, error } = await db
  .from('tax_transactions')
  .select('id, amount, transaction_date, supplier_id, purchase_id, document_types, receipt_image_url, status')
  .eq('type', 'expense')
  .in('status', ['pending', 'confirmed', 'attached'])
  .gte('transaction_date', '2026-09-15')
  .order('transaction_date')
if (error) throw new Error(`${error.message} (รัน supabase-migration-tax-purchase-link.sql แล้วหรือยัง?)`)
const docs = docsRaw as Doc[]

const { data: posRaw } = await db.from('purchases').select('id, purchase_number, total_cost, created_at, supplier_id')
const pos = (posRaw ?? []) as PO[]
const { data: sup } = await db.from('suppliers').select('id, name')
const supName = new Map((sup ?? []).map((s) => [s.id, s.name as string]))
const names = (sup ?? []).map((s) => s.name as string)

// ยอดที่ผูกแล้วต่อใบนำเข้า (รวมที่ผูกในรอบนี้) — ใช้จับบิลที่แยกส่งหลายใบ
const linkedSum = new Map<string, number>()
for (const d of docs) if (d.purchase_id && d.status !== 'attached') linkedSum.set(d.purchase_id, (linkedSum.get(d.purchase_id) ?? 0) + Number(d.amount))

let read = 0
for (const d of docs) {
  let types = d.document_types
  let poNumber = ''
  if ((types.length === 0 || !d.purchase_id) && d.receipt_image_url) {
    const res = await db.storage.from('tax-receipts').download(d.receipt_image_url)
    if (res.data) {
      const x = await extract([{ bytes: new Uint8Array(await res.data.arrayBuffer()), mimeType: res.data.type || 'image/jpeg' }], names)
      read++
      if (types.length === 0) types = x.document_types
      poNumber = x.po_number.replace(/\s+/g, '').toUpperCase()
    }
  }

  let purchase: PO | null = null
  let how = ''
  if (!d.purchase_id) {
    purchase = pos.find((p) => p.purchase_number === poNumber) ?? null
    if (purchase) how = 'เลข PO'
    else if (d.supplier_id) {
      const t = new Date(`${d.transaction_date}T00:00:00+07:00`).getTime()
      const hits = pos.filter((p) => {
        if (p.supplier_id !== d.supplier_id) return false
        const opened = new Date(p.created_at).getTime()
        if (opened < t - 45 * 864e5 || opened > t + 10 * 864e5) return false
        const linked = linkedSum.get(p.id) ?? 0
        const rest = Number(p.total_cost) - linked
        return close(Number(d.amount), Number(p.total_cost)) || (linked > 0 && rest > 0 && close(Number(d.amount), rest))
      })
      if (hits.length === 1) { purchase = hits[0]; how = 'ยอด' }
    }
    if (purchase && d.status !== 'attached') linkedSum.set(purchase.id, (linkedSum.get(purchase.id) ?? 0) + Number(d.amount))
  }

  const changes: Record<string, unknown> = {}
  if (types.join() !== d.document_types.join()) changes.document_types = types
  if (purchase) changes.purchase_id = purchase.id
  console.log(
    d.transaction_date, String(d.amount).padStart(9), (supName.get(d.supplier_id ?? '') ?? '-').slice(0, 26).padEnd(26),
    (types.join(',') || '-').padEnd(32),
    purchase ? `→ ${purchase.purchase_number} ฿${purchase.total_cost} (${how})` : d.purchase_id ? '(ผูกอยู่แล้ว)' : '',
  )
  if (!DRY && Object.keys(changes).length) {
    const { error: e } = await db.from('tax_transactions').update(changes).eq('id', d.id)
    if (e) throw e
  }
}
console.log(`\nอ่านรูปใหม่ ${read} ใบ · เอกสาร ${docs.length} ใบ${DRY ? ' (dry run — ไม่ได้บันทึก)' : ''}`)
