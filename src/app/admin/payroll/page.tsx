import { createClient } from '@/lib/supabase/server'
import PayrollClient from './PayrollClient'
import type { Employee, PayrollItem, PayrollMonth, SalaryAdvance } from '@/lib/payroll'
import type { LeaveRequest, LeaveType } from '@/lib/leave'
import type { StaffProfile } from './EmployeesTab'
import type { Separation } from '@/lib/separation'

// เจ้าของร้านเท่านั้น — proxy.ts กันหน้า และ RLS ของทั้ง 4 ตารางเป็น is_admin() อีกชั้น
export default async function PayrollPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams
  const supabase = await createClient()

  // ข้อมูลน้อย (ไม่กี่คน × 12 เดือนต่อปี) ดึงมาทั้งหมดแล้วกรองปีฝั่งหน้าจอ
  const [employees, months, items, advances, leaveTypes, leaveRecords, booths, profiles, separations] = await Promise.all([
    supabase.from('employees').select('*').order('active', { ascending: false }).order('sort_order').order('created_at'),
    supabase.from('payroll_months').select('*').order('period', { ascending: false }),
    supabase.from('payroll_items').select('*, updated_at').order('sort_order'),
    supabase.from('salary_advances').select('*').order('advance_date', { ascending: false }).order('created_at', { ascending: false }),
    supabase.from('leave_types').select('*').order('sort_order').order('created_at'),
    supabase.from('leave_records').select('*').order('leave_date', { ascending: false }).order('created_at', { ascending: false }),
    // วันออกบูธ → คิดเงินบูธให้พนักงาน
    supabase.from('booth_trips').select('name, location, trip_date').order('trip_date'),
    // บัญชีล็อกอิน ไว้ผูกกับพนักงาน (หน้า "ของฉัน")
    supabase.from('profiles').select('id, name, email, role, active').order('name'),
    supabase.from('employee_separations').select('*'),
  ])

  const missing = [employees, months, items, advances].find((r) => r.error)?.error

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-1">เงินเดือนพนักงาน</h1>
      <p className="text-sm text-gray-500 mb-6">
        ทำเงินเดือนรายเดือน บันทึกเบิกล่วงหน้า และดูย้อนหลังทั้งปี — เห็นเฉพาะเจ้าของร้าน
      </p>
      {missing ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          ยังไม่ได้รัน <code>supabase-migration-payroll.sql</code> ใน Supabase SQL Editor ({missing.message})
        </div>
      ) : (
        <PayrollClient
          employees={(employees.data ?? []) as Employee[]}
          months={(months.data ?? []) as PayrollMonth[]}
          items={(items.data ?? []) as (PayrollItem & { updated_at: string })[]}
          advances={(advances.data ?? []) as SalaryAdvance[]}
          // วันลาเป็น migration แยก (supabase-migration-payroll-leave.sql) — ยังไม่รันก็ใช้หน้าเงินเดือนได้
          leaveReady={!leaveTypes.error && !leaveRecords.error}
          leaveTypes={(leaveTypes.data ?? []) as LeaveType[]}
          // นับเป็นวันลาเฉพาะที่อนุมัติแล้ว (ก่อนรัน migration คำขอลา ไม่มี status = ของเจ้าของบันทึกเองทั้งหมด)
          leaveRecords={((leaveRecords.data ?? []) as LeaveRequest[]).filter((r) => (r.status ?? 'approved') === 'approved')}
          leaveRequests={((leaveRecords.data ?? []) as LeaveRequest[]).filter((r) => r.status === 'pending')}
          initialTab={tab === 'leave' ? 'leave' : undefined}
          profiles={(profiles.data ?? []) as StaffProfile[]}
          separations={(separations.data ?? []) as Separation[]}
          boothTrips={(booths.data ?? []) as { name: string | null; location: string | null; trip_date: string }[]}
        />
      )}
    </div>
  )
}
