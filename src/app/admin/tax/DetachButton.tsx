'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'
import { resolveDuplicate } from './actions'

// เอกสารประกอบที่จริงๆ เป็นคนละบิล → กลับเป็น "รอตรวจ" แล้วยืนยันเป็นรายการแยก
export default function DetachButton({ id }: { id: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true)
        try {
          await resolveDuplicate(id, 'separate')
          toast.success('ย้ายเป็นรายการรอตรวจแล้ว — ตรวจแล้วกดยืนยัน')
          router.refresh()
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'เกิดข้อผิดพลาด')
        } finally {
          setBusy(false)
        }
      }}
      className="mt-2 block rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
    >
      {busy ? 'กำลังบันทึก...' : 'ไม่ใช่บิลเดียวกัน — นับเป็นรายการแยก'}
    </button>
  )
}
