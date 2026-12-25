'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Copy } from 'lucide-react'
import toast from 'react-hot-toast'
import { uploadImage } from '@/app/admin/acu/ui'

export function CopyNumber({ no }: { no: string }) {
  return (
    <button onClick={() => navigator.clipboard.writeText(no).then(() => toast.success('คัดลอกเลขบัญชีแล้ว'), () => toast.error('คัดลอกไม่ได้ กดค้างที่เลขแทน'))}
      className="my-1 inline-flex items-center gap-2 text-2xl font-mono font-bold text-gray-900 select-all">{no}<Copy size={18} className="text-gray-400" aria-label="คัดลอกเลขบัญชี" /></button>
  )
}

export default function SlipUpload({ token, sent, note }: { token: string; sent: boolean; note: string | null }) {
  const router = useRouter()
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try {
      await uploadImage(file, `/api/acu/public/${token}/slip`)
      toast.success('ส่งสลิปแล้ว รอคุณหมอยืนยัน')
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'ส่งไม่สำเร็จ ลองอีกครั้ง')
    }
    setBusy(false)
  }

  return (
    <section className="bg-white rounded-2xl p-5 shadow-sm text-center space-y-3">
      {note && !sent && <p className="text-sm text-red-600">{note}</p>}
      {sent && <p className="text-sm text-green-700">ได้รับสลิปแล้ว รอคุณหมอเช็คยอดและยืนยันนัด</p>}
      <input ref={ref} type="file" accept="image/*" onChange={pick} className="hidden" />
      <button onClick={() => ref.current?.click()} disabled={busy} style={sent ? undefined : { background: '#C4865A' }}
        className={`w-full py-3 rounded-xl font-semibold disabled:opacity-60 ${sent ? 'border border-gray-300 text-gray-600' : 'text-white'}`}>
        {busy ? 'กำลังส่ง...' : sent ? 'ส่งสลิปใหม่' : 'แนบสลิปโอนเงิน'}
      </button>
    </section>
  )
}
