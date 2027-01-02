// อ่านรูปเอกสารด้วย Claude — แยกไฟล์จาก route เพื่อทดสอบด้วยสคริปต์ได้ (ไม่พึ่ง Next/Cloudflare)
import { DOCUMENT_TYPES, EXPENSE_CATEGORIES } from '@/lib/tax/types'

export type ImageInput = { bytes: Uint8Array; mimeType: string }

export const TAX_MODEL = () => process.env.TAX_ANTHROPIC_MODEL || 'claude-opus-5-5'


export interface Extraction {
  /** not_expense = ใบสั่งซื้อ/ใบเสนอราคาล้วน ๆ ยังไม่ใช่หลักฐานซื้อ — ไม่บันทึก */
  kind: 'purchase' | 'not_expense' | 'unreadable'
  vendor: string
  /** ชื่อซัพพลายเออร์ใน POS ที่ตรงกับเอกสาร — "" = ไม่มีตัวไหนตรง */
  supplier: string
  document_date: string
  amount: number
  category: string
  document_types: (typeof DOCUMENT_TYPES)[number][]
  /** เลขใบนำเข้าของ POS ที่เขียน/พิมพ์บนเอกสาร (PO + ตัวเลข) — "" = ไม่มี */
  po_number: string
  confidence: 'high' | 'medium' | 'low'
}

// structured outputs แทน tool_choice: any — Opus/Sonnet 5.5 ไม่รับการบังคับเรียก tool แล้ว
// schema แบนชั้นเดียว ช่องที่ไม่เกี่ยวกับชนิดเอกสารให้ตอบ 0 / "" แทนการใช้ anyOf
// supplier เป็น enum จากรายชื่อซัพพลายเออร์จริง — AI ตอบได้แค่ชื่อที่มี หรือ "" ไม่แต่งชื่อใหม่
const outputSchema = (supplierNames: string[]) => ({
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['purchase', 'not_expense', 'unreadable'] },
    vendor: { type: 'string' },
    supplier: { type: 'string', enum: [...new Set(['', ...supplierNames])] },
    document_date: { type: 'string' },
    amount: { type: 'number' },
    category: { type: 'string', enum: [...EXPENSE_CATEGORIES] },
    document_types: { type: 'array', items: { type: 'string', enum: [...DOCUMENT_TYPES] } },
    po_number: { type: 'string' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
  },
  required: [
    'kind', 'vendor', 'supplier', 'document_date', 'amount', 'category', 'document_types', 'po_number',
    'confidence',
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
    '    Use "" when no record clearly matches, and for unreadable images.',
    `  document_date: the document date as YYYY-MM-DD in the Gregorian calendar. Thai documents use Buddhist Era years: subtract 543 (2569 → 2026). If unreadable use ${today}.`,
    '  amount: the grand total payable in THB, including VAT.',
    '  category: best match from the enum.',
    '  document_types: every type this document set states on its face (a combined "ใบส่งของ/ใบกำกับภาษี/ใบเสร็จรับเงิน" form lists all three). Use "quotation" for ใบเสนอราคา.',
    '  po_number: the shop\'s own purchase order number if it appears anywhere (printed in remarks or handwritten): "PO" followed by about 13 digits, e.g. PO1796648491930. Copy it exactly without spaces; "" if none. Ignore the supplier\'s own order/invoice numbers.',
    '',
    'kind = "not_expense" when the document is ONLY a purchase order (ใบสั่งซื้อ) or ONLY a quotation (ใบเสนอราคา): nothing has been bought or paid yet. Judge by the title printed on the document, not by the word PO or an order number appearing somewhere on it. If the document set also includes a delivery note, invoice, tax invoice or receipt, it is "purchase". Fill the other fields as usual.',
    '',
    'kind = "unreadable" if it is not a purchase document (e.g. a sales report or chat screenshot), or too blurry to read the total. Fill the rest with empty/zero values.',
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

