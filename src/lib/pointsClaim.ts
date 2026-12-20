import { primaryCustomerHost } from '@/lib/staff-host'

// ลูกค้าสแกน QR หลังจ่ายเงินแล้ว รับแต้มของบิลที่พนักงานไม่ได้ใส่ชื่อลูกค้าเอง
//
// บิลที่ไม่ผูกลูกค้าเก็บ points_earned ไว้อยู่แล้วตั้งแต่ตอนขาย (คิดตามกฎแต้มวันนั้น)
// การรับแต้มจึงแค่ผูกลูกค้าเข้ากับบิล แล้วออกก้อนแต้มตามตัวเลขเดิม ไม่คิดใหม่
//
// รหัสใน QR คือ id ของบิล (UUID เดายาก) — ระดับเดียวกับลิงก์ใบเสร็จ /print/receipt/[id]
// ที่ลูกค้าเปิดได้อยู่แล้ว และใช้ได้ครั้งเดียว: พอผูกลูกค้าแล้วสแกนซ้ำก็ไม่ได้อะไร

/** สแกนรับแต้มได้ภายในกี่วันหลังขาย */
export const CLAIM_WINDOW_DAYS = 7

export const claimPath = (txId: string) => `/account/claim/${txId}`

/** ลิงก์เต็มบนโดเมนลูกค้า — จอสองกับใบเสร็จเปิดจาก pos.landbark.app แต่ลูกค้าต้องไปหน้าเว็บร้าน */
export const claimUrl = (txId: string) => `https://${primaryCustomerHost()}${claimPath(txId)}`

export interface ClaimableBill {
  status: string
  sales_channel: string | null
  points_earned: number
  created_at: string
  customer_id?: string | null
  /** ใบเสร็จดึงลูกค้าแบบ join มาแทน id */
  customers?: unknown
}

export type ClaimBlock = 'cancelled' | 'not-store' | 'no-points' | 'expired' | 'taken'

/** บิลนี้ยังสแกนรับแต้มได้ไหม — null = ได้ */
export function claimBlock(bill: ClaimableBill, now = Date.now()): ClaimBlock | null {
  if (bill.status === 'cancelled') return 'cancelled'
  if (bill.customer_id || bill.customers) return 'taken'
  if (bill.sales_channel && bill.sales_channel !== 'store') return 'not-store'
  if (!(bill.points_earned > 0)) return 'no-points'
  const age = now - new Date(bill.created_at).getTime()
  if (age > CLAIM_WINDOW_DAYS * 24 * 60 * 60 * 1000) return 'expired'
  return null
}
