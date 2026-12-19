'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'
import { confirmDialog } from '@/lib/confirm'
import { createTransaction, updateTransaction, confirmTransaction, deleteTransaction } from './actions'
import { DOCUMENT_TYPE_LABEL, EXPENSE_CATEGORIES, INCOME_CATEGORIES, suspiciousDate, type DocumentType, type LinkedPurchase, type SupplierOption, type TaxTransaction, type TaxTransactionType } from '@/lib/tax/types'
import PurchasePicker from './PurchasePicker'

// ช่องที่ติ๊กได้ — ใบเสนอราคา/อื่นๆ ยังเก็บไว้ถ้า AI ใส่มา แต่ไม่ใช้ตัดสินสถานะ
const PICKABLE_TYPES: DocumentType[] = ['delivery_note', 'tax_invoice', 'receipt']
import SupplierPicker from './SupplierPicker'

const inputClass = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#C4865A]/40'
const labelClass = 'block text-xs font-medium text-gray-600 mb-1'

export default function TransactionForm({
  mode,
  transaction,
  suppliers = [],
  receiptUrl = null,
  returnTo = null,
}: {
  mode: 'create' | 'edit' | 'confirm'
  transaction?: TaxTransaction
  suppliers?: SupplierOption[]
  /** signed URL จาก server — bucket เป็น private */
  receiptUrl?: string | null
  /** เปิดมาจากหน้ากรอง (เช่นบริษัทเดียว) ให้บันทึกแล้วกลับไปที่นั่น */
  returnTo?: string | null
}) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [type, setType] = useState<TaxTransactionType>(transaction?.type ?? 'expense')
  const [amount, setAmount] = useState(transaction?.amount?.toString() ?? '')
  const [supplier, setSupplier] = useState<SupplierOption | null>(transaction?.supplier ?? null)
  const [purchase, setPurchase] = useState<LinkedPurchase | null>(transaction?.purchase ?? null)
  const [docTypes, setDocTypes] = useState<DocumentType[]>(transaction?.document_types ?? [])
  const [date, setDate] = useState(transaction?.transaction_date ?? new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' }))
  const [category, setCategory] = useState(transaction?.category ?? '')
  const [description, setDescription] = useState(transaction?.description ?? '')
  const [zoom, setZoom] = useState(false)

  const categories = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES
  const backTo = returnTo ?? '/admin/tax/transactions'
  const dateWarn = suspiciousDate(date)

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
    if (mode === 'confirm' && type === 'expense' && !supplier) {
      const ok = await confirmDialog({
        title: 'ยังไม่ได้เลือกบริษัท',
        message: 'รายจ่ายที่ไม่ผูกซัพพลายเออร์จะไปอยู่กลุ่ม "ยังไม่ผูก" ในหน้าแยกตามบริษัท\nยืนยันต่อโดยไม่เลือกบริษัท?',
        confirmLabel: 'ยืนยันต่อ',
        tone: 'primary',
      })
      if (!ok.confirmed) return
    }
    setLoading(true)
    try {
      const input = { type, amount: Number(amount), supplier_id: supplier?.id ?? null, purchase_id: type === 'expense' ? purchase?.id ?? null : null, document_types: docTypes, transaction_date: date, category, description }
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

        <div>
          <label className={labelClass}>บริษัท (ซัพพลายเออร์)</label>
          <SupplierPicker suppliers={suppliers} value={supplier} onChange={(s) => { setSupplier(s); if (s?.id !== supplier?.id) setPurchase(null) }} />
          {transaction?.vendor && transaction.vendor !== supplier?.name && (
            <p className="text-[11px] text-gray-400 mt-1 break-words">ชื่อในเอกสาร: {transaction.vendor}</p>
          )}
        </div>

        {type === 'expense' && (
          <>
            <div>
              <label className={labelClass}>เอกสารในชุดนี้</label>
              <div className="flex flex-wrap gap-2">
                {PICKABLE_TYPES.map((t) => {
                  const on = docTypes.includes(t)
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setDocTypes((prev) => (on ? prev.filter((x) => x !== t) : [...prev, t]))}
                      className={`px-3 py-1.5 rounded-lg text-sm font-medium border ${on ? 'bg-[#C4865A] border-[#C4865A] text-white' : 'bg-white border-gray-200 text-gray-600'}`}
                    >
                      {on ? '✓ ' : ''}{DOCUMENT_TYPE_LABEL[t]}
                    </button>
                  )
                })}
              </div>
            </div>

            <div>
              <label className={labelClass}>ใบนำเข้า (PO) ใน POS</label>
              <PurchasePicker
                supplierId={supplier?.id ?? null}
                date={date}
                amount={Number(amount) || 0}
                transactionId={transaction?.id}
                value={purchase}
                onChange={setPurchase}
              />
            </div>
          </>
        )}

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
