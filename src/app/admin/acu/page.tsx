import { redirect } from 'next/navigation'
import Link from '@/components/ProgressLink'
import { getOwnVet, getTotals, listCases, listPayouts, listVets, requireAcuUser } from '@/lib/acu/server'
import { baht, isReady } from '@/lib/acu/types'
import { thaiMonthLabel, thaiToday } from '@/lib/thaiDate'
import CaseList from './CaseList'
import PayoutPanel, { PayoutReview } from './PayoutPanel'

const card = 'bg-white rounded-xl shadow-sm border border-gray-100 p-4'

function Stat({ label, value, sub, strong }: { label: string; value: string; sub?: string; strong?: boolean }) {
  return (
    <div className={`${card} ${strong ? 'border-orange-200 bg-orange-50' : ''}`}>
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`text-xl font-bold mt-1 ${strong ? 'text-orange-700' : 'text-gray-900'}`}>{value}</p>
      {sub && <p className="text-xs text-gray-400 mt-0.5">{sub}</p>}
    </div>
  )
}

export default async function AcuSummaryPage() {
  const user = await requireAcuUser()
  // ยอดเงินของหมอดูได้เฉพาะเจ้าของร้านกับหมอเจ้าตัว — พนักงานอื่นไปหน้ารายการงานเลย
  if (!user.isVet && !user.isAdmin) redirect('/admin/acu/cases')
  const month = thaiToday().slice(0, 7)

  if (user.isVet) {
    const [vet, totals, open, payouts] = await Promise.all([
      getOwnVet(user), getTotals(user.userId),
      listCases(user, { status: ['offered', 'accepted', 'confirmed'], ascending: true }),
      listPayouts({ vetId: user.userId, limit: 30 }),
    ])
    const b = totals.balance(user.userId)
    const now = totals.months.find((m) => m.month === month)
    const all = totals.months.reduce((s, m) => ({ jobs: s.jobs + m.jobs, money: s.money + m.treatment + m.travel }), { jobs: 0, money: 0 })
    const offers = open.filter((c) => c.status === 'offered')
    return (
      <div className="max-w-4xl space-y-4">
        <h1 className="text-2xl font-bold text-gray-900">สรุปรวม</h1>
        {!isReady(vet) && (
          <Link href="/admin/acu/me" className="block bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-xl px-4 py-3 hover:bg-amber-100">
            ยังไม่เปิดรับงาน — ตั้งราคา ส่งบัญชีรับเงินและใบ certificate ที่หน้า &quot;ราคา / บัญชีรับเงิน&quot;
          </Link>
        )}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Stat label="รายได้เดือนนี้" value={baht((now?.treatment ?? 0) + (now?.travel ?? 0))} sub={`${now?.jobs ?? 0} งาน`} />
          <Stat label="รายได้ทั้งหมด" value={baht(all.money)} sub={`${all.jobs} งาน`} />
          <Stat label="ส่วนแบ่งร้านทั้งหมด" value={baht(b.share)} sub={`โอนแล้ว ${baht(b.confirmed)}`} />
          <Stat label="ค้างโอนเข้าร้าน" value={baht(b.owed)} sub={b.pending > 0 ? `รอร้านยืนยัน ${baht(b.pending)}` : 'สะสมได้ ไม่มีกำหนดโอน'} strong={b.owed > 0} />
        </div>
        {offers.length > 0 && (
          <div className={`${card} border-amber-200`}>
            <h2 className="text-sm font-semibold text-gray-900 mb-1">งานใหม่ รอตอบรับ ({offers.length})</h2>
            <CaseList cases={offers} empty="" />
          </div>
        )}
        <div className={card}>
          <h2 className="text-sm font-semibold text-gray-900 mb-1">งานที่กำลังจะถึง</h2>
          <CaseList cases={open.filter((c) => c.status !== 'offered')} empty="ยังไม่มีงานนัด" />
        </div>
        <PayoutPanel payouts={payouts} left={Math.max(0, Math.round((b.owed - b.pending) * 100) / 100)} />
        <Months rows={totals.months} />
      </div>
    )
  }

  const [vets, totals, pending, recent] = await Promise.all([
    listVets(), getTotals(), listPayouts({ status: 'pending' }), listPayouts({ limit: 30 }),
  ])
  const now = totals.months.filter((m) => m.month === month)
  const names = new Map(vets.map((v) => [v.user_id, v.profile_name]))
  const ids = [...new Set([...vets.map((v) => v.user_id), ...totals.months.map((m) => m.vet_id)])]
  const sum = ids.map((id) => totals.balance(id)).reduce((s, b) => ({ share: s.share + b.share, owed: s.owed + b.owed, confirmed: s.confirmed + b.confirmed }), { share: 0, owed: 0, confirmed: 0 })
  const waitingDocs = vets.filter((v) => v.bank_status === 'pending' || v.cert_status === 'pending').length
  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold text-gray-900 mr-auto">LANDBARK EXPRESS</h1>
        <Link href="/admin/acu/cases" className="border border-gray-300 text-gray-600 text-sm px-3 py-2 rounded-lg hover:bg-gray-50">รายการงาน</Link>
        <Link href="/admin/acu/vets" className="border border-gray-300 text-gray-600 text-sm px-3 py-2 rounded-lg hover:bg-gray-50">
          หมอฝังเข็ม{waitingDocs > 0 && <span className="ml-1.5 bg-red-600 text-white text-xs px-1.5 rounded-full">{waitingDocs}</span>}
        </Link>
        <Link href="/admin/acu/cases/new" className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-lg">+ เปิดงานใหม่</Link>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="ส่วนแบ่งร้านเดือนนี้" value={baht(now.reduce((s, m) => s + m.share, 0))} sub={`${now.reduce((s, m) => s + m.jobs, 0)} งาน`} />
        <Stat label="ยอดที่หมอเก็บเดือนนี้" value={baht(now.reduce((s, m) => s + m.treatment + m.travel, 0))} sub="เงินของหมอ ไม่ใช่ยอดขายร้าน" />
        <Stat label="โอนเข้าร้านแล้วทั้งหมด" value={baht(sum.confirmed)} sub={`จากส่วนแบ่ง ${baht(sum.share)}`} />
        <Stat label="หมอค้างโอน" value={baht(sum.owed)} strong={sum.owed > 0} />
      </div>
      <PayoutReview payouts={pending} names={Object.fromEntries(names)} />
      <div className={`${card} overflow-x-auto`}>
        <h2 className="text-sm font-semibold text-gray-900 mb-2">แยกตามหมอ</h2>
        <table className="w-full text-sm">
          <thead><tr className="text-xs text-gray-500 border-b border-gray-100">
            <th className="text-left font-medium py-2">หมอ</th><th className="text-right font-medium py-2">งาน</th>
            <th className="text-right font-medium py-2">ยอดรวม</th><th className="text-right font-medium py-2">ส่วนแบ่งร้าน</th>
            <th className="text-right font-medium py-2">โอนแล้ว</th><th className="text-right font-medium py-2">ค้างโอน</th>
          </tr></thead>
          <tbody className="divide-y divide-gray-50">
            {ids.map((id) => {
              const b = totals.balance(id)
              const rows = totals.months.filter((m) => m.vet_id === id)
              return (
                <tr key={id}>
                  <td className="py-2 text-gray-900">{names.get(id) ?? 'หมอที่ออกไปแล้ว'}</td>
                  <td className="py-2 text-right">{rows.reduce((s, m) => s + m.jobs, 0)}</td>
                  <td className="py-2 text-right">{baht(rows.reduce((s, m) => s + m.treatment + m.travel, 0))}</td>
                  <td className="py-2 text-right">{baht(b.share)}</td>
                  <td className="py-2 text-right">{baht(b.confirmed)}</td>
                  <td className={`py-2 text-right font-semibold ${b.owed > 0 ? 'text-orange-700' : 'text-gray-900'}`}>{baht(b.owed)}</td>
                </tr>
              )
            })}
            {ids.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-gray-400">ยังไม่มีหมอฝังเข็ม — เพิ่มอีเมลที่ ตั้งค่า &gt; พนักงาน แล้วเลือกสิทธิ์ &quot;หมอฝังเข็มตามบ้าน&quot;</td></tr>}
          </tbody>
        </table>
      </div>
      <PayoutPanel payouts={recent.filter((p) => p.status !== 'pending')} names={Object.fromEntries(names)} />
      <Months rows={totals.months} />
    </div>
  )
}

function Months({ rows }: { rows: { month: string; jobs: number; treatment: number; travel: number; share: number }[] }) {
  const months = [...new Set(rows.map((r) => r.month))].sort().reverse().slice(0, 12)
  if (months.length === 0) return null
  return (
    <div className={`${card} overflow-x-auto`}>
      <h2 className="text-sm font-semibold text-gray-900 mb-2">รายเดือน</h2>
      <table className="w-full text-sm">
        <thead><tr className="text-xs text-gray-500 border-b border-gray-100">
          <th className="text-left font-medium py-2">เดือน</th><th className="text-right font-medium py-2">งาน</th>
          <th className="text-right font-medium py-2">ค่ารักษา</th><th className="text-right font-medium py-2">ค่าเดินทาง</th><th className="text-right font-medium py-2">ส่วนแบ่งร้าน</th>
        </tr></thead>
        <tbody className="divide-y divide-gray-50">
          {months.map((m) => {
            const s = rows.filter((r) => r.month === m).reduce((a, r) => ({ jobs: a.jobs + r.jobs, t: a.t + r.treatment, v: a.v + r.travel, s: a.s + r.share }), { jobs: 0, t: 0, v: 0, s: 0 })
            return <tr key={m}><td className="py-2">{thaiMonthLabel(m)}</td><td className="py-2 text-right">{s.jobs}</td><td className="py-2 text-right">{baht(s.t)}</td><td className="py-2 text-right">{baht(s.v)}</td><td className="py-2 text-right font-medium">{baht(s.s)}</td></tr>
          })}
        </tbody>
      </table>
    </div>
  )
}
