import { createClient } from '@/lib/supabase/server'
import { notFound } from 'next/navigation'
import { QrCode } from 'lucide-react'
import { getMarketplaceChannels } from '@/lib/marketplace'
import ProductForm from '../ProductForm'
import LotManager from './LotManager'
import UnitManager from './UnitManager'
import StockHistory from './StockHistory'
import ProductMarketplaceLinks from './ProductMarketplaceLinks'

export default async function EditProductPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  const [{ data: product }, { data: categories }, { data: units }, { data: suppliers }, { data: movements }, marketplaceChannels, { data: marketplaceLinks }] = await Promise.all([
    supabase
      .from('products')
      .select('*, product_lots(*), product_units!product_units_product_id_fkey(*)')
      .eq('id', id)
      .single(),
    supabase.from('categories').select('*').order('name'),
    supabase.from('units').select('*').order('name'),
    supabase.from('suppliers').select('*').order('name'),
    supabase
      .from('stock_movements')
      .select('*, profiles(name)')
      .eq('product_id', id)
      .order('created_at', { ascending: false })
      .limit(50),
    getMarketplaceChannels(),
    supabase.from('product_marketplace_links').select('*').eq('product_id', id),
  ])

  if (!product) notFound()

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-900">แก้ไขสินค้า</h1>
        {/* ฉลาก QR จาก SKU — สำหรับของที่ไม่มีบาร์โค้ดโรงงาน */}
        {!product.is_service && (
          <a
            href={`/print/sku-label?ids=${id}`}
            target="_blank"
            className="flex shrink-0 items-center gap-2 whitespace-nowrap bg-white border border-gray-200 hover:border-gray-300 text-gray-700 text-sm font-medium px-4 py-2 rounded-lg transition-colors"
          >
            <QrCode size={16} />
            พิมพ์ฉลาก
          </a>
        )}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ProductForm categories={categories ?? []} units={units ?? []} suppliers={suppliers ?? []} product={product} />
        <LotManager productId={id} lots={product.product_lots ?? []} unit={product.unit} userId={user?.id ?? ''} />
      </div>
      <div className="mt-6">
        <UnitManager
          productId={id}
          baseUnit={product.unit}
          basePrice={product.price}
          baseCost={product.cost}
          units={[...(product.product_units ?? [])].sort((a, b) => a.factor - b.factor)}
        />
      </div>
      <div className="mt-6">
        <StockHistory movements={(movements as never[]) ?? []} unit={product.unit} />
      </div>
      <ProductMarketplaceLinks productId={id} channels={marketplaceChannels} links={marketplaceLinks ?? []} />
    </div>
  )
}
