import DetachButton from '../../DetachButton'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getTransaction, getSuppliers } from '../../actions'
import { getTaxReceiptUrl } from '@/lib/tax/receipts'
import TransactionForm from '../../TransactionForm'
import DuplicateReview from '../../DuplicateReview'
import { displayVendor } from '@/lib/tax/types'

// from ไปจบที่ router.push — รับเฉพาะ path ภายในหน้าภาษี
function safeReturnTo(from?: string) {
  return from && from.startsWith('/admin/tax') ? from : null
}

export default async function TaxTransactionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ from?: string }>
}) {
  const { id } = await params
  const { from } = await searchParams
  const returnTo = safeReturnTo(from)
  const [transaction, suppliers] = await Promise.all([getTransaction(id), getSuppliers()])
  if (!transaction) notFound()

  // อาจซ้ำ: ยังแก้ไม่ได้ ต้องตัดสินก่อนว่าเป็นเอกสารของบิลเดิม หรือเป็นบิลใหม่
  if (transaction.status === 'duplicate') {
    const original = transaction.duplicate_of ? await getTransaction(transaction.duplicate_of) : null
    const [receiptUrl, originalReceiptUrl] = await Promise.all([
      getTaxReceiptUrl(transaction.receipt_image_url),
      getTaxReceiptUrl(original?.receipt_image_url ?? null),
    ])
    return (
      <div className="space-y-4">
        <h2 className="text-lg font-semibold text-gray-900">ตรวจสอบรายการที่อาจซ้ำ</h2>
        <DuplicateReview transaction={transaction} original={original} receiptUrl={receiptUrl} originalReceiptUrl={originalReceiptUrl} />
      </div>
    )
  }

  const receiptUrl = await getTaxReceiptUrl(transaction.receipt_image_url)
  // ยอดเท่ากันแต่วันต่างกันเล็กน้อย: ไม่ได้พักเป็นอาจซ้ำ แค่เตือนก่อนยืนยัน
  const similar = transaction.status === 'pending' && transaction.duplicate_of ? await getTransaction(transaction.duplicate_of) : null
  const mainDoc = transaction.status === 'attached' && transaction.duplicate_of ? await getTransaction(transaction.duplicate_of) : null

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-gray-900">{transaction.status === 'pending' ? 'ตรวจสอบรายการ' : 'แก้ไขรายการ'}</h2>
        <Link href={returnTo ?? '/admin/tax/transactions'} className="text-sm font-medium text-gray-500 hover:text-gray-900">← กลับ</Link>
      </div>
      {transaction.status === 'attached' && (
        <div className="text-sm text-gray-700 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
          เอกสารประกอบ — ไม่นับเป็นรายจ่ายซ้ำ
          {mainDoc && (
            <>
              {' '}ของรายการ{' '}
              <Link href={`/admin/tax/transactions/${mainDoc.id}`} className="font-semibold underline">
                {displayVendor(mainDoc) || '-'} · ฿{mainDoc.amount} · {mainDoc.transaction_date}
              </Link>
            </>
          )}
          <DetachButton id={transaction.id} />
        </div>
      )}
      {similar && (
        <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          มีรายการยอดเท่ากันวันใกล้กัน:{' '}
          <Link href={`/admin/tax/transactions/${similar.id}`} className="font-semibold underline">
            {displayVendor(similar) || '-'} · {similar.transaction_date}
          </Link>{' '}
          — ถ้าเป็นบิลเดียวกัน (เช่น ใบเสนอราคากับใบเสร็จ) ให้ลบใบนี้แทนการยืนยัน
        </p>
      )}
      <TransactionForm
        key={transaction.id}
        mode={transaction.status === 'pending' ? 'confirm' : 'edit'}
        transaction={transaction}
        suppliers={suppliers}
        receiptUrl={receiptUrl}
        returnTo={returnTo}
      />
    </div>
  )
}
