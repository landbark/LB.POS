import { createHmac } from 'crypto'

// Lazada Open Platform client — เอกสาร: https://open.lazada.com/apps/doc/doc
//
// ต่างจาก Shopee ตรงที่ Lazada เปิดให้ผู้ขายรายย่อยสมัครเองได้ (App Category = "Seller In-house APP")
// แอปของเราเป็นแบบ Personal Self-Developed → ใช้ authorization policy "ABA" (Allow binding user to authorize)
// แปลว่าต้องเพิ่มร้านตัวเองเข้า "Authorized Seller Whitelist" ใน App Console ก่อน ถึงจะกดอนุญาตได้

// ปลายทาง auth ใช้ร่วมกันทุกประเทศ ส่วน API ธุรกิจแยกตามประเทศ — ร้านเราอยู่ไทย
const AUTH_HOST = 'https://auth.lazada.com/rest'
const API_HOST = 'https://api.lazada.co.th/rest'
const AUTHORIZE_URL = 'https://auth.lazada.com/oauth/authorize'

/**
 * Callback URL ต้องตรงกับที่ลงทะเบียนไว้ใน App Console แบบตัวต่อตัว ไม่งั้นเจอ
 * "Redirect uri does not match the callback URL of the app" — จึงยึดค่าคงที่ ไม่ derive จาก request.url
 * (ตอนทดสอบบนเครื่องให้ตั้ง LAZADA_CALLBACK_URL แล้วเพิ่ม URL นั้นใน App Console ด้วย)
 */
export const CALLBACK_URL =
  process.env.LAZADA_CALLBACK_URL ?? 'https://pos.landbark.app/api/lazada/callback'

export interface LazadaCreds {
  appKey: string
  appSecret: string
}

/**
 * เซ็นชื่อ request ตามที่ Lazada กำหนด:
 *   1. เรียงพารามิเตอร์ทั้งหมดตามชื่อแบบ ASCII
 *   2. ต่อกันเป็น key+value ติดกันรวด (ไม่มีตัวคั่น)
 *   3. เอา api path แปะหน้า
 *   4. HMAC-SHA256 ด้วย App Secret แล้วแปลงเป็น hex ตัวพิมพ์ใหญ่
 * พารามิเตอร์ธุรกิจ (เช่น payload) ต้องรวมอยู่ในลายเซ็นด้วย
 */
function sign(appSecret: string, apiPath: string, params: Record<string, string>) {
  const base =
    apiPath +
    Object.keys(params)
      .sort()
      .map((k) => k + params[k])
      .join('')
  return createHmac('sha256', appSecret).update(base).digest('hex').toUpperCase()
}

// Lazada ต้องการ timestamp เป็นมิลลิวินาที และห้ามเพี้ยนจาก UTC เกิน 7200 วินาที
function timestamp() {
  return String(Date.now())
}

/** ลิงก์ให้เจ้าของร้านกดอนุญาตแอปของเรา — redirectUri ต้องตรงกับ Callback URL ที่ตั้งไว้ใน App Console เป๊ะ ๆ */
export function buildAuthorizeUrl(appKey: string, redirectUri: string, state?: string) {
  const url = new URL(AUTHORIZE_URL)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('force_auth', 'true')
  url.searchParams.set('redirect_uri', redirectUri)
  url.searchParams.set('client_id', appKey)
  if (state) url.searchParams.set('state', state)
  return url.toString()
}

interface LazadaEnvelope {
  code?: string
  type?: string
  message?: string
  detail?: unknown
  request_id?: string
}

// Lazada ตอบ HTTP 200 แม้ตอน error — ต้องดูที่ field `code` ("0" = สำเร็จ) ไม่ใช่ status
function unwrap<T>(data: T & LazadaEnvelope, fallback: string): T {
  if (data.code && data.code !== '0') {
    const detail = typeof data.detail === 'string' ? ` (${data.detail})` : ''
    throw new Error(`${data.message || fallback}${detail} [code ${data.code}]`)
  }
  return data
}

/** ยิง request ไปที่ Lazada — ใส่ common params + ลายเซ็นให้อัตโนมัติ */
async function request<T>(
  { appKey, appSecret }: LazadaCreds,
  {
    host,
    path,
    accessToken,
    params = {},
    method = 'POST',
  }: {
    host: string
    path: string
    accessToken?: string
    params?: Record<string, string>
    method?: 'GET' | 'POST'
  }
): Promise<T> {
  const all: Record<string, string> = {
    ...params,
    app_key: appKey,
    sign_method: 'sha256',
    timestamp: timestamp(),
  }
  if (accessToken) all.access_token = accessToken
  all.sign = sign(appSecret, path, all)

  const body = new URLSearchParams(all)
  const res =
    method === 'GET'
      ? await fetch(`${host}${path}?${body.toString()}`)
      : await fetch(`${host}${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
        })

  const text = await res.text()
  let data: T & LazadaEnvelope
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error(`Lazada ตอบกลับไม่ใช่ JSON (HTTP ${res.status}): ${text.slice(0, 200)}`)
  }
  return unwrap(data, `เรียก Lazada API ${path} ไม่สำเร็จ`)
}

export interface LazadaToken {
  access_token: string
  refresh_token: string
  /** อายุ access_token เป็นวินาที (ปกติ 864000 = 10 วัน) */
  expires_in: number
  /** อายุ refresh_token เป็นวินาที (ปกติ 4320000 = 50 วัน) — หมดอายุแล้วต้องให้ร้านกดอนุญาตใหม่ */
  refresh_expires_in: number
  account?: string
  country?: string
  country_user_info?: { country: string; user_id: string; seller_id: string; short_code: string }[]
}

/** แลก code จาก callback เป็น token — ต้องเรียกภายใน 30 นาทีหลังร้านกดอนุญาต */
export function createToken(creds: LazadaCreds, code: string) {
  return request<LazadaToken>(creds, {
    host: AUTH_HOST,
    path: '/auth/token/create',
    params: { code },
  })
}

/** ต่ออายุ access_token — ทำก่อนหมดอายุเสมอ ไม่งั้นต้องให้ร้านกดอนุญาตใหม่ */
export function refreshToken(creds: LazadaCreds, token: string) {
  return request<LazadaToken>(creds, {
    host: AUTH_HOST,
    path: '/auth/token/refresh',
    params: { refresh_token: token },
  })
}

export interface LazadaSku {
  SkuId: number
  SellerSku: string
  ShopSku?: string
  quantity?: number
  price?: number
  Status?: string
}

export interface LazadaProduct {
  item_id: number
  attributes?: { name?: string }
  skus?: LazadaSku[]
}

/**
 * ดึงรายการสินค้าบนร้าน — ใช้จับคู่ SellerSku ฝั่ง Lazada กับ SKU ใน POS
 * filter: all | live | inactive | deleted | pending | rejected | sold-out
 */
export async function getProducts(
  creds: LazadaCreds,
  accessToken: string,
  { offset = 0, limit = 50, filter = 'all' }: { offset?: number; limit?: number; filter?: string } = {}
) {
  const data = await request<{ data?: { total_products?: number; products?: LazadaProduct[] } }>(creds, {
    host: API_HOST,
    path: '/products/get',
    accessToken,
    method: 'GET',
    params: { offset: String(offset), limit: String(limit), filter },
  })
  return {
    total: data.data?.total_products ?? 0,
    products: data.data?.products ?? [],
  }
}

function escapeXml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export interface StockUpdate {
  itemId: number | string
  skuId: number | string
  sellerSku: string
  quantity: number
}

/** จำนวน SKU สูงสุดต่อ 1 request — Lazada จำกัด 50 แต่แนะนำไม่เกิน 20 (เกิน 20 เจอ error 513 บ่อย) */
export const STOCK_BATCH_SIZE = 20

/**
 * อัปเดตจำนวนสต็อกของ SKU บน Lazada (ไม่แตะราคา)
 * payload เป็น XML และถูกนับรวมในลายเซ็นด้วย — ส่งทีละไม่เกิน STOCK_BATCH_SIZE
 */
export async function updateStock(creds: LazadaCreds, accessToken: string, updates: StockUpdate[]) {
  if (updates.length === 0) return { updated: 0 }
  if (updates.length > 50) throw new Error('อัปเดตได้สูงสุด 50 SKU ต่อครั้ง')

  const skus = updates
    .map(
      (u) =>
        `<Sku><ItemId>${u.itemId}</ItemId><SkuId>${u.skuId}</SkuId>` +
        `<SellerSku>${escapeXml(u.sellerSku)}</SellerSku>` +
        `<Quantity>${Math.max(0, Math.floor(u.quantity))}</Quantity></Sku>`
    )
    .join('')

  await request(creds, {
    host: API_HOST,
    path: '/product/price_quantity/update',
    accessToken,
    params: { payload: `<Request><Product><Skus>${skus}</Skus></Product></Request>` },
  })

  return { updated: updates.length }
}

export interface LazadaOrder {
  order_id: number
  order_number: number
  /** รูปแบบ "2026-12-07 10:48:23 +0700" — แปลงด้วย parseLazadaTime */
  created_at: string
  statuses: string[]
  price: string
}

export interface LazadaOrderItem {
  order_id: number
  order_item_id: number
  sku: string
  name: string
  item_price: number
  paid_price: number
  status: string
}

/** หน้าละไม่เกิน 100 ตามที่ Lazada กำหนด */
const ORDERS_PAGE_SIZE = 100

/**
 * ดึงออเดอร์ที่สร้างหลังเวลาที่กำหนด (ทุกสถานะ) — วนหน้าให้จนครบ
 * ต้องการสิทธิ์อ่านออเดอร์ ซึ่งแอปแบบ Seller In-house ได้มาตั้งแต่ตอนร้านกดอนุญาต
 */
export async function getOrders(creds: LazadaCreds, accessToken: string, createdAfter: Date) {
  const orders: LazadaOrder[] = []
  for (let offset = 0; ; offset += ORDERS_PAGE_SIZE) {
    const data = await request<{ data?: { orders?: LazadaOrder[]; countTotal?: number } }>(creds, {
      host: API_HOST,
      path: '/orders/get',
      accessToken,
      method: 'GET',
      params: {
        created_after: createdAfter.toISOString(),
        sort_by: 'created_at',
        sort_direction: 'ASC',
        offset: String(offset),
        limit: String(ORDERS_PAGE_SIZE),
      },
    })
    const page = data.data?.orders ?? []
    orders.push(...page)
    if (page.length < ORDERS_PAGE_SIZE) return orders
  }
}

/** ขอรายการสินค้าได้ครั้งละไม่เกิน 50 ออเดอร์ */
const ORDER_ITEMS_BATCH = 50

/**
 * รายการสินค้าของแต่ละออเดอร์ — Lazada แตกเป็นแถวละ 1 ชิ้นเสมอ (ซื้อ 2 ชิ้น = 2 แถว SKU เดียวกัน)
 * แต่ละแถวมีสถานะของตัวเอง เพราะยกเลิกได้ทีละชิ้น
 */
export async function getOrderItems(creds: LazadaCreds, accessToken: string, orderIds: (number | string)[]) {
  const items: LazadaOrderItem[] = []
  for (let i = 0; i < orderIds.length; i += ORDER_ITEMS_BATCH) {
    const batch = orderIds.slice(i, i + ORDER_ITEMS_BATCH)
    const data = await request<{ data?: { order_id: number; order_items?: LazadaOrderItem[] }[] }>(creds, {
      host: API_HOST,
      path: '/orders/items/get',
      accessToken,
      method: 'GET',
      params: { order_ids: JSON.stringify(batch.map(Number)) },
    })
    for (const row of data.data ?? []) items.push(...(row.order_items ?? []))
  }
  return items
}

/** "2026-12-07 10:48:23 +0700" → Date (รูปแบบนี้ไม่ใช่ ISO ส่งให้ new Date ตรง ๆ ไม่ได้ทุกที่) */
export function parseLazadaTime(value: string) {
  const m = value.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-])(\d{2})(\d{2})$/)
  return new Date(m ? `${m[1]}T${m[2]}${m[3]}${m[4]}:${m[5]}` : value)
}
