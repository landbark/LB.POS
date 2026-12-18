'use client'

import toast from 'react-hot-toast'
import { createClient } from '@/lib/supabase/client'
import { monthRange, periodLabel, type PayrollItem, type PayrollMonth } from '@/lib/payroll'

/**
 * บันทึกเบิก/ลาที่เพิ่มหรือลบทีหลัง → ถ้าเงินเดือนเดือนนั้นทำไว้แล้วและยังไม่จ่าย อัปเดตช่องนั้นให้ตรง
 * (จ่ายไปแล้วไม่แตะ — ตัวเลขที่จ่ายจริงต้องคงเดิม)
 */
export async function syncDraftItem<T extends { employee_id: string }>(opts: {
  months: PayrollMonth[]
  items: PayrollItem[]
  employeeId: string
  date: string
  records: T[]
  dateOf: (r: T) => string
  valueOf: (r: T) => number
  field: 'advance' | 'leave_days'
  what: string
}) {
  const period = opts.date.slice(0, 7) + '-01'
  const month = opts.months.find((m) => m.period === period)
  if (!month) return
  const item = opts.items.find((it) => it.month_id === month.id && it.employee_id === opts.employeeId)
  if (!item) return
  if (month.status === 'paid') {
    toast(`เงินเดือน ${periodLabel(period)} จ่ายไปแล้ว — ${opts.what}ในเงินเดือนไม่เปลี่ยน`, { icon: 'ℹ️' })
    return
  }
  const { start, end } = monthRange(period)
  const total = opts.records
    .filter((r) => r.employee_id === opts.employeeId && opts.dateOf(r) >= start && opts.dateOf(r) < end)
    .reduce((s, r) => s + opts.valueOf(r), 0)
  await createClient()
    .from('payroll_items')
    .update({ [opts.field]: total, updated_at: new Date().toISOString() })
    .eq('id', item.id)
}
