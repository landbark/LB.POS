'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'
import { confirmDialog } from '@/lib/confirm'
import { createTransaction, updateTransaction, confirmTransaction, deleteTransaction } from './actions'
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, suspiciousDate, type TaxTransaction, type TaxTransactionType } from '@/lib/tax/types'

// ชื่อบริษัทที่ AI อ่านมาหน้าตาต่างกันมากสำหรับเจ้าเดียวกัน ("vet agritech co., ltd." กับ
// "บริษัท เวท อะกริเทค จำกัด (vet agritech co., ltd.)") — จัดอันดับชื่อที่มีในระบบตามจำนวนคำเด่นที่ตรงกัน
// แทนการหาข้อความตรงตัว ไม่งั้นชื่อที่ AI เติมมาให้จะไม่ตรงอะไรเลย คำที่ทุกบริษัทมีไม่นับ
const GENERIC_VENDOR_WORDS = new Set([
  'บริษัท', 'จำกัด', 'มหาชน', 'หจก', 'ห้างหุ้นส่วนจำกัด',
  'co', 'ltd', 'company', 'limited', 'inc', 'corp', 'group', 'the',
])

function vendorTokens(name: string) {
  return name
    .toLowerCase()
    .replace(/[()[\],./&'"+-]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !GENERIC_VENDOR_WORDS.has(t))
}

const inputClass = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#C4865A]/40'
const labelClass = 'block text-xs font-medium text-gray-600 mb-1'

export default function TransactionForm({
  mode,
  transaction,
  vendorNames = [],
  receiptUrl = null,
  returnTo = null,
}: {
  mode: 'create' | 'edit' | 'confirm'
  transaction?: TaxTransaction
  vendorNames?: string[]
  /** signed URL จาก server — bucket เป็น private */
  receiptUrl?: string | null
  /** เปิดมาจากหน้ากรอง (เช่นบริษัทเดียว) ให้บันทึกแล้วกลับไปที่นั่น */
  returnTo?: string | null
}) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [type, setType] = useState<TaxTransactionType>(transaction?.type ?? 'expense')
  const [amount, setAmount] = useState(transaction?.amount?.toString() ?? '')
  const [vendor, setVendor] = useState(transaction?.vendor ?? '')
  const [date, setDate] = useState(transaction?.transaction_date ?? new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' }))
  const [category, setCategory] = useState(transaction?.category ?? '')
  const [description, setDescription] = useState(transaction?.description ?? '')
  const [vendorOpen, setVendorOpen] = useState(false)
  const [zoom, setZoom] = useState(false)

  const categories = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES
  const backTo = returnTo ?? '/admin/tax/transactions'
  const dateWarn = suspiciousDate(date)

  // ช่องว่าง = แสดงบริษัทที่ใช้บ่อยก่อน · พิมพ์แล้ว = ชื่อที่ใกล้สุดขึ้นก่อน ที่เหลือยังเลื่อนดูได้
  const query = vendor.trim().toLowerCase()
  const queryTokens = vendorTokens(query)
  const suggestions = !vendorOpen
    ? []
    : vendorNames
        .filter((n) => n.toLowerCase() !== query)
        .map((n) => {
          const lower = n.toLowerCase()
          if (!query) return { name: n, score: 0 }
          if (lower.includes(query)) return { name: n, score: 100 }
          const tokens = vendorTokens(lower)
          return { name: n, score: queryTokens.filter((q) => tokens.some((t) => t === q || t.includes(q) || q.includes(t))).length }
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, 8)
        .map((v) => v.name)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!(Number(amount) > 0)) return toast.error('กรุณากรอกจำนวนเงิน')
    if (dateWarn && mode !== 'create') {
      const ok = await confirmDialog({
        title: 'วันที่ดูผิดปกติ',
        message: `${dateWarn} (${date}) — ถ้าวันที่ผิด รายการนี้จะไม่ถูกนับในปีที่ถูกต้อง\nยืนยันว่าวันที่ถูกแล้ว?`,
        confirmLabel: 'วันที่ถูกแล้ว',
        tone: 'primary',
      })
      if (!ok.confirmed) return
    }
    setLoading(true)
    try {
      const input = { type, amount: Number(amount), vendor, transaction_date: date, category, description }
      let destination = backTo
      if (mode === 'create') {
        await createTransaction(input)
        toast.success('บันทึกรายการแล้ว')
      } else if (mode === 'confirm' && transaction) {
        const { nextPendingId } = await confirmTransaction(transaction.id, input)
        toast.success('ยืนยันรายการแล้ว')
        // ต่อไปใบถัดไปเฉพาะตอนอยู่ในคิวรอตรวจปกติ
        destination = returnTo ?? (nextPendingId ? `/admin/tax/transactions/${nextPendingId}` : '/admin/tax/transactions')
      } else if (transaction) {
        await updateTransaction(transaction.id, input)
        toast.success('แก้ไขรายการแล้ว')
      }
      // ไม่ปลด loading — กันกดซ้ำระหว่างกำลังเปลี่ยนหน้า
      router.push(destination)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'เกิดข้อผิดพลาด')
      setLoading(false)
    }
  }

  async function handleDelete() {
    if (!transaction) return
    const ok = await confirmDialog({ message: 'ลบรายการนี้?', confirmLabel: 'ลบ', tone: 'danger' })
    if (!ok.confirmed) return
    setLoading(true)
    try {
      await deleteTransaction(transaction.id)
      toast.success('ลบรายการแล้ว')
      router.push(backTo)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'เกิดข้อผิดพลาด')
      setLoading(false)
    }
  }

  return (
    <div className="space-y-4">
      {receiptUrl && (
        <>
          <button type="button" onClick={() => setZoom(true)} className="block w-full rounded-xl overflow-hidden border border-gray-100 bg-gray-50">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={receiptUrl} alt="เอกสาร" className="w-full max-h-96 object-contain" />
            <span className="block text-[11px] text-gray-400 py-1">แตะเพื่อขยาย</span>
          </button>
          {zoom && (
            <button type="button" onClick={() => setZoom(false)} className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={receiptUrl} alt="เอกสาร (ขยาย)" className="max-h-[92vh] max-w-[92vw] object-contain rounded-lg" />
            </button>
          )}
        </>
      )}

      {transaction?.status === 'pending' && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          AI อ่านบิลนี้จาก Telegram ให้อัตโนมัติ — ตรวจยอด วันที่ และบริษัทก่อนกดยืนยัน
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 space-y-3">
        <div className="flex rounded-lg overflow-hidden border border-gray-200 text-sm font-semibold">
          <button type="button" onClick={() => setType('expense')} className={`flex-1 py-2 ${type === 'expense' ? 'bg-[#C4865A] text-white' : 'bg-white text-gray-500'}`}>
            รายจ่าย
          </button>
          <button type="button" onClick={() => setType('income')} className={`flex-1 py-2 ${type === 'income' ? 'bg-[#7A4E2D] text-white' : 'bg-white text-gray-500'}`}>
            รายรับ
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>จำนวนเงิน (บาท) *</label>
            <input type="number" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} placeholder="0.00" />
          </div>
          <div>
            <label className={labelClass}>วันที่ในเอกสาร *</label>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${inputClass} ${dateWarn ? 'border-red-300 bg-red-50' : ''}`} />
            {dateWarn && <p className="text-[11px] text-red-600 mt-1">⚠ {dateWarn}</p>}
          </div>
        </div>

        <div className="relative">
          <label className={labelClass}>บริษัท / ร้าน</label>
          <input
            value={vendor}
            onChange={(e) => { setVendor(e.target.value); setVendorOpen(true) }}
            onFocus={() => setVendorOpen(true)}
            onBlur={() => setTimeout(() => setVendorOpen(false), 150)}
            placeholder={vendorNames.length ? 'พิมพ์ หรือแตะเพื่อเลือกชื่อที่มีในระบบ' : ''}
            className={inputClass}
          />
          {suggestions.length > 0 && (
            <ul className="absolute z-20 mt-1 w-full max-h-60 overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg">
              <li className="px-3 py-1 text-[11px] text-gray-400 border-b border-gray-100">บริษัทที่มีในระบบ — แตะเพื่อใช้ชื่อเดียวกัน</li>
              {suggestions.map((n) => (
                <li key={n}>
                  <button
                    type="button"
                    onMouseDown={() => { setVendor(n); setVendorOpen(false) }}
                    className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-[#FDF6EE] break-words"
                  >
                    {n}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <label className={labelClass}>หมวดหมู่</label>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}>
            <option value="">-- เลือกหมวดหมู่ --</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>

        <div>
          <label className={labelClass}>หมายเหตุ</label>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} rows={2} />
        </div>

        <div className="flex gap-2 pt-1">
          <button type="submit" disabled={loading} className="flex-1 rounded-lg bg-[#C4865A] py-2.5 text-sm font-semibold text-white hover:bg-[#b0754c] disabled:opacity-50">
            {loading ? 'กำลังบันทึก...' : mode === 'confirm' ? 'ยืนยันรายการ' : 'บันทึก'}
          </button>
          {transaction && (
            <button type="button" onClick={handleDelete} disabled={loading} className="rounded-lg border border-red-200 px-4 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50">
              ลบ
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
