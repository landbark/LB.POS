'use client'

import { useEffect, useState } from 'react'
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
    // Shopee ไม่เปิด Open Platform ให้ร้านรายย่อย — ต่อ API ไม่ได้ ไม่มีปุ่มเชื่อมต่อ
    // แต่ตั้งกฎกันชนไว้ได้ — ไฟล์ Mass Update ที่หน้าสินค้าใช้ตัวเลขชุดนี้
    canConnect: false,
    canStockRule: true,
    stockRuleNote:
      'Shopee ยังต่อ API ไม่ได้ ตัวเลขนี้ใช้ตอนเติมสต็อกลงไฟล์ Mass Update ที่หน้า สินค้า → ปุ่ม Shopee',
  },
  {
    platform: 'lazada' as const,
    label: 'Lazada',
    idLabel: 'App Key',
    keyLabel: 'App Secret',
    buttonClass: 'bg-blue-600 hover:bg-blue-700',
    // Lazada เท่านั้นที่ต่อ API ซิงค์สต็อกได้จริง — Shopee ไม่เปิด Open Platform ให้ร้านรายย่อย
    canConnect: true,
    canStockRule: true,
    canSyncStock: true,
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
        เชื่อมต่อร้าน Lazada เพื่อตัดสต็อคอัตโนมัติ — ต้องสมัคร Developer App ของแพลตฟอร์มเองก่อน (ดูขั้นตอนจาก Claude ในแชท) · Shopee ต่อ API ไม่ได้ ตั้งได้แค่กฎกันชนสต็อก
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
  config: {
    platform: MarketplacePlatform
    label: string
    idLabel: string
    keyLabel: string
    buttonClass: string
    canConnect: boolean
    canStockRule?: boolean
    canSyncStock?: boolean
    stockRuleNote?: string
  }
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
        {!config.canConnect ? null : channel?.connected ? (
          <span className="inline-flex text-xs px-2 py-0.5 rounded-full font-medium bg-green-100 text-green-700">
            เชื่อมต่อแล้ว{channel.shop_id ? ` (ร้าน ${channel.shop_id})` : ''}
          </span>
        ) : (
          <span className="inline-flex text-xs px-2 py-0.5 rounded-full font-medium bg-gray-100 text-gray-500">
            ยังไม่เชื่อมต่อ
          </span>
        )}
      </div>

      {config.canConnect && status === 'connected' && (
        <div className="flex items-center gap-2 bg-green-50 text-green-700 text-sm rounded-lg px-3 py-2 mb-3">
          <CheckCircle2 size={16} /> เชื่อมต่อร้าน {config.label} สำเร็จแล้ว
        </div>
      )}
      {config.canConnect && status === 'error' && (
        <div className="bg-red-50 text-red-700 text-sm rounded-lg px-3 py-2 mb-3">
          เชื่อมต่อไม่สำเร็จ: {searchParams.get('message') ?? 'เกิดข้อผิดพลาด'}
        </div>
      )}
      {config.canConnect && status === 'missing_credentials' && (
        <div className="bg-amber-50 text-amber-700 text-sm rounded-lg px-3 py-2 mb-3">
          กรุณาใส่ {config.idLabel}/{config.keyLabel} ก่อนกดเชื่อมต่อร้าน
        </div>
      )}

      {!config.canConnect ? null : !showForm ? (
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

      {config.canConnect && channel && !channel.connected && !showForm && (
        <a
          href={`/api/${config.platform}/authorize`}
          className={`mt-3 inline-flex items-center gap-1.5 ${config.buttonClass} text-white text-sm font-medium px-4 py-2 rounded-lg`}
        >
          <Link2 size={14} /> เชื่อมต่อร้าน {config.label}
        </a>
      )}

      {config.canStockRule && (!config.canSyncStock || channel?.connected) && (
        <StockSyncPanel
          platform={config.platform}
          channel={channel}
          canSync={!!config.canSyncStock && !!channel?.connected}
          note={config.stockRuleNote}
        />
      )}
    </div>
  )
}

/**
 * ตั้งค่าและสั่งซิงค์สต็อกขึ้นมาร์เก็ตเพลส
 *
 * สต็อคมีกองเดียวใช้ร่วมกับหน้าร้าน — ไม่แบ่ง แต่กันไว้ไม่ดันขึ้นทั้งหมด เพราะหน้าร้านตัดสต็อค
 * ได้ทันทีที่ลูกค้ายื่นเงิน ขณะที่ออเดอร์ออนไลน์เข้ามาช้ากว่า ถ้าโชว์ตัวเลขจริงเป๊ะ ๆ
 * จะเจอกรณีรับออเดอร์ของที่เพิ่งขายหน้าร้านไป — Lazada ตัดคะแนนร้านหนักเวลาผู้ขายยกเลิกออเดอร์
 */
function StockSyncPanel({
  platform,
  channel,
  canSync,
  note,
}: {
  platform: MarketplacePlatform
  /** null ได้ — Shopee ยังไม่มีแถวของตัวเองจนกว่าจะกดบันทึกครั้งแรก */
  channel: MarketplaceChannel | null
  canSync: boolean
  note?: string
}) {
  const router = useRouter()
  const [buffer, setBuffer] = useState(String(channel?.stock_buffer ?? 2))
  const [minStock, setMinStock] = useState(String(channel?.min_stock_to_list ?? 3))
  const [busy, setBusy] = useState<'save' | 'import' | 'sync' | null>(null)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [elapsed, setElapsed] = useState(0)

  // ดึงรายการ/ซิงค์ใช้เวลาเป็นสิบวินาที เพราะต้องเว้นจังหวะไม่ให้ Lazada ตีกลับว่าเรียกถี่เกิน
  // ปุ่มที่ค้างเฉย ๆ ดูเหมือนแฮงค์ จนคนกดรีเฟรชทิ้งกลางคัน — เลยต้องเดินเลขให้เห็นว่ายังทำอยู่
  useEffect(() => {
    if (startedAt === null) return
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - startedAt) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [startedAt])

  function startLongJob(job: 'import' | 'sync') {
    setBusy(job)
    setElapsed(0)
    setStartedAt(Date.now())
  }

  function endLongJob() {
    setBusy(null)
    setStartedAt(null)
  }

  const dirty =
    buffer !== String(channel?.stock_buffer ?? 2) || minStock !== String(channel?.min_stock_to_list ?? 3)

  async function saveSettings() {
    setBusy('save')
    const res = await fetch('/api/admin/marketplace/channels', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        platform,
        stock_buffer: Number(buffer),
        min_stock_to_list: Number(minStock),
      }),
    })
    const data = await res.json()
    setBusy(null)
    if (!res.ok) return toast.error('บันทึกไม่สำเร็จ: ' + (data.error ?? ''))
    toast.success('บันทึกแล้ว — ใช้ตั้งแต่รอบซิงค์ถัดไป')
    router.refresh()
  }

  async function importListings() {
    startLongJob('import')
    const res = await fetch('/api/admin/marketplace/import', { method: 'POST' })
    const data = await res.json()
    endLongJob()
    if (!res.ok) return toast.error('ดึงรายการไม่สำเร็จ: ' + (data.error ?? ''))
    toast.success(
      `จับคู่ได้ ${data.synced} รายการจาก ${data.listings} ประกาศ` +
        (data.unmatchedCount ? ` · ไม่พบใน POS ${data.unmatchedCount} SKU` : ''),
      { duration: 7000 }
    )
    router.refresh()
  }

  async function syncNow() {
    startLongJob('sync')
    const res = await fetch('/api/marketplace/sync-stock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // ไม่ส่ง productIds = ทั้งร้าน แต่ route บังคับให้ระบุ จึงสั่งผ่านปุ่มนี้ด้วย all: true
      body: JSON.stringify({ all: true }),
    })
    const data = await res.json()
    endLongJob()
    if (!res.ok) return toast.error('ซิงค์ไม่สำเร็จ: ' + (data.error ?? ''))
    if (data.skipped) return toast(data.skipped)
    // ดัน 0 ไม่ได้แปลว่าพัง — แปลว่า Lazada ตรงกับ POS อยู่แล้ว ต้องบอกให้ชัดไม่งั้นเข้าใจผิด
    toast.success(
      (data.pushed
        ? `อัปเดตขึ้น Lazada ${data.pushed} รายการ · อีก ${data.unchanged} ตรงกันอยู่แล้ว`
        : `Lazada ตรงกับสต็อคใน POS อยู่แล้วทั้ง ${data.unchanged} รายการ ไม่มีอะไรต้องแก้`) +
        (data.failed ? ` · พลาด ${data.failed}` : ''),
      { duration: 7000 }
    )
    router.refresh()
  }

  return (
    <div className="mt-4 pt-4 border-t border-gray-100">
      <p className="text-sm font-medium text-gray-900 mb-1">
        {canSync ? 'ซิงค์สต็อกอัตโนมัติ' : 'กันสต็อกไว้ให้หน้าร้าน'}
      </p>
      <p className="text-xs text-gray-500 mb-3">
        ใช้สต็อคกองเดียวกับหน้าร้าน ไม่ต้องแบ่ง
        {canSync ? (
          <>
            {' '}· ตัดให้ทุกครั้งที่ปิดบิล และเทียบใหม่ทั้งร้านทุกเช้า 07:45
            {channel?.linked_products
              ? ` · จับคู่ไว้ ${channel.linked_products} รายการ`
              : ' · ยังไม่ได้ดึงรายการสินค้า'}
          </>
        ) : (
          note && <> · {note}</>
        )}
      </p>

      <div className="flex flex-wrap gap-3 mb-3">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">กันไว้ให้หน้าร้าน (ชิ้น)</label>
          <input
            type="number" min={0} value={buffer} onChange={(e) => setBuffer(e.target.value)}
            className="w-28 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">ต่ำกว่านี้ไม่ขึ้นขาย</label>
          <input
            type="number" min={0} value={minStock} onChange={(e) => setMinStock(e.target.value)}
            className="w-28 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>
      <p className="text-xs text-gray-400 mb-3">
        เหลือ {Number(minStock) || 0} ชิ้นหรือน้อยกว่า → โชว์ 0 · มากกว่านั้น → โชว์ สต็อคจริงลบ {Number(buffer) || 0}
      </p>

      <div className="flex flex-wrap gap-2">
        {dirty && (
          <button
            onClick={saveSettings} disabled={busy !== null}
            className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg"
          >
            {busy === 'save' ? 'กำลังบันทึก...' : 'บันทึกค่ากันชน'}
          </button>
        )}
        {canSync && (
          <>
            <button
              onClick={importListings} disabled={busy !== null}
              className="border border-gray-300 hover:bg-gray-50 disabled:opacity-50 text-gray-700 text-sm font-medium px-4 py-2 rounded-lg"
            >
              {busy === 'import' ? `กำลังดึง... ${elapsed} วิ` : `ดึงรายการสินค้าจาก ${platform}`}
            </button>
            <button
              onClick={syncNow} disabled={busy !== null || !channel?.linked_products}
              className="border border-gray-300 hover:bg-gray-50 disabled:opacity-50 text-gray-700 text-sm font-medium px-4 py-2 rounded-lg"
            >
              {busy === 'sync' ? `กำลังซิงค์... ${elapsed} วิ` : 'ซิงค์สต็อกเดี๋ยวนี้'}
            </button>
          </>
        )}
      </div>
      {(busy === 'sync' || busy === 'import') && (
        <p className="text-xs text-amber-700 mt-2">
          ส่งทีละชุดเพื่อไม่ให้ Lazada ตีกลับ ปกติใช้เวลาไม่เกินครึ่งนาที — อย่าเพิ่งปิดหรือรีเฟรชหน้านี้
        </p>
      )}
    </div>
  )
}
