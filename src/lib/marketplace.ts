import { createAdminClient } from '@/lib/supabase/admin'
import type { MarketplaceChannel, MarketplacePlatform } from '@/lib/types'
import { DEFAULT_STOCK_RULE, type StockRule } from '@/lib/stock-publish'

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
    stock_buffer: c.stock_buffer ?? DEFAULT_STOCK_RULE.stock_buffer,
    min_stock_to_list: c.min_stock_to_list ?? DEFAULT_STOCK_RULE.min_stock_to_list,
    linked_products: counts.get(c.id) ?? 0,
  }))
}

/**
 * กฎกันชนสต็อกของช่องทางนั้น — ใช้ฝั่ง server component
 * ยังไม่ได้ตั้ง (หรือยังไม่มีแถว อย่าง Shopee ที่ยังไม่ต่อ API) ก็ใช้ค่าเริ่มต้น
 */
export async function getStockRule(platform: MarketplacePlatform): Promise<StockRule> {
  const admin = createAdminClient()
  const { data } = await admin
    .from('marketplace_channels')
    .select('stock_buffer, min_stock_to_list')
    .eq('platform', platform)
    .maybeSingle()

  return {
    stock_buffer: data?.stock_buffer ?? DEFAULT_STOCK_RULE.stock_buffer,
    min_stock_to_list: data?.min_stock_to_list ?? DEFAULT_STOCK_RULE.min_stock_to_list,
  }
}
