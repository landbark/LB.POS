// อ่านรูปเอกสารด้วย Claude — แยกไฟล์จาก route เพื่อทดสอบด้วยสคริปต์ได้ (ไม่พึ่ง Next/Cloudflare)
import { EXPENSE_CATEGORIES } from '@/lib/tax/types'

export type ImageInput = { bytes: Uint8Array; mimeType: string }

export const TAX_MODEL = () => process.env.TAX_ANTHROPIC_MODEL || 'claude-opus-5-5'

const DOCUMENT_TYPES = ['delivery_note', 'tax_invoice', 'receipt', 'quotation', 'other'] as const

export interface Extraction {
  kind: 'purchase' | 'sales_report' | 'unreadable'
  vendor: string
  /** ชื่อซัพพลายเออร์ใน POS ที่ตรงกับเอกสาร — "" = ไม่มีตัวไหนตรง */
  supplier: string
  document_date: string
  amount: number
  category: string
  document_types: (typeof DOCUMENT_TYPES)[number][]
  report_year: number
  report_month: number
  cash_amount: number
  transfer_amount: number
  qr_amount: number
  credit_amount: number
  confidence: 'high' | 'medium' | 'low'
}

// structured outputs แทน tool_choice: any — Opus/Sonnet 5.5 ไม่รับการบังคับเรียก tool แล้ว
// schema แบนชั้นเดียว ช่องที่ไม่เกี่ยวกับชนิดเอกสารให้ตอบ 0 / "" แทนการใช้ anyOf
// supplier เป็น enum จากรายชื่อซัพพลายเออร์จริง — AI ตอบได้แค่ชื่อที่มี หรือ "" ไม่แต่งชื่อใหม่
const outputSchema = (supplierNames: string[]) => ({
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['purchase', 'sales_report', 'unreadable'] },
    vendor: { type: 'string' },
    supplier: { type: 'string', enum: [...new Set(['', ...supplierNames])] },
    document_date: { type: 'string' },
    amount: { type: 'number' },
    category: { type: 'string', enum: [...EXPENSE_CATEGORIES] },
    document_types: { type: 'array', items: { type: 'string', enum: [...DOCUMENT_TYPES] } },
    report_year: { type: 'integer' },
    report_month: { type: 'integer' },
    cash_amount: { type: 'number' },
    transfer_amount: { type: 'number' },
    qr_amount: { type: 'number' },
    credit_amount: { type: 'number' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
  },
  required: [
    'kind', 'vendor', 'supplier', 'document_date', 'amount', 'category', 'document_types',
    'report_year', 'report_month', 'cash_amount', 'transfer_amount', 'qr_amount', 'credit_amount', 'confidence',
  ],
  additionalProperties: false,
})

export function todayBangkok() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' })
}

function toBase64(bytes: Uint8Array) {
  return Buffer.from(bytes).toString('base64')
}

export async function extract(images: ImageInput[], supplierNames: string[] = []): Promise<Extraction> {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY not set')

  const today = todayBangkok()
  const pages = images.length > 1
    ? `These ${images.length} images are pages/photos of the SAME document set — combine them into one result (one vendor, one grand total).`
    : 'This is a single image.'

  const instructions = [
    'You read photos sent to a Thai pet shop\'s bookkeeping bot. Decide what the image is and fill every field of the JSON.',
    pages,
    '',
    'kind = "purchase" for a supplier document the shop bought from: delivery note (ใบส่งของ), tax invoice (ใบกำกับภาษี), receipt (ใบเสร็จรับเงิน), or a combined form.',
    '  vendor: the SELLER\'s name as printed (not the pet shop LANDBARK itself).',
    '  supplier: the shop\'s supplier record for this purchase, chosen from the enum. Records are often in English while the document is Thai — match by meaning, not spelling.',
    '    Zuellig Pharma (ซิลลิค ฟาร์มา) and DKSH are cold-chain distributors delivering for brands: for their documents choose the BRAND named in the "แผนก / Client" or Department field (e.g. Boehringer Ingelheim, Elanco, Intervetta), not the distributor, when that brand has a record.',
    '    Use "" when no record clearly matches. Use "" for sales reports and unreadable images.',
    `  document_date: the document date as YYYY-MM-DD in the Gregorian calendar. Thai documents use Buddhist Era years: subtract 543 (2569 → 2026). If unreadable use ${today}.`,
    '  amount: the grand total payable in THB, including VAT.',
    '  category: best match from the enum.',
    '  document_types: every type this document set states on its face (a combined "ใบส่งของ/ใบกำกับภาษี/ใบเสร็จรับเงิน" form lists all three). Use "quotation" for ใบเสนอราคา.',
    '  Set the report_* and *_amount fields to 0.',
    '',
    'kind = "sales_report" for a screenshot of the POSPOS sales/payment report (sales broken down by payment method with a date range).',
    '  report_year (Gregorian) and report_month (1-12) of the period; cash_amount = เงินสด, transfer_amount = โอน, qr_amount = คิวอาร์/พร้อมเพย์, credit_amount = บัตรเครดิต (0 if absent).',
    '  Set vendor "", amount 0, document_types [], document_date to the first day of the period, category "อื่นๆ".',
    '',
    'kind = "unreadable" if it is neither, or too blurry to read the total. Fill the rest with empty/zero values.',
    '',
    'confidence: how sure you are about the total and the date.',
  ].join('\n')

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: TAX_MODEL(),
      max_tokens: 8000,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: outputSchema(supplierNames) } },
      messages: [{
        role: 'user',
        content: [
          ...images.map((img) => ({ type: 'image', source: { type: 'base64', media_type: img.mimeType, data: toBase64(img.bytes) } })),
          { type: 'text', text: instructions },
        ],
      }],
    }),
  })
  const body = await res.json()
  if (!res.ok) throw new Error(`Claude ${res.status}: ${JSON.stringify(body?.error ?? body)}`)
  // อ่าน JSON เฉพาะตอนจบปกติ — ถูกตัดกลางทาง/ปฏิเสธ อาจได้ข้อมูลไม่ครบ
  if (body.stop_reason !== 'end_turn') throw new Error(`Claude stopped: ${body.stop_reason}`)
  const text = (body.content as { type: string; text?: string }[]).find((b) => b.type === 'text')?.text
  if (!text) throw new Error('Claude returned no text')
  return JSON.parse(text) as Extraction
}

