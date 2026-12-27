import { isClinicOnly } from '@/lib/clinic'
import type { Product } from '@/lib/types'
import { stockOf } from './ProductBits'

/**
 * ลำดับการเรียงของตารางสินค้า — จำไว้ใน ?sort= &dir= เข้าไปแก้สินค้าแล้วกดย้อนกลับจะได้ไม่ต้องเรียงใหม่
 *
 * เรียงในเครื่องได้เลย ไม่เหมือนหน้าลูกค้า เพราะหน้านี้โหลดสินค้ามาครบทั้งร้านอยู่แล้ว
 */
const TEXT = { asc: 'ก→ฮ', desc: 'ฮ→ก' } as const
const CODE = { asc: '0→9', desc: '9→0' } as const
const LOW_HIGH = { asc: 'น้อย→มาก', desc: 'มาก→น้อย' } as const

export const SORT_COLUMNS = {
  name: { label: 'สินค้า', defaultDir: 'asc', dirs: TEXT },
  sku: { label: 'SKU', defaultDir: 'asc', dirs: CODE },
  barcode: { label: 'บาร์โค้ด', defaultDir: 'asc', dirs: CODE },
  category: { label: 'หมวด', defaultDir: 'asc', dirs: TEXT },
  price: { label: 'ราคา', defaultDir: 'desc', dirs: LOW_HIGH },
  // กดครั้งแรกเอาน้อยขึ้นก่อน — คอลัมน์นี้คนกดเพื่อหาของติดลบ/ใกล้หมด
  stock: { label: 'คงเหลือ', defaultDir: 'asc', dirs: LOW_HIGH },
  stopped: { label: 'งดจำหน่าย', defaultDir: 'desc', dirs: { asc: 'ที่ขายอยู่ก่อน', desc: 'ที่งดก่อน' } },
  online: { label: 'ขายออนไลน์', defaultDir: 'desc', dirs: { asc: 'ที่ปิดก่อน', desc: 'ที่เปิดก่อน' } },
} as const

export type SortKey = keyof typeof SORT_COLUMNS
export type SortDir = 'asc' | 'desc'

export function resolveSort(sort: string | null, dir: string | null): { key: SortKey; dir: SortDir } {
  const key = (sort && Object.hasOwn(SORT_COLUMNS, sort) ? sort : 'name') as SortKey
  return { key, dir: dir === 'asc' || dir === 'desc' ? dir : SORT_COLUMNS[key].defaultDir }
}

/** ค่าที่ใช้เรียง — null = คอลัมน์นี้ไม่มีค่าสำหรับตัวนี้ */
function sortValue(p: Product, key: Exclude<SortKey, 'name'>): string | number | null {
  switch (key) {
    case 'sku': return p.sku || null
    case 'barcode': return p.barcode || null
    case 'category': return p.categories?.name || null
    case 'price': return p.price
    // ค่าบริการไม่มีสต็อค ถ้านับเป็น 0 จะไปปนอยู่กับของที่หมดจริง
    case 'stock': return p.is_service ? null : stockOf(p).total
    case 'stopped': return p.active ? 0 : 1
    // ของคลินิกไม่มีสวิตช์ขายออนไลน์ (ตารางขึ้น "—")
    case 'online': return isClinicOnly(p) ? null : p.online_available ? 1 : 0
  }
}

/**
 * เรียงสินค้า — รับมาเรียงตามชื่อจาก DB แล้ว ค่าเท่ากันจึงยังเรียงตามชื่อต่อให้เอง
 * ตัวที่ไม่มีค่าอยู่ท้ายเสมอไม่ว่าเรียงทิศไหน ไม่งั้นแถว "—" จะบังของที่ตั้งใจหา
 */
export function sortProducts(products: Product[], key: SortKey, dir: SortDir): Product[] {
  if (key === 'name') return dir === 'asc' ? products : [...products].reverse()

  const collator = new Intl.Collator('th', { numeric: true })
  const sign = dir === 'asc' ? 1 : -1
  // คิดค่าครั้งเดียวต่อตัว — สต็อคต้องบวกทุก lot คิดใหม่ทุกครั้งที่เทียบจะหน่วง
  return products
    .map((product) => ({ product, value: sortValue(product, key) }))
    .sort((a, b) => {
      if (a.value === null || b.value === null) {
        return Number(a.value === null) - Number(b.value === null)
      }
      if (typeof a.value === 'number' && typeof b.value === 'number') return sign * (a.value - b.value)
      return sign * collator.compare(String(a.value), String(b.value))
    })
    .map(({ product }) => product)
}
