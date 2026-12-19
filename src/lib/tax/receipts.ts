import { createAdminClient } from '@/lib/supabase/admin'

export const TAX_RECEIPT_BUCKET = 'tax-receipts'

// พอให้ตรวจบิลจบโดยรูปไม่หมดอายุกลางทาง แต่ลิงก์ที่ก๊อปออกไปใช้ไม่ได้ภายในวัน
const SIGNED_URL_TTL_SECONDS = 60 * 60

/** server เท่านั้น — สร้าง signed URL ของรูปเอกสาร (bucket เป็น private) */
export async function getTaxReceiptUrl(path: string | null): Promise<string | null> {
  if (!path) return null
  const { data, error } = await createAdminClient()
    .storage.from(TAX_RECEIPT_BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS)
  if (error) {
    console.error('[tax receipts] createSignedUrl error:', error)
    return null
  }
  return data.signedUrl
}
