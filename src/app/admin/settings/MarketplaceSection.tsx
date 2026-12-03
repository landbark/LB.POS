'use client'

import { useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useRouter } from 'next/navigation'
import { Store as StoreIcon, Link2, CheckCircle2 } from 'lucide-react'
import toast from 'react-hot-toast'
import type { MarketplaceChannel, MarketplacePlatform } from '@/lib/types'

// แต่ละแพลตฟอร์มเรียกชื่อ credential ไม่เหมือนกัน แต่เก็บลงคอลัมน์เดียวกัน (partner_id / partner_key)
const PLATFORMS = [
  {
    platform: 'shopee' as const,
    label: 'Shopee',
    idLabel: 'Partner ID',
    keyLabel: 'Partner Key',
    buttonClass: 'bg-orange-500 hover:bg-orange-600',
  },
  {
    platform: 'lazada' as const,
    label: 'Lazada',
    idLabel: 'App Key',
    keyLabel: 'App Secret',
    buttonClass: 'bg-blue-600 hover:bg-blue-700',
  },
]

export default function MarketplaceSection({ channels }: { channels: MarketplaceChannel[] }) {
  return (
    <section className="bg-white rounded-xl shadow-sm border border-gray-100 p-6">
      <div className="flex items-center gap-2 mb-1">
        <StoreIcon size={18} className="text-gray-400" />
        <h2 className="text-lg font-semibold text-gray-900">ช่องทางขายออนไลน์</h2>
      </div>
      <p className="text-xs text-gray-500 mb-4">
        เชื่อมต่อร้าน Shopee/Lazada เพื่อตัดสต็อคอัตโนมัติ — ต้องสมัคร Developer App ของแพลตฟอร์มเองก่อน (ดูขั้นตอนจาก Claude ในแชท)
      </p>

      <div className="space-y-3">
        {PLATFORMS.map((config) => (
          <ChannelCard
            key={config.platform}
            config={config}
            channel={channels.find((c) => c.platform === config.platform) ?? null}
          />
        ))}
      </div>

      <div className="border border-gray-100 rounded-lg p-4 mt-3 opacity-50">
        <div className="flex items-center justify-between">
          <p className="font-medium text-gray-900">TikTok Shop</p>
          <span className="inline-flex text-xs px-2 py-0.5 rounded-full font-medium bg-gray-100 text-gray-500">
            ยังไม่เปิดใช้งาน
          </span>
        </div>
      </div>
    </section>
  )
}

function ChannelCard({
  config,
  channel,
}: {
  config: { platform: MarketplacePlatform; label: string; idLabel: string; keyLabel: string; buttonClass: string }
  channel: MarketplaceChannel | null
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const status = searchParams.get(config.platform)

  const [partnerId, setPartnerId] = useState('')
  const [partnerKey, setPartnerKey] = useState('')
  const [showForm, setShowForm] = useState(!channel)
  const [loading, setLoading] = useState(false)

  async function saveCredentials() {
    if (!partnerId.trim() || !partnerKey.trim()) {
      toast.error(`กรุณาใส่ ${config.idLabel} และ ${config.keyLabel} ให้ครบ`)
      return
    }
    setLoading(true)
    const res = await fetch('/api/admin/marketplace/channels', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: config.platform, partner_id: partnerId.trim(), partner_key: partnerKey.trim() }),
    })
    const data = await res.json()
    setLoading(false)
    if (!res.ok) {
      toast.error('บันทึกไม่สำเร็จ: ' + (data.error ?? ''))
      return
    }
    toast.success(`บันทึกแล้ว — กด "เชื่อมต่อร้าน ${config.label}" ต่อได้เลย`)
    setShowForm(false)
    router.refresh()
  }

  return (
    <div className="border border-gray-100 rounded-lg p-4">
      <div className="flex items-center justify-between mb-2">
        <p className="font-medium text-gray-900">{config.label}</p>
        {channel?.connected ? (
          <span className="inline-flex text-xs px-2 py-0.5 rounded-full font-medium bg-green-100 text-green-700">
            เชื่อมต่อแล้ว{channel.shop_id ? ` (ร้าน ${channel.shop_id})` : ''}
          </span>
        ) : (
          <span className="inline-flex text-xs px-2 py-0.5 rounded-full font-medium bg-gray-100 text-gray-500">
            ยังไม่เชื่อมต่อ
          </span>
        )}
      </div>

      {status === 'connected' && (
        <div className="flex items-center gap-2 bg-green-50 text-green-700 text-sm rounded-lg px-3 py-2 mb-3">
          <CheckCircle2 size={16} /> เชื่อมต่อร้าน {config.label} สำเร็จแล้ว
        </div>
      )}
      {status === 'error' && (
        <div className="bg-red-50 text-red-700 text-sm rounded-lg px-3 py-2 mb-3">
          เชื่อมต่อไม่สำเร็จ: {searchParams.get('message') ?? 'เกิดข้อผิดพลาด'}
        </div>
      )}
      {status === 'missing_credentials' && (
        <div className="bg-amber-50 text-amber-700 text-sm rounded-lg px-3 py-2 mb-3">
          กรุณาใส่ {config.idLabel}/{config.keyLabel} ก่อนกดเชื่อมต่อร้าน
        </div>
      )}

      {!showForm ? (
        <button onClick={() => setShowForm(true)} className="text-sm text-blue-600 hover:text-blue-700 font-medium">
          {channel ? `แก้ไข ${config.idLabel}/${config.keyLabel}` : `ใส่ ${config.idLabel}/${config.keyLabel}`}
        </button>
      ) : (
        <div className="space-y-2 max-w-sm">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">{config.idLabel}</label>
            <input
              type="text" value={partnerId} onChange={(e) => setPartnerId(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">{config.keyLabel}</label>
            <input
              type="password" value={partnerKey} onChange={(e) => setPartnerKey(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <button
            onClick={saveCredentials}
            disabled={loading}
            className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg"
          >
            {loading ? 'กำลังบันทึก...' : 'บันทึก'}
          </button>
        </div>
      )}

      {channel && !channel.connected && !showForm && (
        <a
          href={`/api/${config.platform}/authorize`}
          className={`mt-3 inline-flex items-center gap-1.5 ${config.buttonClass} text-white text-sm font-medium px-4 py-2 rounded-lg`}
        >
          <Link2 size={14} /> เชื่อมต่อร้าน {config.label}
        </a>
      )}
    </div>
  )
}
