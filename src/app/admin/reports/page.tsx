import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { shiftMonth, thaiDayRange, thaiMonthLabel, thaiToday } from '@/lib/thaiDate'
import MonthPicker from './MonthPicker'
import { sumByMethod, type PaidTransaction } from '@/lib/payments'
import { isOwnMoney, OWN_MONEY_CHANNELS, CHANNEL_GROUP_COLOR, CHANNEL_LABEL, totalsByChannelGroup } from '@/lib/salesChannel'
import { toOne } from '@/lib/supabase/embed'
import type { StockMovementType } from '@/lib/types'
import { IN_TYPES, MOVEMENT_LABEL, OUT_TYPES } from '@/lib/stockMovements'

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>
}) {
  const supabase = await createClient()
  const { startISO: today, endISO: tomorrow } = thaiDayRange()

  // ?month=YYYY-MM ดูย้อนหลังได้ — ไม่ใส่ / ใส่เดือนอนาคต / รูปแบบผิด = เดือนนี้
  const { month: monthParam } = await searchParams
  const currentMonth = thaiToday().slice(0, 7)
  const month = monthParam && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam) && monthParam < currentMonth
    ? monthParam
    : currentMonth
  const isCurrentMonth = month === currentMonth
  const startOfMonth = thaiDayRange(`${month}-01`).startISO
  const endOfMonth = thaiDayRange(`${shiftMonth(month, 1)}-01`).startISO
  const monthName = isCurrentMonth ? 'เดือนนี้' : thaiMonthLabel(month)
  const lastDayOfMonth = `${month}-${String(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()).padStart(2, '0')}`

  // ยอดทั้งเดือนอาจเกิน 1000 แถว — ต้องไล่ดึงทีละหน้า ไม่งั้นตัวเลขจะขาดแบบไม่มี error
  const [todayTx, monthTx, { data: recentTx }, monthItems, { data: store }, monthMoves, { data: todayRefunds }, { data: monthRefunds }, monthReturnedItems] = await Promise.all([
    fetchAll((from, to) =>
      supabase.from('transactions').select('total, sales_channel, payment_method, transaction_payments(method, amount)')
        .neq('status', 'cancelled')
        .gte('created_at', today).lt('created_at', tomorrow).order('id').range(from, to)
    ),
    fetchAll((from, to) =>
      supabase.from('transactions').select('total, sales_channel, payment_method, transaction_payments(method, amount)')
        .neq('status', 'cancelled')
        .gte('created_at', startOfMonth).lt('created_at', endOfMonth).order('id').range(from, to)
    ),
    supabase
      .from('transactions')
      .select('*, profiles!transactions_cashier_id_fkey(name), customers(name)')
      .lt('created_at', endOfMonth)
      .order('created_at', { ascending: false })
      .limit(20),
    // แยกยอด VAT + รายได้บริการคลินิก ต้องดูรายสินค้า ไม่ใช่ระดับบิล — ตัดบิลที่ถูกยกเลิกออก
    fetchAll((from, to) =>
      supabase
        .from('transaction_items')
        .select('subtotal, vat_applicable, products(is_service), transactions!inner(created_at, status, sales_channel)')
        .gte('transactions.created_at', startOfMonth)
        .lt('transactions.created_at', endOfMonth)
        .neq('transactions.status', 'cancelled')
        .in('transactions.sales_channel', OWN_MONEY_CHANNELS)
        .order('id')
        .range(from, to)
    ),
    supabase.from('store_settings').select('vat_registered, vat_rate').limit(1).single(),
    // ความเคลื่อนไหวสต็อคทั้งเดือน — ขายวันละหลายสิบแถว ต้องไล่ดึงทีละหน้าเหมือนยอดขาย
    fetchAll<{ type: StockMovementType; quantity: number }>((from, to) =>
      supabase
        .from('stock_movements')
        .select('type, quantity')
        .gte('created_at', startOfMonth)
        .lt('created_at', endOfMonth)
        .order('id')
        .range(from, to)
    ),
    // เงินที่จ่ายคืนลูกค้าจากใบคืน — ส่วนที่เอาไปหักบิลใหม่ไม่ต้องหักซ้ำ เพราะ total ของบิลใหม่
    // หักให้แล้ว ที่เหลือ (คืนของล้วน / ของใหม่ถูกกว่า) ไม่มีบิลไหนสะท้อนเงินก้อนนี้
    supabase.from('returns').select('refund_amount').gt('refund_amount', 0).gte('created_at', today).lt('created_at', tomorrow),
    supabase.from('returns').select('refund_amount').gt('refund_amount', 0).gte('created_at', startOfMonth).lt('created_at', endOfMonth),
    // ของที่รับคืนเดือนนี้ — หักออกจากฐาน VAT / รายได้บริการ เพราะของกลับมาอยู่ที่ร้านแล้ว
    fetchAll<{
      quantity: number
      transaction_items: { subtotal: number; quantity: number; vat_applicable: boolean } | null
      products: { is_service: boolean } | null
    }>((from, to) =>
      supabase
        .from('return_items')
        .select('quantity, products(is_service), transaction_items(subtotal, quantity, vat_applicable), returns!inner(created_at)')
        .gte('returns.created_at', startOfMonth)
        .lt('returns.created_at', endOfMonth)
        .order('id')
        .range(from, to) as never
    ),
  ])

  // สรุปของเข้า-ออกจากชั้นเดือนนี้ไว้ข้างยอดขาย รายละเอียดอยู่หน้า /admin/reports/stock
  const moveByType = monthMoves.reduce((acc, m) => {
    acc[m.type] = (acc[m.type] ?? 0) + m.quantity
    return acc
  }, {} as Partial<Record<StockMovementType, number>>)
  const moveIn = IN_TYPES.reduce((s, t) => s + (moveByType[t] ?? 0), 0)
  const moveOut = OUT_TYPES.reduce((s, t) => s + (moveByType[t] ?? 0), 0)

  // ของที่รับคืน แปลงกลับเป็น "ราคาในบิลเดิม" ให้เป็นฐานเดียวกับยอดขายที่คิดจาก transaction_items
  const returnedBack = monthReturnedItems
    .map((r) => ({
      amount: r.transaction_items && r.transaction_items.quantity
        ? (r.transaction_items.subtotal / r.transaction_items.quantity) * r.quantity
        : 0,
      vat: r.transaction_items?.vat_applicable ?? false,
      isService: Boolean(r.products?.is_service),
    }))

  const vatBase =
    (monthItems?.reduce((s, i) => s + (i.vat_applicable ? i.subtotal : 0), 0) ?? 0) -
    returnedBack.reduce((s, r) => s + (r.vat ? r.amount : 0), 0)
  const nonVatBase =
    (monthItems?.reduce((s, i) => s + (i.vat_applicable ? 0 : i.subtotal), 0) ?? 0) -
    returnedBack.reduce((s, r) => s + (r.vat ? 0 : r.amount), 0)

  // รายได้ค่าบริการคลินิก (สินค้าที่ตั้งเป็นบริการ เช่น ค่าตรวจ/ค่าหัตถการ/ค่าผ่าตัด) แยกจากยอดขายสินค้า
  const serviceRevenue =
    (monthItems?.reduce((s, i) => s + ((i.products as { is_service?: boolean } | null)?.is_service ? i.subtotal : 0), 0) ?? 0) -
    returnedBack.reduce((s, r) => s + (r.isService ? r.amount : 0), 0)
  const productRevenue =
    (monthItems?.reduce((s, i) => s + ((i.products as { is_service?: boolean } | null)?.is_service ? 0 : i.subtotal), 0) ?? 0) -
    returnedBack.reduce((s, r) => s + (r.isService ? 0 : r.amount), 0)
  const vatRate = store?.vat_rate ?? 7
  const vatAmount = vatBase * (vatRate / 100)

  // ขายผ่านแพลตฟอร์มเงินเข้าทางแพลตฟอร์ม ไม่ใช่เงินที่ร้านรับเอง — ไม่นับทั้งยอดและวิธีชำระ
  const ownTodayTx = (todayTx ?? []).filter((t) => isOwnMoney(t.sales_channel))
  // ดูเดือนเก่า "วันนี้" ไม่มีความหมาย — การ์ดวิธีชำระเลยสลับเป็นของทั้งเดือนที่เลือก
  const paymentBreakdown = sumByMethod(
    (isCurrentMonth ? ownTodayTx : (monthTx ?? []).filter((t) => isOwnMoney(t.sales_channel))) as PaidTransaction[]
  )

  const todayRefundTotal = (todayRefunds ?? []).reduce((s, r) => s + Number(r.refund_amount), 0)
  const monthRefundTotal = (monthRefunds ?? []).reduce((s, r) => s + Number(r.refund_amount), 0)

  const todayTotal = ownTodayTx.reduce((s, t) => s + t.total, 0) - todayRefundTotal

  // แยกยอด หน้าร้าน / ออกบูธ / ออนไลน์ ทั้งของวันนี้และของเดือนนี้ ไว้เทียบกันในตารางเดียว
  const todayGroups = totalsByChannelGroup(todayTx ?? [])
  const monthGroups = totalsByChannelGroup(monthTx ?? [])
  const monthTotal = monthGroups.reduce((s, g) => s + g.ownAmount, 0) - monthRefundTotal
  const monthOwnCount = monthGroups.reduce((s, g) => s + g.ownCount, 0)

  const PAYMENT_TH: Record<string, string> = {
    cash: 'เงินสด',
    transfer: 'โอน',
    card: 'บัตร',
    qr: 'QR',
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-3 flex-wrap mb-6">
        <h1 className="text-2xl font-bold text-gray-900">รายงาน</h1>
        <MonthPicker month={month} currentMonth={currentMonth} />
      </div>

      <div className={`grid grid-cols-1 gap-4 mb-6 ${isCurrentMonth ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        {isCurrentMonth && (
        <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100">
          <p className="text-sm text-gray-500">ยอดขายวันนี้ <span className="text-xs text-gray-400">· ไม่รวมแพลตฟอร์ม</span></p>
          <p className="text-2xl font-bold text-gray-900 mt-1">
            ฿{todayTotal.toLocaleString('th-TH', { minimumFractionDigits: 2 })}
          </p>
          <p className="text-xs text-gray-400 mt-0.5">
            {ownTodayTx.length} รายการ
            {todayRefundTotal > 0 && (
              <span className="text-teal-700"> · หักคืนของ ฿{todayRefundTotal.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</span>
            )}
          </p>
        </div>
        )}
        <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100">
          <p className="text-sm text-gray-500">ยอดขาย{monthName} <span className="text-xs text-gray-400">· ไม่รวมแพลตฟอร์ม</span></p>
          <p className="text-2xl font-bold text-gray-900 mt-1">
            ฿{monthTotal.toLocaleString('th-TH', { minimumFractionDigits: 2 })}
          </p>
          <p className="text-xs text-gray-400 mt-0.5">
            {monthOwnCount} รายการ
            {monthRefundTotal > 0 && (
              <span className="text-teal-700"> · หักคืนของ ฿{monthRefundTotal.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</span>
            )}
          </p>
        </div>
        <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100">
          <p className="text-sm text-gray-500 mb-2">
            วิธีชำระ{isCurrentMonth ? 'วันนี้' : monthName} <span className="text-xs text-gray-400">· ไม่รวมแพลตฟอร์ม</span>
          </p>
          <div className="space-y-1">
            {Object.entries(paymentBreakdown).map(([method, amount]) => (
              <div key={method} className="flex justify-between text-sm">
                <span className="text-gray-600">{PAYMENT_TH[method] ?? method}</span>
                <span className="font-medium text-gray-900">฿{amount.toFixed(2)}</span>
              </div>
            ))}
            {Object.keys(paymentBreakdown).length === 0 && (
              <p className="text-sm text-gray-400">ยังไม่มีรายการ</p>
            )}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5 mb-6">
        <h2 className="font-semibold text-gray-900 mb-3">ยอดขายแยกช่องทาง</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-gray-500 border-b border-gray-100">
                <th className="text-left font-medium pb-2">ช่องทาง</th>
                {isCurrentMonth && <th className="text-right font-medium pb-2">วันนี้</th>}
                <th className="text-right font-medium pb-2">{monthName}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {monthGroups.map((g, i) => {
                const todayGroup = todayGroups[i]
                return (
                  <tr key={g.group}>
                    <td className="py-2">
                      <span className={`inline-flex text-xs px-2 py-0.5 rounded-full font-medium ${CHANNEL_GROUP_COLOR[g.group].bg}`}>
                        {g.label}
                      </span>
                      {/* กลุ่มออนไลน์มีหลายช่องทาง กางชื่อไว้ข้างๆ ให้รู้ว่าเดือนนี้ขายทางไหนบ้าง */}
                      {g.byChannel.length > 1 && (
                        <span className="text-xs text-gray-400 ml-2">
                          {g.byChannel.map((c) => CHANNEL_LABEL[c.channel]).join(' · ')}
                        </span>
                      )}
                    </td>
                    {isCurrentMonth && (
                    <td className="py-2 text-right tabular-nums text-gray-700">
                      ฿{todayGroup.amount.toLocaleString('th-TH', { minimumFractionDigits: 2 })}
                      <span className="text-xs text-gray-400"> · {todayGroup.count} บิล</span>
                    </td>
                    )}
                    <td className="py-2 text-right tabular-nums font-semibold text-gray-900">
                      ฿{g.amount.toLocaleString('th-TH', { minimumFractionDigits: 2 })}
                      <span className="text-xs text-gray-400 font-normal"> · {g.count} บิล</span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-gray-400 mt-3">
          ยอดตามราคาที่ลงบิล รวมทุกช่องทาง · ตัดบิลที่ยกเลิกออก · ยอดขายผ่าน Shopee/TikTok/Lazada
          ไม่ถูกนับในการ์ดยอดขายข้างบน เพราะเงินเข้าผ่านแพลตฟอร์ม
        </p>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5 mb-6">
        <h2 className="font-semibold text-gray-900 mb-3">รายได้{monthName} แยกสินค้า / บริการคลินิก</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <p className="text-sm text-gray-500">ขายสินค้า</p>
            <p className="text-xl font-bold text-gray-900 mt-0.5">฿{productRevenue.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</p>
          </div>
          <div>
            <p className="text-sm text-gray-500">ค่าบริการคลินิก (ค่าตรวจ/หัตถการ/ผ่าตัด)</p>
            <p className="text-xl font-bold text-teal-600 mt-0.5">฿{serviceRevenue.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</p>
          </div>
        </div>
        <p className="text-xs text-gray-400 mt-3">แยกตามสินค้าที่ตั้งค่า &quot;เป็นค่าบริการ&quot; · ยอดตามราคาก่อนหักส่วนลดท้ายบิล · ไม่รวมขายผ่านแพลตฟอร์ม</p>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5 mb-6">
        <div className="flex items-baseline justify-between mb-3 gap-3 flex-wrap">
          <h2 className="font-semibold text-gray-900">ยอดขาย{monthName} แยกตาม VAT</h2>
          <Link href={`/admin/reports/vat?year=${month.slice(0, 4)}`} className="text-sm text-blue-600 hover:text-blue-700 font-medium">
            ดูรายปีเทียบเกณฑ์ 1.8 ล้าน →
          </Link>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <p className="text-sm text-gray-500">กลุ่มมี VAT</p>
            <p className="text-xl font-bold text-gray-900 mt-0.5">฿{vatBase.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</p>
          </div>
          <div>
            <p className="text-sm text-gray-500">กลุ่มไม่มี VAT</p>
            <p className="text-xl font-bold text-gray-900 mt-0.5">฿{nonVatBase.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</p>
          </div>
          <div>
            <p className="text-sm text-gray-500">VAT {vatRate}% ของกลุ่มมี VAT</p>
            <p className="text-xl font-bold text-gray-900 mt-0.5">฿{vatAmount.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</p>
          </div>
        </div>
        <p className="text-xs text-gray-400 mt-3">ยอดตามราคาสินค้า ก่อนหักส่วนลดท้ายบิล · ไม่รวมขายผ่านแพลตฟอร์ม (Shopee/TikTok/Lazada) ที่มีสรุปการเงินของตัวเอง</p>
        {!store?.vat_registered && (
          <p className="text-xs text-amber-600 mt-1">
            ร้านยังไม่ได้จดทะเบียน VAT — ตัวเลขนี้เป็นการประมาณไว้ดูเฉยๆ ยังไม่ได้เก็บเงินลูกค้าจริง
          </p>
        )}
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5 mb-6">
        <div className="flex items-baseline justify-between mb-3 gap-3 flex-wrap">
          <h2 className="font-semibold text-gray-900">ความเคลื่อนไหวสต็อค{monthName}</h2>
          <Link href={isCurrentMonth ? '/admin/reports/stock' : `/admin/reports/stock?from=${month}-01&to=${lastDayOfMonth}`} className="text-sm text-blue-600 hover:text-blue-700 font-medium">
            ดูแยกตามสินค้า / เลือกช่วงวัน →
          </Link>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div>
            <p className="text-sm text-gray-500">ของเข้า</p>
            <p className="text-xl font-bold text-green-600 mt-0.5">+{moveIn.toLocaleString('th-TH')}</p>
          </div>
          <div>
            <p className="text-sm text-gray-500">ของออก</p>
            <p className="text-xl font-bold text-red-500 mt-0.5">-{moveOut.toLocaleString('th-TH')}</p>
          </div>
          <div>
            <p className="text-sm text-gray-500">{MOVEMENT_LABEL.sale.text} (ตัดจากบิล)</p>
            <p className="text-xl font-bold text-gray-900 mt-0.5">-{(moveByType.sale ?? 0).toLocaleString('th-TH')}</p>
          </div>
          <div>
            <p className="text-sm text-gray-500">{MOVEMENT_LABEL.adjust_out.text} / ตัดออก</p>
            <p className="text-xl font-bold text-orange-600 mt-0.5">-{(moveByType.adjust_out ?? 0).toLocaleString('th-TH')}</p>
          </div>
        </div>
        <p className="text-xs text-gray-400 mt-3">
          นับเป็นหน่วยฐานของสินค้า · ของเข้า = รับเข้า + ปรับเพิ่ม + คืนจากบิลที่ยกเลิก · ของออก = ขาย + ปรับลด/ตัดออก
        </p>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-x-auto">
        <div className="px-4 py-3 border-b border-gray-100">
          <h2 className="font-semibold text-gray-900">รายการขายล่าสุด{isCurrentMonth ? '' : ` · ${monthName}`}</h2>
        </div>
        <table className="w-full">
          <thead className="bg-gray-50 border-b border-gray-100">
            <tr>
              <th className="text-left text-xs font-medium text-gray-500 uppercase px-4 py-3">เลขที่</th>
              <th className="text-left text-xs font-medium text-gray-500 uppercase px-4 py-3">เวลา</th>
              <th className="text-left text-xs font-medium text-gray-500 uppercase px-4 py-3">แคชเชียร์</th>
              <th className="text-left text-xs font-medium text-gray-500 uppercase px-4 py-3">ลูกค้า</th>
              <th className="text-left text-xs font-medium text-gray-500 uppercase px-4 py-3">วิธีชำระ</th>
              <th className="text-right text-xs font-medium text-gray-500 uppercase px-4 py-3">ยอด</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {recentTx?.map((tx) => (
              <tr key={tx.id} className="hover:bg-gray-50">
                <td className="px-4 py-3 text-sm font-mono text-gray-600">{tx.transaction_number}</td>
                <td className="px-4 py-3 text-sm text-gray-600">
                  {isCurrentMonth
                    ? new Date(tx.created_at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' })
                    : new Date(tx.created_at).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' })}
                </td>
                <td className="px-4 py-3 text-sm text-gray-700">{toOne<{ name: string }>(tx.profiles)?.name ?? '—'}</td>
                <td className="px-4 py-3 text-sm text-gray-700">{toOne<{ name: string }>(tx.customers)?.name ?? '—'}</td>
                <td className="px-4 py-3 text-sm text-gray-600">{PAYMENT_TH[tx.payment_method] ?? tx.payment_method}</td>
                <td className="px-4 py-3 text-sm font-semibold text-gray-900 text-right">
                  ฿{tx.total.toFixed(2)}
                </td>
              </tr>
            ))}
            {(!recentTx || recentTx.length === 0) && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-sm text-gray-400">
                  ยังไม่มีรายการขาย
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
