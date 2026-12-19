import { getSuppliers } from '../../actions'
import TransactionForm from '../../TransactionForm'

export default async function NewTaxTransactionPage() {
  const suppliers = await getSuppliers()
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold text-gray-900">เพิ่มรายการ</h2>
      <TransactionForm mode="create" suppliers={suppliers} />
    </div>
  )
}
