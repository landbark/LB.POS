import { NextResponse, type NextRequest } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { createAdminClient } from '@/lib/supabase/admin'
import { DOCUMENT_TYPE_LABEL, purchaseTolerance, suspiciousDate } from '@/lib/tax/types'
import { extract, todayBangkok, TAX_MODEL, type Extraction, type ImageInput } from '@/lib/tax/extract'
import { TAX_RECEIPT_BUCKET } from '@/lib/tax/receipts'

// บอท Telegram ภาษี (คนละตัวกับบอทแจ้งเตือนของร้านที่ /api/telegram/webhook)
// รับรูปเอกสารฝั่งซื้อ (ใบส่งของ/ใบกำกับภาษี/ใบเสร็จ) → รายจ่ายรอตรวจ
// ยอดขายหน้าร้านไม่ต้องส่ง: หน้าภาษีดึงจากบิลใน POS เอง (ตั้งแต่ พ.ย. 2026)
// public ใน proxy.ts (ขึ้นต้น /api/telegram) — กันด้วย secret header + chat id ของเจ้าของ

const BOT_TOKEN = () => process.env.TAX_TELEGRAM_BOT_TOKEN
const TELEGRAM_API = () => `https://api.telegram.org/bot${BOT_TOKEN()}`

async function sendMessage(chatId: number | string, text: string) {
  if (!BOT_TOKEN()) return
  try {
    // ข้อความธรรมดา ไม่ใช้ parse_mode — ชื่อบริษัทจาก OCR มี & หรือ < แล้ว Telegram ปฏิเสธทั้งข้อความ
    const res = await fetch(`${TELEGRAM_API()}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
    })
    if (!res.ok) console.error('[tax bot] sendMessage error:', await res.text())
  } catch (e) {
    console.error('[tax bot] sendMessage fetch error:', e)
  }
}

async function downloadFile(fileId: string): Promise<ImageInput> {
  const info = await (await fetch(`${TELEGRAM_API()}/getFile?file_id=${encodeURIComponent(fileId)}`)).json()
  if (!info.ok) throw new Error(`getFile failed: ${JSON.stringify(info)}`)
  const filePath: string = info.result.file_path
  const res = await fetch(`https://api.telegram.org/file/bot${BOT_TOKEN()}/${filePath}`)
  if (!res.ok) throw new Error(`file download failed: ${res.status}`)
  const ext = filePath.split('.').pop()?.toLowerCase()
  const mimeType = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'
  return { bytes: new Uint8Array(await res.arrayBuffer()), mimeType }
}

// เก็บเฉพาะสำเนาที่ย่อแล้ว (Claude อ่านจากรูปเต็มไปแล้ว) — รูปจากมือถือ 3–8 MB
// ด้านยาวไม่เกิน 2000px + JPEG q82 ยังอ่านเลขภาษี/ตัวเล็กได้ ใช้ Cloudflare Images binding
// แทน sharp ที่รันบน Workers ไม่ได้ · ย่อไม่ได้ (เช่นตอน next dev) เก็บรูปเดิม
async function shrinkForStorage(img: ImageInput): Promise<ImageInput> {
  try {
    const env = getCloudflareContext().env as unknown as { IMAGES?: ImagesLike }
    if (!env.IMAGES) return img
    const stream = new Blob([img.bytes as BlobPart]).stream()
    const result = await env.IMAGES.input(stream)
      .transform({ width: 2000, height: 2000, fit: 'scale-down' })
      .output({ format: 'image/jpeg', quality: 82 })
    const out = new Uint8Array(await result.response().arrayBuffer())
    return out.byteLength > 0 && out.byteLength < img.bytes.byteLength ? { bytes: out, mimeType: 'image/jpeg' } : img
  } catch (err) {
    console.error('[tax bot] shrink failed, storing original:', err)
    return img
  }
}

interface ImagesLike {
  input(stream: ReadableStream): {
    transform(o: Record<string, unknown>): {
      output(o: Record<string, unknown>): Promise<{ response(): Response }>
    }
  }
}

async function uploadReceipt(img: ImageInput): Promise<string | null> {
  const stored = await shrinkForStorage(img)
  const ext = stored.mimeType.split('/')[1] || 'jpg'
  const path = `${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`
  const { error } = await createAdminClient().storage.from(TAX_RECEIPT_BUCKET).upload(path, stored.bytes, { contentType: stored.mimeType })
  if (error) {
    console.error('[tax bot] storage upload error:', error)
    return null
  }
  return path
}

function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

// ใบส่งของ/ใบกำกับ/ใบเสร็จของการซื้อเดียวกันมักถ่ายส่งแยกกัน — ยอด+วันที่ตรงเป๊ะ = น่าจะชุดเดียวกัน
// ชื่อบริษัทใช้แค่เลือกเมื่อเจอหลายรายการ (ใบเสร็จกับใบกำกับเขียนชื่อร้านต่างกันได้) ไม่ใช้กรองทิ้ง
// วันต่างกันใน ±3 วัน = คนละใบ (เจ้าของสั่ง) แต่แจ้งเตือนไว้
async function findDuplicate(amount: number, date: string, vendor: string) {
  const { data, error } = await createAdminClient()
    .from('tax_transactions')
    .select('id, vendor, amount, transaction_date, document_types, purchase_id')
    .eq('type', 'expense')
    .eq('amount', amount)
    .in('status', ['pending', 'confirmed'])
    .gte('transaction_date', addDays(date, -3))
    .lte('transaction_date', addDays(date, 3))
  if (error) {
    console.error('[tax bot] dedup error:', error)
    return { sameDate: null, near: null }
  }
  const sameDate = data.filter((d) => d.transaction_date === date)
  return { sameDate: pickByVendor(sameDate, vendor), near: sameDate.length ? null : pickByVendor(data, vendor) }
}

function pickByVendor<T extends { vendor: string | null }>(list: T[], vendor: string): T | null {
  if (list.length === 0) return null
  if (list.length === 1 || !vendor) return list[0]
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '')
  const target = norm(vendor)
  return list.find((d) => d.vendor && (norm(d.vendor).includes(target) || target.includes(norm(d.vendor)))) ?? list[0]
}

type PurchaseMatch = {
  id: string
  purchase_number: string
  total_cost: number
  /** เอกสารเดิมของใบนำเข้านี้ที่ยอดเท่ากัน = น่าจะเป็นเอกสารอีกใบของบิลเดียวกัน (เช่น ใบเสร็จที่ตามมา) */
  sameAmountDoc: { id: string; amount: number; transaction_date: string; document_types: string[]; purchase_id: string } | null
  how: 'po_number' | 'amount'
}

const close = (a: number, b: number) => Math.abs(a - b) <= purchaseTolerance(b)

// หาใบนำเข้าของเอกสารนี้: 1) เลข PO บนเอกสาร (เชื่อได้) 2) บริษัทเดียวกัน + ยอดใกล้เคียง ช่วงวันใกล้กัน มีใบเดียวเท่านั้น
async function matchPurchase(x: Extraction, supplierId: string | null, date: string, amount: number): Promise<PurchaseMatch | null> {
  const admin = createAdminClient()
  const select = 'id, purchase_number, total_cost, created_at, tax_transactions(id, amount, transaction_date, status, document_types)'
  type Row = { id: string; purchase_number: string; total_cost: number; created_at: string; tax_transactions: { id: string; amount: number; transaction_date: string; status: string; document_types: string[] }[] }
  const finish = (p: Row, how: PurchaseMatch['how']): PurchaseMatch => {
    const docs = (p.tax_transactions ?? []).filter((d) => d.status === 'pending' || d.status === 'confirmed')
    return {
      id: p.id,
      purchase_number: p.purchase_number,
      total_cost: Number(p.total_cost),
      sameAmountDoc: ((d) => (d ? { ...d, purchase_id: p.id } : null))(docs.find((d) => Math.abs(Number(d.amount) - amount) <= 1)),
      how,
    }
  }

  const po = x.po_number.replace(/\s+/g, '').toUpperCase()
  if (/^PO\d{6,}$/.test(po)) {
    const { data } = await admin.from('purchases').select(select).eq('purchase_number', po).maybeSingle()
    if (data) return finish(data as unknown as Row, 'po_number')
  }
  if (!supplierId) return null

  const d = new Date(`${date}T00:00:00+07:00`).getTime()
  const { data, error } = await admin
    .from('purchases')
    .select(select)
    .eq('supplier_id', supplierId)
    .gte('created_at', new Date(d - 45 * 864e5).toISOString())
    .lt('created_at', new Date(d + 10 * 864e5).toISOString())
  if (error) {
    console.error('[tax bot] purchase match error:', error)
    return null
  }
  // ยอดใกล้ยอดใบนำเข้า หรือใกล้ส่วนที่ยังไม่มีเอกสาร (1 ใบนำเข้าแยกส่งหลายบิล)
  const hits = (data as unknown as Row[]).filter((p) => {
    const linked = (p.tax_transactions ?? []).filter((t) => t.status === 'pending' || t.status === 'confirmed').reduce((s, t) => s + Number(t.amount), 0)
    const rest = Number(p.total_cost) - linked
    return close(amount, Number(p.total_cost)) || (linked > 0 && rest > 0 && close(amount, rest))
  })
  return hits.length === 1 ? finish(hits[0], 'amount') : null
}

type Supplier = { id: string; name: string }

// รายชื่อซัพพลายเออร์ของ POS ให้ AI เลือก (ตัวเดียวกับที่ใบนำเข้าใช้)
async function loadSuppliers(): Promise<Supplier[]> {
  const { data, error } = await createAdminClient().from('suppliers').select('id, name')
  if (error) console.error('[tax bot] suppliers error:', error)
  return (data ?? []) as Supplier[]
}

async function handlePurchase(chatId: number, messageId: number, firstImage: ImageInput, x: Extraction, suppliers: Supplier[]) {
  const supplier = x.supplier ? suppliers.find((s) => s.name === x.supplier) ?? null : null
  // ปี พ.ศ. ที่หลุดมา (เคยลงเป็น 2569) — แปลงให้เลยแล้วบอกเจ้าของ
  let date = /^\d{4}-\d{2}-\d{2}$/.test(x.document_date) ? x.document_date : todayBangkok()
  let yearFixed = false
  if (Number(date.slice(0, 4)) > 2400) {
    date = `${Number(date.slice(0, 4)) - 543}${date.slice(4)}`
    yearFixed = true
  }
  const dateWarn = suspiciousDate(date)

  const { sameDate: sameDateDup, near } = await findDuplicate(x.amount, date, x.vendor)
  const purchase = await matchPurchase(x, supplier?.id ?? null, date, x.amount)
  // ใบนำเข้าเดียวกัน ยอดเท่ากัน = เอกสารอีกใบของบิลเดิม (วันที่ต่างได้ เช่น ใบเสร็จออกตอนจ่ายเงิน) — พักไว้ ไม่นับซ้ำ
  const poDup = !sameDateDup && purchase?.sameAmountDoc ? purchase.sameAmountDoc : null
  const match = sameDateDup ?? (poDup ? { ...poDup, vendor: supplier?.name ?? null } : null)
  // ชนิดเอกสารไม่ทับกันเลย (เช่น ใบเดิม = ใบกำกับภาษี/ใบส่งของ ใบนี้ = ใบเสร็จ) = อีกใบของชุดเดียวกัน
  // เก็บเป็นเอกสารประกอบเลย ไม่นับยอดซ้ำ · ถ้าทับกัน (ถ่ายใบเดิมซ้ำ) ค่อยพักไว้ให้ตรวจ
  const realTypes = (t: string[]) => t.filter((v) => v !== 'other' && v !== 'quotation')
  const companion = match
    && realTypes(x.document_types).length > 0
    && realTypes(match.document_types ?? []).length > 0
    && !realTypes(x.document_types).some((t) => (match.document_types ?? []).includes(t))
    ? match : null
  const duplicate = companion ? null : match
  const receiptPath = await uploadReceipt(firstImage)

  const { error } = await createAdminClient().from('tax_transactions').insert({
    type: 'expense',
    amount: x.amount,
    vendor: x.vendor.trim() || null,
    supplier_id: supplier?.id ?? null,
    purchase_id: companion?.purchase_id ?? purchase?.id ?? null,
    document_types: x.document_types,
    transaction_date: date,
    category: x.category || null,
    receipt_image_url: receiptPath,
    source: 'telegram',
    status: companion ? 'attached' : duplicate ? 'duplicate' : 'pending',
    duplicate_of: companion?.id ?? duplicate?.id ?? near?.id ?? null,
    ai_raw: { ...x, model: TAX_MODEL() },
    telegram_message_id: messageId,
  })
  if (error) throw error

  const notes = [
    x.confidence !== 'high' ? '⚠️ ความมั่นใจในการอ่านต่ำ ตรวจให้ดี' : '',
    yearFixed ? `⚠️ เอกสารเขียนปี พ.ศ. แปลงเป็น ${date} ให้แล้ว เช็กอีกที` : '',
    dateWarn && !yearFixed ? `⚠️ วันที่ดูแปลก: ${dateWarn}` : '',
  ].filter(Boolean).join('\n')
  const docTypes = x.document_types.map((t) => DOCUMENT_TYPE_LABEL[t] ?? t).join(' / ') || '-'
  const poLine = purchase
    ? `ใบนำเข้า: ${purchase.purchase_number} (฿${purchase.total_cost})${purchase.how === 'po_number' ? ' — จากเลขบนเอกสาร' : ' — จับจากยอด เช็กอีกที'}\n`
    : 'ใบนำเข้า: ยังไม่ผูก — เลือกตอนตรวจใน POS\n'

  if (companion) {
    await sendMessage(chatId,
      `📎 ${docTypes} ของบิลที่บันทึกไว้แล้ว — เก็บเป็นเอกสารประกอบ ไม่นับยอดซ้ำ\n\n`
      + `บิลเดิม: ฿${companion.amount} · ${companion.vendor || supplier?.name || '-'} · ${companion.transaction_date}\n`
      + `เอกสารของบิลเดิม: ${((companion.document_types ?? []) as string[]).map((t) => DOCUMENT_TYPE_LABEL[t as keyof typeof DOCUMENT_TYPE_LABEL] ?? t).join(' / ') || '-'}\n`
      + poLine
      + 'ถ้าไม่ใช่บิลเดียวกัน เปิดใบนี้ใน POS แล้วกด "นับเป็นรายการแยก"'
      + (notes ? `\n${notes}` : ''))
    return
  }

  if (duplicate) {
    await sendMessage(chatId,
      (poDup
        ? `📎 ใบนำเข้า ${purchase!.purchase_number} มีเอกสารยอดเท่ากันอยู่แล้ว — น่าจะเป็นเอกสารอีกใบของบิลเดิม (เช่น ใบเสร็จที่ตามมา) ยังไม่นับเป็นรายจ่าย\n`
          + 'ถ้าใช่ กด "ชุดเดียวกัน — เก็บไว้ทั้งสองใบ" ในแท็บ "อาจซ้ำ"\n\n'
        : '⚠️ ยอดและวันที่ตรงกับรายการที่บันทึกไว้แล้ว — ยังไม่นับเป็นรายจ่าย แยกไว้ให้ตรวจก่อน\n\n')
      + `เอกสารที่เพิ่งส่ง: ฿${x.amount} · ${x.vendor || '-'} · ${date}\n`
      + `รายการเดิม: ฿${duplicate.amount} · ${duplicate.vendor || '-'} · ${duplicate.transaction_date}\n`
      + `เอกสารใบนี้: ${docTypes}\n\n`
      + 'เปิด POS > ภาษี / ใบเสร็จซื้อ > รับ-จ่าย > แท็บ "อาจซ้ำ" เพื่อเทียบสองใบ'
      + (notes ? `\n${notes}` : ''))
    return
  }

  const nearNote = near
    ? `\n⚠️ มีรายการยอดเท่ากันวันใกล้กัน (${near.vendor || '-'} · ${near.transaction_date}) — ถ้าเป็นบิลเดียวกัน (เช่น ใบเสนอราคากับใบเสร็จ) ให้ลบใบนี้`
    : ''
  await sendMessage(chatId,
    'บันทึกร่างแล้ว รอตรวจใน POS:\n'
    + `💸 รายจ่าย: ฿${x.amount}\n`
    + (supplier
      ? `บริษัท: ${supplier.name}\n`
      : `บริษัท: ยังไม่ผูก (อ่านได้ "${x.vendor || '-'}") — เลือกตอนตรวจใน POS\n`)
    + `วันที่: ${date}\n`
    + `เอกสาร: ${docTypes}\n`
    + poLine
    + `หมวดหมู่: ${x.category || '-'}`
    + (notes ? `\n${notes}` : '') + nearNote)
}

const ALBUM_DEBOUNCE_MS = 2500

// รูปในอัลบั้มมาเป็น webhook แยกกันทีละรูป ไม่มีสัญญาณว่ารูปไหนสุดท้าย — พัก file_id ไว้ใน DB
// แล้วรอสักครู่ ตัวที่ยังเป็นรูปล่าสุดหลังรอค่อยประมวลผลทั้งอัลบั้ม (ตัวอื่นออกเงียบ ๆ)
// การต่อท้ายต้องเป็น SQL คำสั่งเดียว (tax_append_media_group_photo) ไม่งั้นแข่งกันแล้วรูปหาย
async function bufferAlbumPhoto(mediaGroupId: string, chatId: number, fileId: string): Promise<boolean> {
  const admin = createAdminClient()
  const { data: stamp, error } = await admin.rpc('tax_append_media_group_photo', {
    p_media_group_id: mediaGroupId,
    p_chat_id: chatId,
    p_file_id: fileId,
  })
  if (error) {
    console.error('[tax bot] album buffer error:', error)
    return true // อย่าทิ้งรูป — ประมวลผลเดี่ยว ๆ แทน
  }
  await new Promise((r) => setTimeout(r, ALBUM_DEBOUNCE_MS))
  const { data: after } = await admin.from('tax_telegram_media_groups').select('last_received_at').eq('media_group_id', mediaGroupId).maybeSingle()
  return after?.last_received_at === stamp
}

async function popAlbumFiles(mediaGroupId: string): Promise<string[]> {
  const admin = createAdminClient()
  const { data } = await admin.from('tax_telegram_media_groups').select('file_ids').eq('media_group_id', mediaGroupId).maybeSingle()
  await admin.from('tax_telegram_media_groups').delete().eq('media_group_id', mediaGroupId)
  return (data?.file_ids as string[]) ?? []
}

export async function POST(request: NextRequest) {
  // fail closed — env หายต้องปฏิเสธทุกคน
  const secret = process.env.TAX_TELEGRAM_WEBHOOK_SECRET
  if (!secret || request.headers.get('x-telegram-bot-api-secret-token') !== secret) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  let update: { message?: Record<string, unknown> }
  try {
    update = await request.json()
  } catch {
    return NextResponse.json({ ok: true })
  }
  const message = update.message as {
    message_id: number
    chat: { id: number }
    text?: string
    photo?: { file_id: string }[]
    document?: { file_id: string; mime_type?: string }
    media_group_id?: string
  } | undefined
  // ตอบ 200 เสมอ — Telegram ส่งซ้ำถ้าไม่ใช่ 2xx
  if (!message) return NextResponse.json({ ok: true })

  // secret พิสูจน์แค่ว่าเป็น Telegram ไม่ใช่ว่าใครคุย — ไม่ตั้ง chat id = ไม่รับใครเลย
  // (ไม่งั้นใครเจอบอทก็ลงรายจ่ายและเผาเครดิต Claude ได้)
  const chatId = message.chat.id
  const ownerChat = process.env.TAX_TELEGRAM_ADMIN_CHAT_ID
  if (!ownerChat) {
    console.error('[tax bot] TAX_TELEGRAM_ADMIN_CHAT_ID not set — ignoring')
    return NextResponse.json({ ok: true })
  }
  if (String(chatId) !== ownerChat) return NextResponse.json({ ok: true })

  if (message.text === '/start') {
    await sendMessage(chatId,
      `chat id ของคุณคือ ${chatId}\n\n`
      + 'ส่งรูปใบส่งของ/ใบกำกับภาษี/ใบเสร็จฝั่งซื้อ → บันทึกเป็นรายจ่ายรอตรวจใน POS (บิลหลายหน้าส่งเป็นอัลบั้มพร้อมกันได้ จะรวมเป็นรายการเดียว)\n\n'
      + 'ยอดขายหน้าร้านกับเงินเดือนดึงจาก POS ให้เอง ไม่ต้องส่ง · Shopee/Lazada กรอกเองในหน้า "ยอดขายรายเดือน"')
    return NextResponse.json({ ok: true })
  }

  // รูปบีบอัดมาเป็น photo (หลายขนาด เอาใหญ่สุด) · ส่งแบบไฟล์มาเป็น document
  const fileId = message.photo?.length
    ? message.photo[message.photo.length - 1].file_id
    : message.document?.mime_type?.startsWith('image/') ? message.document.file_id : undefined
  if (!fileId) {
    await sendMessage(chatId, 'ส่งรูปบิลฝั่งซื้อมาได้เลยครับ')
    return NextResponse.json({ ok: true })
  }

  try {
    let images: ImageInput[]
    if (message.media_group_id) {
      if (!(await bufferAlbumPhoto(message.media_group_id, chatId, fileId))) return NextResponse.json({ ok: true })
      images = await Promise.all((await popAlbumFiles(message.media_group_id)).map(downloadFile))
    } else {
      images = [await downloadFile(fileId)]
    }

    const suppliers = await loadSuppliers()
    const x = await extract(images, suppliers.map((s) => s.name))
    const quotationOnly = x.document_types.length > 0 && x.document_types.every((t) => t === 'quotation')
    if (x.kind === 'not_expense' || (x.kind === 'purchase' && quotationOnly)) {
      await sendMessage(chatId,
        'ใบนี้เป็นใบสั่งซื้อ/ใบเสนอราคา ยังไม่ใช่หลักฐานการซื้อ — ไม่ได้บันทึกครับ\n'
        + 'ส่งเฉพาะใบกำกับภาษีกับใบเสร็จรับเงินก็พอ ถ้าอ่านผิด บันทึกเองได้ใน POS')
    } else if (x.kind === 'purchase' && x.amount > 0) await handlePurchase(chatId, message.message_id, images[0], x, suppliers)
    else await sendMessage(chatId, 'อ่านรูปนี้ไม่ออก ลองถ่ายใหม่ให้ชัดขึ้น หรือบันทึกเองใน POS\n(บอทรับเฉพาะบิลฝั่งซื้อ — ยอดขายหน้าร้านดึงจาก POS ให้เองแล้ว)')
  } catch (err) {
    console.error('[tax bot] processing error:', err)
    await sendMessage(chatId, 'อ่านรูปไม่สำเร็จ ลองถ่ายใหม่ให้ชัดขึ้น หรือบันทึกเองใน POS')
  }

  return NextResponse.json({ ok: true })
}
