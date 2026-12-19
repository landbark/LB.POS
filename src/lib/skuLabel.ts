import {
  EncodeHintType,
  QRCodeDecoderErrorCorrectionLevel,
  QRCodeEncoder,
} from '@zxing/library'

/**
 * ฉลาก QR จาก SKU — สำหรับสินค้าที่ไม่มีบาร์โค้ดโรงงาน
 *
 * พิมพ์บนเครื่องใบปะหน้า (EasyPrint ES-9920UW, direct thermal 203 dpi = 8 จุด/มม.)
 * สติกเกอร์ 100 × 150 มม. แล้วตัดเองเป็น 2 คอลัมน์ × 5 แถว = 10 ชิ้น ชิ้นละ 50 × 30 มม.
 * เส้นตัดอยู่ที่เดิมทุกแผ่น จะได้ซ้อนหลายแผ่นแล้วตัดทีเดียว
 *
 * ทุกตัวเลขในไฟล์นี้เป็นมิลลิเมตร
 */

export const SHEET_W = 100
export const SHEET_H = 150
export const COLS = 2
export const ROWS = 5
export const PER_SHEET = COLS * ROWS
export const CELL_W = SHEET_W / COLS // 50
export const CELL_H = SHEET_H / ROWS // 30
/** เนื้อหาทุกอย่าง (รวม quiet zone ของ QR) ต้องห่างเส้นตัดและขอบแผ่นอย่างน้อยเท่านี้ */
export const SAFE = 2

/** ความละเอียดหัวพิมพ์ — 203 dpi ≈ 8 จุดต่อมม. ใช้ปัดตำแหน่งให้ลงจุดพอดี */
const DOTS_PER_MM = 8
const snap = (mm: number) => Math.round(mm * DOTS_PER_MM) / DOTS_PER_MM

/** SKU ยาวสุดที่พิมพ์ได้ */
export const SKU_MAX = 20

const QUIET = 4
/** 5 จุดต่อโมดูล — ใหญ่พอให้ DS2200 อ่านง่าย */
const MODULE_LARGE = 0.625
/** 4 จุดต่อโมดูล — เล็กสุดที่ยอมได้ ต่ำกว่านี้หัวพิมพ์ร้อนแล้วจุดบวมจนโมดูลติดกัน */
const MODULE_SMALL = 0.5
/** QR ทั้งก้อน (รวม quiet zone) กว้างเกินนี้ให้ลดโมดูลเป็นขนาดเล็ก */
const QR_MAX = 24

export interface SkuQr {
  /** จำนวนโมดูลต่อด้าน ไม่รวม quiet zone */
  modules: number
  moduleMm: number
  /** ความกว้างทั้งก้อนรวม quiet zone (มม.) */
  sizeMm: number
  /** path ของโมดูลดำ ในหน่วยโมดูล (เลื่อนเข้ามาเผื่อ quiet zone แล้ว) */
  path: string
}

/** ทำให้รหัสที่ยิงเข้ามา/ที่เก็บไว้เทียบกันได้ — ไม่สนเว้นวรรคหัวท้ายและตัวพิมพ์เล็กใหญ่ */
export const normCode = (code: string | null | undefined) => (code ?? '').trim().toLowerCase()

/**
 * SKU นี้พิมพ์เป็น QR ได้ไหม — คืนเหตุผลที่พิมพ์ไม่ได้ หรือ null ถ้าผ่าน
 *
 * ยอมแค่ตัวอักษร ASCII ที่พิมพ์ได้ (อังกฤษ ตัวเลข เครื่องหมาย) เพราะเครื่องสแกนทำตัวเป็นคีย์บอร์ด
 * ส่งภาษาไทยออกมาเพี้ยนได้ ขึ้นกับภาษาคีย์บอร์ดที่เปิดค้างอยู่ตอนยิง
 */
export function skuProblem(sku: string | null | undefined): string | null {
  const s = (sku ?? '').trim()
  if (!s) return 'ยังไม่มี SKU — ตั้งรหัสก่อนพิมพ์'
  if (/[^\x20-\x7e]/.test(s)) {
    return 'SKU มีภาษาไทยหรืออักขระพิเศษ เครื่องสแกนส่งออกมาเพี้ยนได้ — ตั้งเป็นอังกฤษ/ตัวเลขแทน'
  }
  // ฉลากกว้าง 5 ซม. ตัวหนังสือ SKU ข้าง QR ได้สองบรรทัด ยาวกว่านี้พิมพ์ไม่ครบ (ของในร้านยาวสุด 11 ตัว)
  if (s.length > SKU_MAX) return `SKU ยาวเกิน ${SKU_MAX} ตัวอักษร พิมพ์บนฉลากไม่ครบ — ตั้งให้สั้นลง`
  if (!encodeSkuQr(s)) return 'SKU ยาวเกินไป QR จะเล็กเกินกว่าที่เครื่องพิมพ์ทำได้ — ตั้งให้สั้นลง'
  return null
}

const qrCache = new Map<string, SkuQr | null>()

/**
 * สร้าง QR ของ SKU เป็นเวกเตอร์ — ข้างในมีแค่ SKU ล้วน ๆ ไม่มี URL ชื่อ หรือราคา
 * error correction M, quiet zone 4 โมดูล
 *
 * คืน null ถ้า QR ใหญ่เกิน 24 มม. แม้จะลดโมดูลเหลือ 0.5 มม. แล้ว
 */
export function encodeSkuQr(sku: string): SkuQr | null {
  if (qrCache.has(sku)) return qrCache.get(sku)!
  let result: SkuQr | null = null
  try {
    const hints = new Map()
    hints.set(EncodeHintType.CHARACTER_SET, 'ISO-8859-1')
    const qr = QRCodeEncoder.encode(sku, QRCodeDecoderErrorCorrectionLevel.M, hints)
    const matrix = qr.getMatrix()
    const n = matrix.getWidth()
    const total = n + QUIET * 2
    const moduleMm = total * MODULE_LARGE <= QR_MAX ? MODULE_LARGE : MODULE_SMALL
    if (total * moduleMm <= QR_MAX) {
      // รวมโมดูลดำที่ติดกันในแถวเดียวเป็นสี่เหลี่ยมยาวชิ้นเดียว — ไม่มีรอยต่อระหว่างโมดูล
      // ที่ตัวเรนเดอร์บางตัวลบขอบให้จนเห็นเป็นเส้นขาวบาง ๆ
      let path = ''
      for (let y = 0; y < n; y++) {
        let x = 0
        while (x < n) {
          if (matrix.get(x, y) !== 1) { x++; continue }
          const start = x
          while (x < n && matrix.get(x, y) === 1) x++
          path += `M${start + QUIET} ${y + QUIET}h${x - start}v1h${start - x}z`
        }
      }
      result = { modules: n, moduleMm, sizeMm: total * moduleMm, path }
    }
  } catch {
    result = null
  }
  qrCache.set(sku, result)
  return result
}

/** จำนวนแผ่นที่ต้องใช้ */
export const sheetCount = (labels: number) => Math.ceil(labels / PER_SHEET)

/** ช่องว่างที่เหลือบนแผ่นสุดท้าย (0 = เต็มพอดี) */
export const emptySlots = (labels: number) => (labels % PER_SHEET === 0 ? 0 : PER_SHEET - (labels % PER_SHEET))

/** มุมซ้ายบนของช่องที่ i บนแผ่น (เรียงซ้ายไปขวา บนลงล่าง) */
export const cellOrigin = (i: number) => ({
  x: (i % COLS) * CELL_W,
  y: Math.floor(i / COLS) * CELL_H,
})

/** ตำแหน่ง QR ในช่อง — ชิดซ้ายห่างเส้นตัด SAFE กลางแนวตั้ง ปัดลงจุดหัวพิมพ์ให้โมดูลไม่แตก */
export const qrOffset = (qr: SkuQr) => ({
  x: SAFE,
  y: snap((CELL_H - qr.sizeMm) / 2),
})

// ---------- ตรวจ SKU ชนกับรหัสอื่น ----------

export interface CodeOwner {
  productId: string
  kind: 'sku' | 'barcode' | 'unit_sku' | 'unit_barcode'
  /** ชื่อสินค้าเจ้าของรหัส ไว้บอกผู้ใช้ */
  name: string
}

export interface CodeSource {
  products: { id: string; name: string; sku: string | null; barcode: string | null }[]
  units: { product_id: string; unit_name: string; sku: string | null; barcode: string | null }[]
}

/** สารบัญรหัสทุกตัวในร้าน (ตัวพิมพ์เล็ก ไม่มีเว้นวรรคหัวท้าย) → ใครใช้อยู่บ้าง */
export function buildCodeIndex({ products, units }: CodeSource) {
  const index = new Map<string, CodeOwner[]>()
  const names = new Map(products.map((p) => [p.id, p.name]))
  const add = (code: string | null, owner: CodeOwner) => {
    const k = normCode(code)
    if (!k) return
    const list = index.get(k)
    if (list) list.push(owner)
    else index.set(k, [owner])
  }
  for (const p of products) {
    add(p.sku, { productId: p.id, kind: 'sku', name: p.name })
    add(p.barcode, { productId: p.id, kind: 'barcode', name: p.name })
  }
  for (const u of units) {
    const name = `${names.get(u.product_id) ?? 'สินค้า'} (${u.unit_name})`
    add(u.sku, { productId: u.product_id, kind: 'unit_sku', name })
    add(u.barcode, { productId: u.product_id, kind: 'unit_barcode', name })
  }
  return index
}

const KIND_LABEL: Record<CodeOwner['kind'], string> = {
  sku: 'SKU',
  barcode: 'บาร์โค้ด',
  unit_sku: 'SKU ของหน่วยขาย',
  unit_barcode: 'บาร์โค้ดของหน่วยขาย',
}

/**
 * SKU ของสินค้านี้ไปซ้ำกับรหัสอื่นไหม — ซ้ำแล้วยิงฉลากจะได้ของผิดตัว
 * เพราะหน้าขายหาจากบาร์โค้ด (รวมของหน่วยขาย) ก่อน แล้วค่อยหาจาก SKU
 *
 * ไม่นับบาร์โค้ดโรงงานของสินค้าตัวเองที่บังเอิญตรงกับ SKU — ยิงแล้วก็ได้ตัวเดิมอยู่ดี
 * แต่นับรหัสของหน่วยขาย (กล่อง/ลัง) ของตัวเองด้วย — บาร์โค้ดกล่องถูกหาก่อน SKU
 * ยิงฉลากชิ้นแล้วจะได้ราคากล่อง ส่วน SKU กล่องที่ซ้ำก็ทำให้ยิงกล่องแล้วได้ราคาชิ้น
 */
export function skuConflict(
  product: { id: string; sku: string | null },
  index: Map<string, CodeOwner[]>,
): string | null {
  const owners = index.get(normCode(product.sku)) ?? []
  const clash = owners.filter(
    (o) => !(o.productId === product.id && (o.kind === 'sku' || o.kind === 'barcode')),
  )
  if (clash.length === 0) return null
  const o = clash[0]
  return `SKU นี้ซ้ำกับ ${KIND_LABEL[o.kind]} ของ "${o.name}" — ยิงแล้วจะได้ของผิดตัว ต้องแก้ให้ไม่ซ้ำก่อนพิมพ์`
}
