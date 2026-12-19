// ผูกรายการภาษีเก่า (ชื่อบริษัทที่ AI อ่านมา 51 แบบ) เข้ากับซัพพลายเออร์ของ POS — ครั้งเดียวตอนย้าย
// แตะเฉพาะแถวที่ supplier_id ยังว่าง · ซัพพลายเออร์ที่ยังไม่มีจะถูกสร้าง · รันซ้ำได้ (หลังย้ายข้อมูลรอบสุดท้าย)
//
// ซิลลิค ฟาร์มา / DKSH เป็นบริษัทส่งยาเย็น ส่งของแทนหลายแบรนด์ — ผูกกับแบรนด์ (ตามที่ใบนำเข้าใน POS ใช้)
// ไม่ใช่ตัวผู้ส่ง: "/ BI" → BOEHRINGER, "/ Intervetta" → INTER VETTA, "/ Elanco" → ELANCO
//
//   node scripts/tax-map-suppliers.mjs --dry-run
//   node scripts/tax-map-suppliers.mjs
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

const DRY = process.argv.includes('--dry-run')

const env = {}
for (const l of readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split('\n')) {
  const m = l.match(/^([A-Z0-9_]+)=(.*)$/)
  if (m) env[m[1]] = m[2].trim().replace(/^"|"$/g, '')
}
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const BI = 'BOEHRINGER INGELHEIM ANIMAL HEALTH (THAILAND) CO., LTD.'
const ELANCO = 'ELANCO (THAILAND) LTD.'

// ชื่อในเอกสาร → ชื่อซัพพลายเออร์ (ต้องตรงกับใน POS ทุกตัวอักษร ไม่งั้นจะสร้างใหม่)
const BY_VENDOR = {
  'A&A MASS MARKETING COMPANY LIMITED': 'A&A MASS MARKETING CO., LTD.',
  'A&A Mass Marketing Company Limited': 'A&A MASS MARKETING CO., LTD.',
  'Cat store': 'CAT STORE',
  'DKSH (Thailand) Limited': 'DKSH (THAILAND) LIMITED',
  'บริษัท ดีเคเอสเอช (ประเทศไทย) จำกัด (DKSH)': 'DKSH (THAILAND) LIMITED',
  'FOODINNOVA (บริษัท ฟู้ด อินโนวา เทรดดิ้ง แอนด์ เซอร์วิส จำกัด)': 'FOOD INNOVA TRADING AND SERVICE CO., LTD.',
  "Hill's Pet Nutrition (Thailand) Co., Ltd": "HILL'S PET NUTRITION  (THAILAND) CO., LTD.",
  "Hill's Pet Nutrition (Thailand) Co., Ltd.": "HILL'S PET NUTRITION  (THAILAND) CO., LTD.",
  'International Pet Food Co., Ltd.': 'INTERNATIONAL PET FOOD CO., LTD.',
  'PCG - Perfect Companion Group Company Limited': 'PERFECT COMPANION GROUP CO., LTD.',
  'Perfect Companion Group Co., Ltd.': 'PERFECT COMPANION GROUP CO., LTD.',
  'บริษัท เพอร์เฟค คอมพาเนียน กรุ๊ป จำกัด (PCG)': 'PERFECT COMPANION GROUP CO., LTD.',
  'PEMCO INTERLIGHT CO., LTD.': 'PEMCO INTERLIGHT CO., LTD.',
  'บริษัท เพมโก้ อินเตอร์ไลท์ จำกัด': 'PEMCO INTERLIGHT CO., LTD.',
  'Ped Ex Co., Ltd.': 'PED EX CO., LTD.',
  'Pet Focus Company Limited (Betagro)': 'PET FOCUS CO., LTD.',
  'บริษัท เพ็ท โฟกัส จำกัด (PET FOCUS COMPANY LIMITED)': 'PET FOCUS CO., LTD.',
  'บริษัท เพ็ท โฟกัส จำกัด (Pet Focus Company Limited / Betagro)': 'PET FOCUS CO., LTD.',
  'บริษัท เพ็ท โฟกัส จำกัด (Pet Focus Company Limited)': 'PET FOCUS CO., LTD.',
  'Pet Protect Co., Ltd.': 'PET PROTECT CO., LTD.',
  'Pet Protect Food Co., Ltd.': 'PET PROTECT FOOD CO., LTD.',
  'Royal Canin (Thailand) Co., Ltd.': 'ROYAL CANIN (THAILAND) CO., LTD.',
  'Shaw Ping Co., Ltd.': 'SHAW PING CO., LTD.',
  'Shopee (Bell Packing)': 'SHOPEE (THAILAND) CO., LTD.',
  'Thai Awesome Company Limited': 'THAI AWESOME CO., LTD.',
  'ThaiAwesome (บริษัท ไทย ออซัม จำกัด)': 'THAI AWESOME CO., LTD.',
  'บริษัท ไทย ออซัม จำกัด (Thai Awesome Company Limited)': 'THAI AWESOME CO., LTD.',
  'Zuellig Pharma (บริษัท ซิลลิค ฟาร์มา จำกัด) / Intervetta': 'INTER VETTA CO., LTD.',
  'บริษัท ซิลลิค ฟาร์มา จำกัด (Zuellig Pharma) / BI': BI,
  'บริษัท ซิลลิค ฟาร์มา จำกัด (Zuellig Pharma) / Elanco': ELANCO,
  'บริษัท ด็อกเตอร์นก ดิสทริบิวชั่น จำกัด': 'DOCTOR NOK DISTRIBUTION CO., LTD.',
  'บริษัท บลูฟาโล เพ็ทแคร์ จำกัด (Bluefalo Petcare)': 'BLUEFALO PETCARE CO., LTD.',
  'บริษัท บลูฟาโล่ เพ็ทแคร่ จำกัด (Bluefalo Petcare)': 'BLUEFALO PETCARE CO., LTD.',
  'บริษัท บลูฟาโล่ เพ็ทแคร์ จำกัด': 'BLUEFALO PETCARE CO., LTD.',
  'บริษัท บลูฟาโล่ เพ็ทแคร์ จำกัด (Bluefalo Petcare)': 'BLUEFALO PETCARE CO., LTD.',
  'บริษัท บีเอ็มเอช แอนนิมอล เฮลท์ จำกัด': 'ALPHA - BMH ANIMAL HEALTH CO., LTD.',
  'บริษัท บีเอ็มเอช แอนนิมอล เฮลท์ จำกัด (BMH Animal Health Co., Ltd.)': 'ALPHA - BMH ANIMAL HEALTH CO., LTD.',
  'บริษัท บีเอ็มเอช แอนิมอล เฮลท์ จำกัด': 'ALPHA - BMH ANIMAL HEALTH CO., LTD.',
  'บริษัท พีซีเอ็น มาร์เก็ตติ้ง แอนด์ ดิสทริบิวชั่น จำกัด': 'PCN MARKETING AND DISTRIBUTION CO., LTD.',
  'บริษัท ยู.เล็ก 2560 จำกัด': 'U. LEK 2560 CO., LTD.',
  'บริษัท ยู.เล็ก 2560 จำกัด (U. LEK 2560 CO., LTD.)': 'U. LEK 2560 CO., LTD.',
  'บริษัท วี.เอ็น.สตีล อินเตอร์เทรด จำกัด': 'V.N. STEEL INTERTRADE CO., LTD.',
  'บริษัท เยี่ยมพาณิชย์ อินเตอร์เนชั่นแนล จำกัด': 'YIAM PANICH INTERNATIONAL CO., LTD.',
  'บริษัท เวท อะกริเทค จำกัด (VET AGRITECH CO., LTD.)': 'VET AGRITECH CO., LTD.',
  'บริษัท เอส พี เอ็ม อาหารสัตว์ จำกัด (SPM FEED MILL)': 'SPM PETFOOD CO., LTD.',
  'บริษัท เอส พี เอ็ม อาหารสัตว์ จำกัด (SPM Feed Mill)': 'SPM PETFOOD CO., LTD.',
  'บริษัท เอ็มแอนด์ที ดิสทริบิวเตอร์ จำกัด': 'M&T DISTRIBUTIR CO., LTD',
  'บริษัท โมชิ ยัมมี่ จำกัด': 'MOCHI YUMMY CO., LTD.',
  'โรงพยาบาลสัตว์เล็ก คณะสัตวแพทยศาสตร์ จุฬาลงกรณ์มหาวิทยาลัย (Small Animal Teaching Hospital, Chulalongkorn University)': 'โรงพยาบาลสัตว์เล็ก คณะสัตวแพทยศาสตร์ จุฬาฯ',
  'โรงพยาบาลสัตว์เล็ก คณะสัตวแพทยศาสตร์ จุฬาลงกรณ์มหาวิทยาลัย (Small Animal Teaching Hospital, Faculty of Veterinary Science, Chulalongkorn University)': 'โรงพยาบาลสัตว์เล็ก คณะสัตวแพทยศาสตร์ จุฬาฯ',
}

// ใบซิลลิคที่ AI ไม่ได้วงเล็บแบรนด์ไว้ — เปิดดูช่อง "แผนก / Client" ในรูปแล้ว
const BY_ID = {
  'cc415a31-743b-4b65-84fc-6363fc61c2e6': ELANCO, // 21/08/2026 ฿1,640
  '3d616877-7f59-4ef9-9a29-b65405dbc8cf': ELANCO, // 13/08/2026 ฿5,390
  '3086d88d-0211-48cf-9de9-9d08a24faec5': BI, // 06/10/2026 ฿15,085
}

const { data: rows, error } = await db.from('tax_transactions').select('id, vendor, amount, supplier_id').is('supplier_id', null)
if (error) throw new Error(`อ่าน tax_transactions ไม่ได้ (รัน supabase-migration-tax-supplier.sql แล้วหรือยัง?): ${error.message}`)

const { data: suppliers, error: sErr } = await db.from('suppliers').select('id, name')
if (sErr) throw sErr
const byName = new Map(suppliers.map((s) => [s.name, s.id]))

const plan = new Map() // supplier name → ids
const unmapped = new Map()
for (const r of rows) {
  const target = BY_ID[r.id] ?? BY_VENDOR[r.vendor ?? '']
  if (!target) {
    unmapped.set(r.vendor, (unmapped.get(r.vendor) ?? 0) + 1)
    continue
  }
  if (!plan.has(target)) plan.set(target, [])
  plan.get(target).push(r)
}

const toCreate = [...plan.keys()].filter((n) => !byName.has(n))
console.log(`ยังไม่ผูก ${rows.length} รายการ → จะผูก ${rows.length - [...unmapped.values()].reduce((a, b) => a + b, 0)}`)
console.log(`ซัพพลายเออร์ใหม่ ${toCreate.length}: ${toCreate.join(' · ') || '-'}`)
for (const [name, list] of [...plan].sort((a, b) => b[1].length - a[1].length)) {
  const sum = list.reduce((s, r) => s + Number(r.amount), 0)
  console.log(`  ${String(list.length).padStart(3)}  ฿${sum.toFixed(2).padStart(11)}  ${name}${byName.has(name) ? '' : '  (ใหม่)'}`)
}
if (unmapped.size) console.log('ไม่อยู่ในตาราง (ปล่อยว่าง ให้ผูกเองในหน้าแยกตามบริษัท):', Object.fromEntries(unmapped))
if (DRY) process.exit(0)

for (const name of toCreate) {
  const { data, error: e } = await db.from('suppliers').insert({ name }).select('id').single()
  if (e) throw new Error(`สร้าง ${name}: ${e.message}`)
  byName.set(name, data.id)
}
let done = 0
for (const [name, list] of plan) {
  const { error: e, count } = await db
    .from('tax_transactions')
    .update({ supplier_id: byName.get(name) }, { count: 'exact' })
    .in('id', list.map((r) => r.id))
    .is('supplier_id', null)
  if (e) throw new Error(`ผูก ${name}: ${e.message}`)
  done += count ?? 0
}
console.log(`ผูกแล้ว ${done} รายการ`)
