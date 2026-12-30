'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import toast from 'react-hot-toast'
import { ChevronLeft, ChevronRight, Plus, Wallet, Users, HandCoins, CalendarOff, Clock } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { thaiToday } from '@/lib/thaiDate'
import {
  baht, boothPay, defaultItem, monthRange, payout, periodLabel,
  type Employee, type PayrollItem, type PayrollMonth, type SalaryAdvance,
} from '@/lib/payroll'
import MonthCard, { type BoothDay } from './MonthCard'
import EmployeesTab, { type StaffProfile } from './EmployeesTab'
import type { Separation } from '@/lib/separation'
import AdvancesTab from './AdvancesTab'
import LeaveTab from './LeaveTab'
import AttendanceTab from './AttendanceTab'
import { leaveNote, type LeaveRecord, type LeaveRequest, type LeaveType } from '@/lib/leave'

type Item = PayrollItem & { updated_at: string }
type Tab = 'payroll' | 'attendance' | 'leave' | 'advances' | 'employees'

/** เดือนถัดจาก period ('YYYY-MM-01') */
function nextPeriod(period: string) {
  const [y, m] = period.split('-').map(Number)
  const d = new Date(Date.UTC(y, m, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`
}

export default function PayrollClient({
  employees, months, items, advances, leaveReady, leaveTypes, leaveRecords, leaveRequests, boothTrips, initialTab, profiles, separations,
}: {
  employees: Employee[]
  months: PayrollMonth[]
  items: Item[]
  advances: SalaryAdvance[]
  leaveReady: boolean
  leaveTypes: LeaveType[]
  leaveRecords: LeaveRecord[]
  leaveRequests: LeaveRequest[]
  initialTab?: 'leave'
  profiles: StaffProfile[]
  separations: Separation[]
  boothTrips: { name: string | null; location: string | null; trip_date: string }[]
}) {
  const router = useRouter()
  const [tab, setTab] = useState<Tab>(initialTab ?? 'payroll')
  const thisYear = Number(thaiToday().slice(0, 4))
  const [year, setYear] = useState(() => (months[0] ? Number(months[0].period.slice(0, 4)) : thisYear))
  const [creating, setCreating] = useState(false)
  const [openId, setOpenId] = useState<string | null>(() => months[0]?.id ?? null)

  // วันออกบูธของเดือน (period 'YYYY-MM-01') — รวมหลายรอบในวันเดียวกันเป็นวันเดียว
  const boothDaysOf = (period: string): BoothDay[] => {
    const { start, end } = monthRange(period)
    const map = new Map<string, string[]>()
    for (const t of boothTrips) {
      if (t.trip_date < start || t.trip_date >= end) continue
      map.set(t.trip_date, [...(map.get(t.trip_date) ?? []), t.name || t.location || 'บูธ'])
    }
    return [...map.entries()].map(([date, names]) => ({ date, names: [...new Set(names)] }))
  }

  const empById = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees])
  const yearMonths = months.filter((m) => Number(m.period.slice(0, 4)) === year)
  const years = [...new Set([thisYear, ...months.map((m) => Number(m.period.slice(0, 4)))])].sort()

  const itemsByMonth = useMemo(() => {
    const map = new Map<string, Item[]>()
    for (const it of items) {
      const list = map.get(it.month_id) ?? []
      list.push(it)
      map.set(it.month_id, list)
    }
    return map
  }, [items])

  // ยอดทั้งปี
  const yearItems = yearMonths.flatMap((m) => itemsByMonth.get(m.id) ?? [])
  const sum = (k: 'gross' | 'net' | 'social_security' | 'advance' | 'ot_pay' | 'holiday_pay') =>
    yearItems.reduce((s, it) => s + Number(it[k]), 0)
  const yearGross = sum('gross')
  const yearSso = sum('social_security')

  // ทำเงินเดือนเดือนถัดไป: ต่อจากเดือนล่าสุดที่มี ไม่มีเลยก็เดือนนี้
  const latest = months[0]?.period
  const newPeriod = latest ? nextPeriod(latest) : thaiToday().slice(0, 7) + '-01'
  // คนที่ลาออก/เลิกจ้าง ยังทำเงินเดือนให้ถึงเดือนที่มีวันสุดท้าย
  const activeEmployees = employees.filter((e) => e.active || (!!e.end_date && e.end_date >= newPeriod))

  async function createMonth() {
    if (activeEmployees.length === 0) {
      toast.error('ยังไม่มีพนักงาน — เพิ่มที่แท็บ "พนักงาน" ก่อน')
      setTab('employees')
      return
    }
    setCreating(true)
    const supabase = createClient()
    const { data: month, error } = await supabase
      .from('payroll_months')
      .insert({ period: newPeriod })
      .select()
      .single()
    if (error || !month) {
      setCreating(false)
      toast.error(error?.code === '23505' ? 'เดือนนี้มีอยู่แล้ว' : 'สร้างไม่สำเร็จ: ' + error?.message)
      return
    }
    const { start, end } = monthRange(newPeriod)
    const boothDates = boothDaysOf(newPeriod).map((b) => b.date)
    const rows = activeEmployees.map((emp, i) => {
      const adv = advances
        .filter((a) => a.employee_id === emp.id && a.advance_date >= start && a.advance_date < end)
        .reduce((s, a) => s + Number(a.amount), 0)
      const leaves = leaveRecords.filter((r) => r.employee_id === emp.id && r.leave_date >= start && r.leave_date < end)
      const booth = emp.booth_staff ? boothPay(emp, boothDates) : null
      return {
        month_id: month.id,
        employee_id: emp.id,
        sort_order: i,
        ...defaultItem(emp, adv, {
          leave_days: leaves.reduce((s, r) => s + Number(r.days), 0),
          note: leaveNote(leaves, leaveTypes) || null,
          ...(booth ? { booth_days: booth.days, booth_pay: booth.pay, booth_detail: booth.detail } : {}),
        }),
      }
    })
    const { error: itemErr } = await supabase.from('payroll_items').insert(rows)
    setCreating(false)
    if (itemErr) {
      toast.error('สร้างแถวพนักงานไม่สำเร็จ: ' + itemErr.message)
      return
    }
    toast.success(`สร้างเงินเดือน ${periodLabel(newPeriod)} แล้ว — กรอก OT / วันหยุด / วันลา ต่อได้เลย`)
    setYear(Number(newPeriod.slice(0, 4)))
    setOpenId(month.id)
    router.refresh()
  }

  const tabBtn = (t: Tab, label: string, Icon: typeof Wallet, badge = 0) => (
    <button
      onClick={() => setTab(t)}
      className={`flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
        tab === t ? 'bg-[#7A4E2D] text-white' : 'text-gray-600 hover:bg-gray-100'
      }`}
    >
      <Icon size={15} /> {label}
      {badge > 0 && (
        <span className="ml-0.5 min-w-5 h-5 px-1.5 rounded-full bg-red-500 text-white text-[11px] font-bold flex items-center justify-center">{badge}</span>
      )}
    </button>
  )

  return (
    <div>
      <div className="flex flex-wrap gap-1 mb-5 bg-white border border-gray-100 rounded-xl p-1 w-fit shadow-sm">
        {tabBtn('payroll', 'เงินเดือน', Wallet)}
        {tabBtn('attendance', 'เวลาเข้างาน', Clock)}
        {tabBtn('leave', 'วันลา', CalendarOff, leaveRequests.length)}
        {tabBtn('advances', 'เบิกล่วงหน้า', HandCoins)}
        {tabBtn('employees', 'พนักงาน', Users)}
      </div>

      {tab === 'employees' && (
        <EmployeesTab employees={employees} profiles={profiles} separations={separations} leaveTypes={leaveTypes} leaveRecords={leaveRecords} />
      )}

      {tab === 'attendance' && <AttendanceTab employees={employees} leaveRecords={leaveRecords} boothTrips={boothTrips} />}

      {tab === 'leave' && (
        leaveReady ? (
          <LeaveTab employees={employees} types={leaveTypes} records={leaveRecords} requests={leaveRequests} months={months} items={items} />
        ) : (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            ยังไม่ได้รัน <code>supabase-migration-payroll-leave.sql</code> ใน Supabase SQL Editor
          </div>
        )
      )}

      {tab === 'advances' && (
        <AdvancesTab employees={employees} advances={advances} months={months} items={items} />
      )}

      {tab === 'payroll' && (
        <>
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <div className="flex items-center gap-1 bg-white border border-gray-200 rounded-lg">
              <button
                onClick={() => setYear(year - 1)}
                disabled={year <= years[0]}
                className="p-2 text-gray-500 hover:text-gray-900 disabled:opacity-30"
                aria-label="ปีก่อน"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="text-sm font-semibold text-gray-900 px-2">ปี {year + 543}</span>
              <button
                onClick={() => setYear(year + 1)}
                disabled={year >= years[years.length - 1]}
                className="p-2 text-gray-500 hover:text-gray-900 disabled:opacity-30"
                aria-label="ปีถัดไป"
              >
                <ChevronRight size={16} />
              </button>
            </div>
            <button
              onClick={createMonth}
              disabled={creating}
              className="flex items-center gap-1.5 bg-[#C4865A] hover:bg-[#7A4E2D] disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg"
            >
              <Plus size={15} /> {creating ? 'กำลังสร้าง...' : `ทำเงินเดือน ${periodLabel(newPeriod)}`}
            </button>
          </div>

          {yearItems.length > 0 && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
              <Stat label={`รวมเงินเดือนปี ${year + 543}`} value={yearGross} hint={`${yearMonths.length} เดือน`} />
              <Stat label="จ่ายสุทธิ (หลังหักเบิก/ประกันสังคม)" value={yearItems.reduce((s, it) => s + payout(it.net), 0)} />
              <Stat label="OT + ทำวันหยุด" value={sum('ot_pay') + sum('holiday_pay')} />
              <Stat
                label="ต้นทุนค่าแรงรวม"
                value={yearGross + yearSso}
                hint={yearSso > 0 ? `รวมเงินสมทบประกันสังคมฝั่งร้าน ฿${baht(yearSso)}` : undefined}
              />
            </div>
          )}

          <div className="space-y-3">
            {yearMonths.map((m) => {
              const list = itemsByMonth.get(m.id) ?? []
              const stamp = list.map((it) => it.updated_at).sort().pop() ?? ''
              return (
                <MonthCard
                  key={`${m.id}:${m.status}:${stamp}:${list.length}`}
                  month={m}
                  items={list}
                  employees={employees}
                  empById={empById}
                  advances={advances}
                  leaveTypes={leaveTypes}
                  leaveRecords={leaveRecords}
                  boothDays={boothDaysOf(m.period)}
                  open={openId === m.id}
                  onToggle={() => setOpenId(openId === m.id ? null : m.id)}
                />
              )
            })}
            {yearMonths.length === 0 && (
              <div className="bg-white rounded-xl border border-gray-100 px-4 py-10 text-center text-sm text-gray-400">
                ปี {year + 543} ยังไม่มีเงินเดือน
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}

function Stat({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="bg-white rounded-xl border border-gray-100 shadow-sm px-4 py-3">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="text-xl font-bold text-gray-900 mt-0.5">฿{baht(Math.round(value))}</p>
      {hint && <p className="text-[11px] text-gray-400 mt-0.5">{hint}</p>}
    </div>
  )
}
