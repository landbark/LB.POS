import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { createClient } from '@/lib/supabase/server'
import { getAdmin } from '@/lib/require-staff'
import type { Employee } from '@/lib/payroll'
import type { LeaveType } from '@/lib/leave'
import ContractView from './ContractView'

// ใบสัญญาจ้างของพนักงาน — เจ้าของเท่านั้น (มีเงินเดือน + เลขบัตร) proxy กับ RLS employees กันไว้แล้วทั้งคู่
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  const supabase = await createClient()
  const { data } = await supabase.from('employees').select('nickname, full_name').eq('id', id).maybeSingle()
  return { title: data ? `LB_สัญญาจ้าง_${data.nickname || data.full_name}` : 'สัญญาจ้าง' }
}

export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await getAdmin()
  if (!admin) notFound()
  const supabase = await createClient()

  const [{ data: employee }, { data: store }, { data: leaveTypes }] = await Promise.all([
    supabase.from('employees').select('*').eq('id', id).maybeSingle(),
    supabase.from('store_settings').select('name, address, phone, tax_id').limit(1).maybeSingle(),
    supabase.from('leave_types').select('*').eq('active', true).order('sort_order'),
  ])
  if (!employee) notFound()

  return (
    <ContractView
      employee={employee as Employee}
      store={store as { name: string; address: string | null; phone: string | null; tax_id: string | null } | null}
      employerName={admin.name ?? ''}
      leaveTypes={(leaveTypes ?? []) as LeaveType[]}
    />
  )
}
