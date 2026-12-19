'use client'

import { useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import toast from 'react-hot-toast'
import { confirmDialog } from '@/lib/confirm'
import { resolveDuplicate } from './actions'
import { DOCUMENT_TYPE_LABEL, formatBaht, type TaxTransaction, displayVendor } from '@/lib/tax/types'

const keepButton = 'w-full rounded-lg border border-gray-200 bg-white py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50'

function DocumentCard({ label, transaction, receiptUrl, accent, action }: {
  label: string
  transaction: TaxTransaction
  receiptUrl: string | null
  accent: string
  action?: ReactNode
}) {
  return (
    <div className={`rounded-xl border ${accent} p-3 space-y-2 flex flex-col`}>
      <div className="text-xs font-semibold text-gray-500">{label}</div>
      {receiptUrl ? (
        <a href={receiptUrl} target="_blank" rel="noreferrer" className="block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={receiptUrl} alt={label} className="w-full max-h-64 object-contain rounded-lg bg-gray-50" />
        </a>
      ) : (
        <div className="h-20 flex items-center justify-center rounded-lg bg-gray-50 text-xs text-gray-400">ไม่มีรูป</div>
      )}
      <div className="text-base font-bold text-gray-900">฿{formatBaht(transaction.amount)}</div>
      <dl className="text-xs text-gray-500 space-y-0.5">
        <div>บริษัท: <span className="text-gray-800">{displayVendor(transaction) || '-'}</span></div>
        <div>วันที่: <span className="text-gray-800">{new Date(transaction.transaction_date).toLocaleDateString('th-TH')}</span></div>
        <div>หมวดหมู่: <span className="text-gray-800">{transaction.category || '-'}</span></div>
        <div>เอกสาร: <span className="text-gray-800">{transaction.document_types.map((t) => DOCUMENT_TYPE_LABEL[t]).join(' / ') || '-'}</span></div>
        {transaction.purchase && <div>ใบนำเข้า: <span className="text-gray-800">{transaction.purchase.purchase_number}</span></div>}
      </dl>
      {action && <div className="mt-auto pt-2">{action}</div>}
    </div>
  )
}

// แสดงแทนฟอร์มแก้ไข ตอนเอกสารอยู่ในกอง "อาจซ้ำ": ยอด+วันที่ตรงกับรายการเดิม อาจเป็นเอกสารของบิลเดียวกัน
// หรือคนละบิลที่ยอดบังเอิญเท่ากัน — ให้คนตัดสินโดยวางสองใบเทียบกัน ยังไม่นับเป็นรายจ่ายจนกว่าจะเลือก
export default function DuplicateReview({ transaction, original, receiptUrl, originalReceiptUrl }: {
  transaction: TaxTransaction
  original: TaxTransaction | null
  receiptUrl: string | null
  originalReceiptUrl: string | null
}) {
  const router = useRouter()
  type Action = 'separate' | 'merge' | 'keep_new' | 'attach'
  const [loading, setLoading] = useState<Action | null>(null)

  async function handle(action: Action) {
    if (action === 'merge') {
      const ok = await confirmDialog({ message: 'ยืนยันว่าเป็นเอกสารชุดเดียวกัน และเก็บใบที่บันทึกไว้แล้ว? ใบที่ส่งเข้ามาใหม่จะถูกลบ', confirmLabel: 'เก็บใบเดิม', tone: 'danger' })
      if (!ok.confirmed) return
    }
    if (action === 'keep_new') {
      const ok = await confirmDialog({ message: 'ยืนยันว่าเป็นเอกสารชุดเดียวกัน และเก็บใบที่ส่งเข้ามาใหม่? รูปของใบใหม่จะแทนที่ใบเดิม (ยอด วันที่ บริษัท หมวดหมู่ คงเดิม)', confirmLabel: 'เก็บใบใหม่', tone: 'primary' })
      if (!ok.confirmed) return
    }
    setLoading(action)
    try {
      await resolveDuplicate(transaction.id, action)
      if (action === 'separate') {
        toast.success('แยกเป็นรายการใหม่แล้ว ตรวจข้อมูลแล้วกดยืนยัน')
        router.refresh()
        setLoading(null)
      } else {
        toast.success(
          action === 'attach' ? 'เก็บเป็นเอกสารประกอบของรายการเดิมแล้ว (ไม่นับยอดซ้ำ)'
            : action === 'keep_new' ? 'เก็บใบใหม่แทนใบเดิมแล้ว' : 'เก็บใบเดิมไว้ ลบใบใหม่แล้ว',
        )
        router.push('/admin/tax/transactions?status=duplicate')
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'เกิดข้อผิดพลาด')
      setLoading(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm text-orange-900">
        ยอดเงินและวันที่ตรงกับรายการที่บันทึกไว้แล้ว เลือกตามที่เป็น:
        <ul className="mt-1 list-disc pl-5 space-y-0.5">
          <li>ใบเดียวกันถ่ายซ้ำ → กด &ldquo;เก็บใบนี้&rdquo; ใต้รูปที่ชัดกว่า</li>
          <li>คนละใบของบิลเดียวกัน (เช่น ใบเสร็จ กับ ใบกำกับภาษี) → ปุ่มสีน้ำตาลเข้ม &ldquo;ชุดเดียวกัน — เก็บไว้ทั้งสองใบ&rdquo;</li>
          <li>คนละรายการ ยอดบังเอิญเท่ากัน → ปุ่ม &ldquo;คนละรายการ&rdquo;</li>
        </ul>
        <div className="mt-1 text-xs text-orange-800/80">ยังไม่ถูกนับเป็นรายจ่ายจนกว่าจะเลือก</div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <DocumentCard
          label="เอกสารที่ส่งเข้ามาใหม่"
          transaction={transaction}
          receiptUrl={receiptUrl}
          accent="border-orange-200 bg-orange-50/40"
          action={original && (
            <button type="button" onClick={() => handle('keep_new')} disabled={loading !== null} className={keepButton}>
              {loading === 'keep_new' ? 'กำลังบันทึก...' : 'ชุดเดียวกัน — เก็บใบนี้'}
            </button>
          )}
        />
        {original ? (
          <DocumentCard
            label="รายการที่บันทึกไว้แล้ว"
            transaction={original}
            receiptUrl={originalReceiptUrl}
            accent="border-gray-100 bg-white"
            action={
              <button type="button" onClick={() => handle('merge')} disabled={loading !== null} className={keepButton}>
                {loading === 'merge' ? 'กำลังลบใบใหม่...' : 'ชุดเดียวกัน — เก็บใบนี้'}
              </button>
            }
          />
        ) : (
          <div className="rounded-xl border border-gray-100 bg-white p-3 text-sm text-gray-500">
            รายการเดิมถูกลบไปแล้ว — เลือก &ldquo;คนละรายการ&rdquo; เพื่อเก็บเอกสารใบนี้ไว้
          </div>
        )}
      </div>

      {original && (
        <button type="button" onClick={() => handle('attach')} disabled={loading !== null} className="w-full rounded-lg bg-[#7A4E2D] py-2.5 text-sm font-semibold text-white hover:bg-[#65401f] disabled:opacity-50">
          {loading === 'attach' ? 'กำลังบันทึก...' : 'ชุดเดียวกัน — เก็บไว้ทั้งสองใบ (เช่น ใบเสร็จที่ตามมา) ไม่นับยอดซ้ำ'}
        </button>
      )}

      <button type="button" onClick={() => handle('separate')} disabled={loading !== null} className="w-full rounded-lg bg-[#C4865A] py-2.5 text-sm font-semibold text-white hover:bg-[#b0754c] disabled:opacity-50">
        {loading === 'separate' ? 'กำลังบันทึก...' : 'คนละรายการ — เก็บทั้งสองใบ (ใบใหม่เป็นรายจ่ายใหม่)'}
      </button>

      {original && (
        <Link href={`/admin/tax/transactions/${original.id}`} className="block text-center text-sm font-semibold text-[#C4865A] hover:underline">
          เปิดรายการที่บันทึกไว้แล้ว →
        </Link>
      )}
    </div>
  )
}
