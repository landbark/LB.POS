'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, Minus, Plus, Printer, RefreshCw, Search, X } from 'lucide-react'
import { confirmDialog } from '@/lib/confirm'
import {
  PER_SHEET, buildCodeIndex, emptySlots, sheetCount, skuConflict, skuProblem,
} from '@/lib/skuLabel'
import SkuLabelSheets, { type SkuLabel } from './SkuLabelSheets'

export interface LabelProduct {
  id: string
  name: string
  sku: string | null
  barcode: string | null
  price: number
  active: boolean
  is_service: boolean
  replaced_by_unit_id: string | null
}

interface Line {
  id: string
  qty: number
}

const MAX_QTY = 999
const count = (n: number) => n.toLocaleString('th-TH')

export default function SkuLabelClient({
  products,
  units,
  initialIds,
}: {
  products: LabelProduct[]
  units: { product_id: string; unit_name: string; sku: string | null; barcode: string | null }[]
  initialIds: string[]
}) {
  const router = useRouter()
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])
  const codeIndex = useMemo(() => buildCodeIndex({ products, units }), [products, units])

  // มาจากหน้าสินค้าตัวเดียว = ส่วนใหญ่จะพิมพ์ทั้งแผ่น ตั้งต้นให้เต็มแผ่นเลย
  // เลือกมาหลายตัว = ตั้งตัวละ 1 แล้วค่อยใส่จำนวนเอง
  const [lines, setLines] = useState<Line[]>(() => {
    const seen = new Set<string>()
    const ids = initialIds.filter((id) => byId.has(id) && !seen.has(id) && seen.add(id))
    return ids.map((id) => ({ id, qty: ids.length === 1 ? PER_SHEET : 1 }))
  })
  const [showPrice, setShowPrice] = useState(false)
  const [query, setQuery] = useState('')
  const [fillId, setFillId] = useState('')

  // เหตุผลที่พิมพ์ไม่ได้ของแต่ละตัว — ไทยใน SKU, ไม่มี SKU, SKU ซ้ำกับรหัสอื่น
  const problems = useMemo(() => {
    const map = new Map<string, string>()
    for (const { id } of lines) {
      const p = byId.get(id)
      if (!p) continue
      const why = skuProblem(p.sku) ?? skuConflict(p, codeIndex)
      if (why) map.set(id, why)
    }
    return map
  }, [lines, byId, codeIndex])

  const active = lines.filter((l) => l.qty > 0 && byId.has(l.id))
  const blocked = active.filter((l) => problems.has(l.id))
  const printable = active.filter((l) => !problems.has(l.id))

  // เรียงต่อกันตามลำดับสินค้า — ฉลากของตัวเดียวกันอยู่ติดกัน ตัดแล้วไม่ต้องคัดแยก
  const labels: SkuLabel[] = printable.flatMap((l) => {
    const p = byId.get(l.id)!
    const label = { name: p.name, sku: p.sku!.trim(), price: p.price }
    return Array.from({ length: l.qty }, () => label)
  })
  const total = labels.length
  const sheets = sheetCount(total)
  const empty = emptySlots(total)
  const fillTarget = printable.some((l) => l.id === fillId) ? fillId : printable[printable.length - 1]?.id ?? ''

  const results = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (terms.length === 0) return []
    return products
      .filter((p) => !p.is_service && !p.replaced_by_unit_id)
      .filter((p) => {
        const hay = `${p.name} ${p.sku ?? ''} ${p.barcode ?? ''}`.toLowerCase()
        return terms.every((t) => hay.includes(t))
      })
      .sort((a, b) => Number(b.active) - Number(a.active))
      .slice(0, 8)
  }, [products, query])

  function setQty(id: string, qty: number) {
    const q = Math.max(0, Math.min(MAX_QTY, Math.floor(Number.isFinite(qty) ? qty : 0)))
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, qty: q } : l)))
  }

  function add(id: string) {
    setLines((prev) => (prev.some((l) => l.id === id) ? prev : [...prev, { id, qty: 1 }]))
    setQuery('')
  }

  function remove(id: string) {
    setLines((prev) => prev.filter((l) => l.id !== id))
  }

  function fillSheet() {
    if (!fillTarget || empty === 0) return
    setLines((prev) => prev.map((l) => (l.id === fillTarget ? { ...l, qty: l.qty + empty } : l)))
  }

  async function print() {
    if (total === 0 || blocked.length > 0) return
    const { confirmed } = await confirmDialog({
      title: `พิมพ์ ${count(sheets)} แผ่น (${count(total)} ชิ้น)?`,
      message: [
        'ในหน้าต่างพิมพ์ ตั้งให้ครบก่อนกดพิมพ์:',
        '• เครื่องพิมพ์: เครื่องพิมพ์ใบปะหน้า (EasyPrint)',
        '• ขนาดกระดาษ: 100 × 150 มม.',
        '• Scale: 100% (ไม่ใช่ Fit to page)',
        '• Margins: None',
        '',
        'ถ้า scale หรือขอบไม่ตรง QR จะเล็กลงและเส้นตัดจะเลื่อน ซ้อนตัดหลายแผ่นไม่ได้',
      ].join('\n'),
      confirmLabel: 'เปิดหน้าต่างพิมพ์',
      tone: 'primary',
    })
    if (confirmed) window.print()
  }

  return (
    <div className="min-h-screen bg-gray-50 print:bg-white">
      <div className="no-print sticky top-0 z-10 bg-white border-b border-gray-200 px-4 py-3 flex flex-wrap items-center gap-3">
        <button onClick={() => window.close()} className="text-sm text-gray-500 hover:text-gray-700">✕ ปิดหน้านี้</button>
        <h1 className="text-sm font-semibold text-gray-900">พิมพ์ฉลาก QR (SKU)</h1>
        <span className="text-sm text-gray-500">
          {total > 0 ? (
            <>
              {count(total)} ชิ้น · <b className="text-gray-900">{count(sheets)} แผ่น</b>
              {empty > 0 && <> · แผ่นสุดท้ายว่าง {empty} ช่อง</>}
            </>
          ) : (
            'ยังไม่มีฉลากที่จะพิมพ์'
          )}
        </span>
        <button
          onClick={print}
          disabled={total === 0 || blocked.length > 0}
          className="ml-auto flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-sm font-medium px-4 py-1.5 rounded-lg"
        >
          <Printer size={15} />
          พิมพ์
        </button>
      </div>

      <div className="no-print max-w-3xl mx-auto px-4 pt-4 space-y-4">
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          ก่อนพิมพ์: เลือก<b>เครื่องพิมพ์ใบปะหน้า</b> · กระดาษ <b>100 × 150 มม.</b> · Scale <b>100%</b> · Margins <b>None</b>
          <span className="block text-xs text-amber-800 mt-0.5">
            แผ่นละ {PER_SHEET} ชิ้น (2 × 5) ตัดตามเส้นประเป็นชิ้นละ 5 × 3 ซม. — เส้นตัดอยู่ที่เดิมทุกแผ่น ซ้อนตัดพร้อมกันได้
          </span>
        </div>

        <div className="bg-white rounded-xl border border-gray-200">
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-gray-100">
            <p className="text-sm font-semibold text-gray-900">สินค้าที่จะพิมพ์</p>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={showPrice}
                onChange={(e) => setShowPrice(e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
              แสดงราคา
            </label>
          </div>

          {lines.length === 0 && (
            <p className="px-4 py-6 text-center text-sm text-gray-400">ยังไม่ได้เลือกสินค้า — ค้นหาเพิ่มด้านล่าง</p>
          )}

          <ul className="divide-y divide-gray-100">
            {lines.map((l) => {
              const p = byId.get(l.id)
              if (!p) return null
              const why = problems.get(l.id)
              return (
                <li key={l.id} className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-gray-900 truncate">{p.name}</p>
                      <p className="text-xs text-gray-500">
                        SKU: <span className="font-mono">{p.sku || '—'}</span>
                        {showPrice && <> · ฿{p.price.toLocaleString('th-TH')}</>}
                        {!p.active && <span className="ml-1 text-amber-700">· งดจำหน่าย</span>}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => setQty(l.id, l.qty - 1)}
                        className="w-8 h-8 flex items-center justify-center rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50"
                        aria-label="ลดจำนวน"
                      >
                        <Minus size={14} />
                      </button>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={MAX_QTY}
                        value={l.qty}
                        onChange={(e) => setQty(l.id, Number(e.target.value))}
                        onFocus={(e) => e.target.select()}
                        className="w-16 h-8 text-center border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                        aria-label="จำนวนชิ้น"
                      />
                      <button
                        onClick={() => setQty(l.id, l.qty + 1)}
                        className="w-8 h-8 flex items-center justify-center rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50"
                        aria-label="เพิ่มจำนวน"
                      >
                        <Plus size={14} />
                      </button>
                      <span className="text-xs text-gray-400 w-6">ชิ้น</span>
                      <button
                        onClick={() => remove(l.id)}
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"
                        aria-label="เอาออก"
                      >
                        <X size={15} />
                      </button>
                    </div>
                  </div>
                  {why && (
                    <div className="mt-2 flex items-start gap-2 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800">
                      <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                      <span className="flex-1">{why}</span>
                      <a
                        href={`/admin/products/${p.id}`}
                        target="_blank"
                        className="shrink-0 font-medium text-red-700 underline underline-offset-2"
                      >
                        แก้ SKU
                      </a>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>

          <div className="relative px-4 py-3 border-t border-gray-100">
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ค้นหาสินค้าเพิ่ม (ชื่อ / SKU / บาร์โค้ด)"
                className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>
            {results.length > 0 && (
              <ul className="mt-2 rounded-lg border border-gray-200 divide-y divide-gray-100 overflow-hidden">
                {results.map((p) => {
                  const added = lines.some((l) => l.id === p.id)
                  return (
                    <li key={p.id}>
                      <button
                        onClick={() => add(p.id)}
                        disabled={added}
                        className="w-full flex items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-blue-50 disabled:opacity-50 disabled:hover:bg-transparent"
                      >
                        <span className="min-w-0 truncate text-gray-900">{p.name}</span>
                        <span className="shrink-0 text-xs text-gray-500 font-mono">
                          {added ? 'อยู่ในรายการแล้ว' : p.sku || 'ไม่มี SKU'}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>

        {blocked.length > 0 && (
          <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
            <p className="flex-1">
              มีสินค้า {blocked.length} ตัวที่ SKU ใช้พิมพ์ QR ไม่ได้ — แก้ SKU แล้วกด &quot;ตรวจใหม่&quot; หรือเอาออกจากรายการก่อน
            </p>
            <button
              onClick={() => router.refresh()}
              className="shrink-0 flex items-center gap-1 text-xs font-medium text-red-700 hover:text-red-900"
            >
              <RefreshCw size={13} />
              ตรวจใหม่
            </button>
          </div>
        )}

        {empty > 0 && printable.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
            <span>
              แผ่นสุดท้ายเหลือ <b>{empty} ช่อง</b>
            </span>
            <span className="text-blue-700">เติมด้วย</span>
            <select
              value={fillTarget}
              onChange={(e) => setFillId(e.target.value)}
              className="min-w-0 max-w-[16rem] border border-blue-200 bg-white rounded-lg px-2 py-1 text-sm"
            >
              {printable.map((l) => (
                <option key={l.id} value={l.id}>
                  {byId.get(l.id)?.name}
                </option>
              ))}
            </select>
            <button
              onClick={fillSheet}
              className="ml-auto bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-3 py-1.5 rounded-lg"
            >
              เติมให้เต็มแผ่น (+{empty})
            </button>
          </div>
        )}

        {total > 0 && (
          <p className="text-xs text-gray-500">
            ตัวอย่าง — ขนาดจริงตอนพิมพ์ ฉลากเรียงซ้ายไปขวา บนลงล่าง ตามลำดับสินค้าในรายการ
          </p>
        )}
      </div>

      <div className="px-4 pt-3 pb-10 print:p-0">
        <SkuLabelSheets labels={labels} showPrice={showPrice} />
      </div>
    </div>
  )
}
