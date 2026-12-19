import { countByStatus, getTaxSettings } from './actions'
import TaxNav from './TaxNav'

// ภาษีร้าน — เห็นเฉพาะเจ้าของ (proxy.ts กันหน้า + RLS is_admin() ของตาราง tax_*)
export default async function TaxLayout({ children }: { children: React.ReactNode }) {
  let counts: [number, number] = [0, 0]
  let ready = true
  try {
    // getTaxSettings โยน error ถ้ายังไม่มีตาราง (countByStatus เงียบ)
    const [pending, duplicate] = await Promise.all([countByStatus('pending'), countByStatus('duplicate'), getTaxSettings()])
    counts = [pending, duplicate]
  } catch {
    ready = false
  }

  return (
    <div className="max-w-4xl">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">ภาษี / ใบเสร็จซื้อ</h1>
      <p className="text-sm text-gray-500 mb-4">
        บันทึกรายจ่ายจากบิลที่ส่งเข้าบอท Telegram ภาษี ยอดขายรายเดือน และประมาณการภาษีทั้งปี — เห็นเฉพาะเจ้าของร้าน
      </p>
      <TaxNav pendingCount={counts[0]} duplicateCount={counts[1]} />
      {ready ? children : (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          ยังไม่ได้รัน <code>supabase-migration-tax.sql</code> ใน Supabase SQL Editor
        </div>
      )}
    </div>
  )
}
