// คัดลอกข้อมูลภาษีจากแอปเดิม (petshop-tax: Supabase eumsvdalghhvnxjmcotm, schema petshop_tax)
// มาไว้ใน DB ของ POS (ตาราง tax_* + bucket tax-receipts)
//
// รันซ้ำได้: upsert ด้วย id/คีย์เดิม และข้ามรูปที่คัดลอกไปแล้ว — รันอีกรอบตอนสลับบอท
// เพื่อเก็บรายการที่เข้ามาระหว่างทาง ของเดิมไม่ถูกแก้/ลบ
//
//   node scripts/tax-import.mjs            # คัดลอกจริง
//   node scripts/tax-import.mjs --dry-run  # นับอย่างเดียว
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

const DRY = process.argv.includes('--dry-run')

function readEnv(path) {
  const env = {}
  for (const l of readFileSync(path, 'utf8').split('\n')) {
    const m = l.match(/^([A-Z0-9_]+)=(.*)$/)
    if (m) env[m[1]] = m[2].trim().replace(/^"|"$/g, '')
  }
  return env
}

const srcEnv = readEnv(new URL('../../petshop-tax/.env.local', import.meta.url))
const dstEnv = readEnv(new URL('../.env.local', import.meta.url))
const opts = { auth: { persistSession: false } }
const src = createClient(srcEnv.NEXT_PUBLIC_SUPABASE_URL, srcEnv.SUPABASE_SERVICE_ROLE_KEY, { ...opts, db: { schema: 'petshop_tax' } })
const dst = createClient(dstEnv.NEXT_PUBLIC_SUPABASE_URL, dstEnv.SUPABASE_SERVICE_ROLE_KEY, opts)

const SRC_BUCKET = 'petshop-receipts'
const DST_BUCKET = 'tax-receipts'

function must(res, what) {
  if (res.error) throw new Error(`${what}: ${res.error.message}`)
  return res.data
}

// แถวเก่าบางแถวเก็บ public URL เต็ม แทน path — ดึง path ออกมา
function toPath(stored) {
  if (!stored) return null
  const marker = `/object/public/${SRC_BUCKET}/`
  const i = stored.indexOf(marker)
  if (i !== -1) return decodeURIComponent(stored.slice(i + marker.length))
  if (/^https?:\/\//.test(stored)) return null
  return stored
}

async function fetchAll(client, table, order) {
  const rows = []
  for (let from = 0; ; from += 1000) {
    const data = must(await client.from(table).select('*').order(order).range(from, from + 999), table)
    rows.push(...data)
    if (data.length < 1000) break
  }
  return rows
}

async function listBucket(client, bucket) {
  const names = new Set()
  for (let offset = 0; ; offset += 1000) {
    const data = must(await client.storage.from(bucket).list('', { limit: 1000, offset }), `list ${bucket}`)
    for (const o of data) if (o.id) names.add(o.name)
    if (data.length < 1000) break
  }
  return names
}

// 1) รายการ
const txs = await fetchAll(src, 'transactions', 'created_at')
console.log(`รายการต้นทาง: ${txs.length}`)
const rows = txs.map((t) => ({ ...t, receipt_image_url: toPath(t.receipt_image_url) }))

// 2) รูป
const srcFiles = await listBucket(src, SRC_BUCKET)
const dstFiles = DRY ? new Set() : await listBucket(dst, DST_BUCKET)
const wanted = [...new Set(rows.map((r) => r.receipt_image_url).filter(Boolean))]
const missingAtSource = wanted.filter((p) => !srcFiles.has(p))
const toCopy = wanted.filter((p) => srcFiles.has(p) && !dstFiles.has(p))
console.log(`รูปที่รายการอ้างถึง: ${wanted.length} · ต้องคัดลอก: ${toCopy.length} · หาไม่เจอที่ต้นทาง: ${missingAtSource.length}`)

const settings = must(await src.from('tax_settings').select('*'), 'tax_settings')
const income = must(await src.from('monthly_income').select('*'), 'monthly_income')
const salary = must(await src.from('monthly_salary').select('*'), 'monthly_salary')
console.log(`ตั้งค่า: ${settings.length} · ยอดขายรายเดือน: ${income.length} · เงินเดือน: ${salary.length}`)

if (DRY) {
  console.log('(dry run — ไม่ได้เขียนอะไร)')
  process.exit(0)
}

let copied = 0
for (const path of toCopy) {
  const blob = must(await src.storage.from(SRC_BUCKET).download(path), `download ${path}`)
  must(await dst.storage.from(DST_BUCKET).upload(path, blob, { contentType: blob.type || 'image/jpeg', upsert: true }), `upload ${path}`)
  copied++
  if (copied % 25 === 0) console.log(`  รูป ${copied}/${toCopy.length}`)
}
console.log(`คัดลอกรูปแล้ว ${copied} รูป`)

// duplicate_of ชี้ถึงกันเอง — ใส่ทุกแถวก่อนโดยยังไม่ผูก แล้วค่อยผูกทีหลัง
for (let i = 0; i < rows.length; i += 200) {
  const batch = rows.slice(i, i + 200).map((r) => ({ ...r, duplicate_of: null }))
  must(await dst.from('tax_transactions').upsert(batch, { onConflict: 'id' }), 'upsert tax_transactions')
}
const linked = rows.filter((r) => r.duplicate_of)
for (const r of linked) {
  must(await dst.from('tax_transactions').update({ duplicate_of: r.duplicate_of }).eq('id', r.id), `link ${r.id}`)
}
console.log(`ใส่รายการแล้ว ${rows.length} (ผูกรายการซ้ำ ${linked.length})`)

if (settings.length) must(await dst.from('tax_settings').upsert(settings, { onConflict: 'id' }), 'upsert tax_settings')
if (income.length) must(await dst.from('tax_monthly_income').upsert(income, { onConflict: 'year,month' }), 'upsert tax_monthly_income')
if (salary.length) must(await dst.from('tax_monthly_salary').upsert(salary, { onConflict: 'year,month' }), 'upsert tax_monthly_salary')

// ตรวจผล
const { count } = await dst.from('tax_transactions').select('id', { count: 'exact', head: true })
const sum = (list) => list.reduce((s, r) => s + Number(r.amount), 0)
const dstRows = await fetchAll(dst, 'tax_transactions', 'created_at')
console.log(`ปลายทางมี ${count} รายการ · ยอดรวมต้นทาง ${sum(txs).toFixed(2)} · ปลายทาง ${sum(dstRows).toFixed(2)}`)
if (missingAtSource.length) console.log('รูปที่หาไม่เจอที่ต้นทาง:', missingAtSource)
