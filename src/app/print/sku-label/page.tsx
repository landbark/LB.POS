import { createClient } from '@/lib/supabase/server'
import { fetchAll } from '@/lib/supabase/fetch-all'
import SkuLabelClient, { type LabelProduct } from './SkuLabelClient'

/**
 * พิมพ์ฉลาก QR จาก SKU — /print/sku-label?ids=<id>,<id>
 *
 * โหลดรหัสทุกตัวในร้านมาด้วย (SKU/บาร์โค้ดของสินค้าและหน่วยขาย) เพื่อตรวจว่า SKU ที่จะพิมพ์
 * ไม่ไปซ้ำกับรหัสของสินค้าอื่น — ซ้ำแล้วยิงฉลากที่หน้าร้านจะได้ของผิดตัว
 * รายการเดียวกันใช้ค้นสินค้าเพิ่มลงงานพิมพ์ได้ด้วย ไม่ต้องยิง DB ซ้ำ
 */
export default async function SkuLabelPage({ searchParams }: { searchParams: Promise<{ ids?: string }> }) {
  const { ids } = await searchParams
  const supabase = await createClient()

  const [products, units] = await Promise.all([
    fetchAll((from, to) =>
      supabase
        .from('products')
        .select('id, name, sku, barcode, price, active, is_service, replaced_by_unit_id')
        .order('name')
        .order('id')
        .range(from, to),
    ),
    fetchAll((from, to) =>
      supabase
        .from('product_units')
        .select('id, product_id, unit_name, sku, barcode')
        .order('id')
        .range(from, to),
    ),
  ])

  const initialIds = (ids ?? '').split(',').map((s) => s.trim()).filter(Boolean)

  return (
    <SkuLabelClient
      products={products as LabelProduct[]}
      units={units as { product_id: string; unit_name: string; sku: string | null; barcode: string | null }[]}
      initialIds={initialIds}
    />
  )
}
