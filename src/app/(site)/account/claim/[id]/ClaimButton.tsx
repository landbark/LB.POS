'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'

export default function ClaimButton({ txId, points }: { txId: string; points: number }) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)

  async function claim() {
    setLoading(true)
    const res = await fetch('/api/shop/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ txId }),
    })
    const data = await res.json().catch(() => ({}))
    setLoading(false)

    if (!res.ok) {
      toast.error(data.error ?? 'รับแต้มไม่สำเร็จ')
      router.refresh()
      return
    }
    toast.success(`รับ ${points.toLocaleString('th-TH')} แต้มแล้ว`)
    router.refresh()
  }

  return (
    <button
      onClick={claim}
      disabled={loading}
      className="mt-5 w-full py-3 rounded-xl bg-brand-brown text-white font-bold hover:opacity-90 disabled:opacity-60"
    >
      {loading ? 'กำลังรับแต้ม…' : `รับ ${points.toLocaleString('th-TH')} แต้ม`}
    </button>
  )
}
