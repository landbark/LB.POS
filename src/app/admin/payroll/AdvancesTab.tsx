'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'
import { Plus, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { confirmDialog } from '@/lib/confirm'
import { thaiToday } from '@/lib/thaiDate'
import { baht, monthRange, periodLabel, type Employee, type PayrollItem, type PayrollMonth, type SalaryAdvance } from '@/lib/payroll'

const inputClass =
  'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#C4865A]/40'

export default function AdvancesTab({
  employees, advances, months, items,
}: {
  employees: Employee[]
  advances: SalaryAdvance[]
  months: PayrollMonth[]
  items: PayrollItem[]
}) {
  const router = useRouter()
  const active = employees.filter((e) => e.active)
  const [empId, setEmpId] = useState(active[0]?.id ?? '')
  const [date, setDate] = useState(thaiToday())
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  const empName = (id: string) => {
    const e = employees.find((x) => x.id === id)
    return e?.nickname || e?.full_name || '—'
  }

  /**
   * เงินเดือนของเดือนนั้นทำไว้แล้วและยังไม่จ่าย → อัปเดตช่อง "เบิกล่วงหน้า" ให้ตรงกับที่บันทึก
   * (จ่ายไปแล้วไม่แตะ — ตัวเลขที่จ่ายจริงต้องคงเดิม)
   */
  async function syncPayroll(employeeId: string, advanceDate: string, list: SalaryAdvance[]) {
    const period = advanceDate.slice(0, 7) + '-01'
    const month = months.find((m) => m.period === period)
    if (!month) return
    const item = items.find((it) => it.month_id === month.id && it.employee_id === employeeId)
    if (!item) return
    if (month.status === 'paid') {
      toast(`เงินเดือน ${periodLabel(period)} จ่ายไปแล้ว — ยอดเบิกในเงินเดือนไม่เปลี่ยน`, { icon: 'ℹ️' })
      return
    }
    const { start, end } = monthRange(period)
    const total = list
      .filter((a) => a.employee_id === employeeId && a.advance_date >= start && a.advance_date < end)
      .reduce((s, a) => s + Number(a.amount), 0)
    await createClient()
      .from('payroll_items')
      .update({ advance: total, updated_at: new Date().toISOString() })
      .eq('id', item.id)
  }

  async function add() {
    const amt = parseFloat(amount)
    if (!empId) { toast.error('เลือกพนักงาน'); return }
    if (!Number.isFinite(amt) || amt <= 0) { toast.error('ใส่จำนวนเงิน'); return }
    setSaving(true)
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    const { data, error } = await supabase
      .from('salary_advances')
      .insert({ employee_id: empId, advance_date: date, amount: amt, note: note.trim() || null, created_by: user?.id ?? null })
      .select()
      .single()
    if (error || !data) {
      setSaving(false)
      toast.error('บันทึกไม่สำเร็จ: ' + error?.message)
      return
    }
    await syncPayroll(empId, date, [data as SalaryAdvance, ...advances])
    setSaving(false)
    toast.success(`บันทึก ${empName(empId)} เบิก ฿${baht(amt)} แล้ว`)
    setAmount('')
    setNote('')
    router.refresh()
  }

  async function remove(a: SalaryAdvance) {
    const { confirmed } = await confirmDialog({
      message: `ลบรายการเบิก ${empName(a.employee_id)} ฿${baht(a.amount)}?`,
      confirmLabel: 'ลบ',
      tone: 'danger',
    })
    if (!confirmed) return
    const { error } = await createClient().from('salary_advances').delete().eq('id', a.id)
    if (error) { toast.error('ลบไม่สำเร็จ: ' + error.message); return }
    await syncPayroll(a.employee_id, a.advance_date, advances.filter((x) => x.id !== a.id))
    router.refresh()
  }

  // จัดกลุ่มตามเดือน
  const groups = new Map<string, SalaryAdvance[]>()
  for (const a of advances) {
    const p = a.advance_date.slice(0, 7) + '-01'
    groups.set(p, [...(groups.get(p) ?? []), a])
  }

  return (
    <div>
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 mb-5">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">พนักงาน</label>
            <select className={inputClass} value={empId} onChange={(e) => setEmpId(e.target.value)}>
              {active.map((e) => <option key={e.id} value={e.id}>{e.nickname || e.full_name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">วันที่</label>
            <input type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">จำนวนเงิน</label>
            <input type="number" inputMode="decimal" className={inputClass} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">หมายเหตุ</label>
            <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น โอน / หยิบจากเก๊ะ" />
          </div>
          <button
            onClick={add}
            disabled={saving}
            className="col-span-2 lg:col-span-1 flex items-center justify-center gap-1.5 bg-[#C4865A] hover:bg-[#7A4E2D] disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg"
          >
            <Plus size={15} /> {saving ? 'บันทึก...' : 'บันทึกเบิก'}
          </button>
        </div>
        <p className="text-[11px] text-gray-400 mt-2">
          ตอนทำเงินเดือน ระบบรวมยอดเบิกของเดือนนั้นใส่ช่อง &quot;เบิกล่วงหน้า&quot; ให้เอง (ถ้าทำเงินเดือนเดือนนั้นไว้แล้วและยังไม่จ่าย จะอัปเดตให้ทันที)
        </p>
      </div>

      <div className="space-y-3">
        {[...groups.entries()].map(([period, list]) => {
          const perEmp = new Map<string, number>()
          for (const a of list) perEmp.set(a.employee_id, (perEmp.get(a.employee_id) ?? 0) + Number(a.amount))
          return (
            <div key={period} className="bg-white rounded-xl border border-gray-100 shadow-sm">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 border-b border-gray-100">
                <span className="font-semibold text-gray-900">{periodLabel(period)}</span>
                <span className="text-xs text-gray-500">
                  {[...perEmp.entries()].map(([id, s]) => `${empName(id)} ฿${baht(s)}`).join(' · ')}
                </span>
              </div>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-gray-50">
                  {list.map((a) => (
                    <tr key={a.id}>
                      <td className="px-4 py-2 text-gray-500 w-28">
                        {new Date(a.advance_date + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })}
                      </td>
                      <td className="px-4 py-2 font-medium text-gray-900">{empName(a.employee_id)}</td>
                      <td className="px-4 py-2 text-gray-500">{a.note}</td>
                      <td className="px-4 py-2 text-right font-medium">฿{baht(a.amount)}</td>
                      <td className="px-2 py-2 w-10">
                        <button onClick={() => remove(a)} className="p-1 text-gray-300 hover:text-red-600" aria-label="ลบ">
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        })}
        {advances.length === 0 && (
          <div className="bg-white rounded-xl border border-gray-100 px-4 py-10 text-center text-sm text-gray-400">
            ยังไม่มีรายการเบิก
          </div>
        )}
      </div>
    </div>
  )
}
