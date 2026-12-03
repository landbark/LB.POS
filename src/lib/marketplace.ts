import { createAdminClient } from '@/lib/supabase/admin'
import type { MarketplaceChannel } from '@/lib/types'

// อ่านรายชื่อ channel แบบไม่มีความลับ (ไม่มี partner_key/token) — ใช้ฝั่ง server component เท่านั้น
// marketplace_channels ไม่มี RLS policy ให้ authenticated เลย ต้องผ่าน service role เสมอ
export async function getMarketplaceChannels(): Promise<MarketplaceChannel[]> {
  const admin = createAdminClient()
  const { data } = await admin
    .from('marketplace_channels')
    .select(
      'id, platform, shop_id, shop_name, active, access_token, updated_at, stock_buffer, min_stock_to_list'
    )
    .order('platform')

  // นับประกาศที่จับคู่ไว้แล้วต่อ channel — บอกได้ว่ากด "ดึงรายการสินค้า" ไปแล้วหรือยัง
  const counts = new Map<string, number>()
  for (const c of data ?? []) {
    const { count } = await admin
      .from('product_marketplace_links')
      .select('id', { count: 'exact', head: true })
      .eq('channel_id', c.id)
      .eq('sync_enabled', true)
    counts.set(c.id, count ?? 0)
  }

  return (data ?? []).map((c) => ({
    id: c.id,
    platform: c.platform,
    shop_id: c.shop_id,
    shop_name: c.shop_name,
    active: c.active,
    connected: !!c.access_token,
    updated_at: c.updated_at,
    stock_buffer: c.stock_buffer ?? 2,
    min_stock_to_list: c.min_stock_to_list ?? 5,
    linked_products: counts.get(c.id) ?? 0,
  }))
}
