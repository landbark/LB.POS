import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { createClient } from '@/lib/supabase/server'
import { getAdmin } from '@/lib/require-staff'
import type { Employee } from '@/lib/payroll'
import type { Separation } from '@/lib/separation'
import HrDocView, { type HrDoc } from './HrDocView'

// ใบลาออก / หนังสือเลิกจ้าง / หนังสือรับรองการทำงาน — เจ้าของเท่านั้น (proxy + RLS)
const DOC_TITLE: Record<HrDoc, string> = { resign: 'ใบลาออก', terminate: 'หนังสือเลิกจ้าง', certificate: 'หนังสือรับรองการทำงาน' }
const asDoc = (v: string | undefined): HrDoc => (v === 'resign' || v === 'terminate' ? v : 'certificate')

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ doc?: string }> }

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ id }, { doc }] = await Promise.all([params, searchParams])
  const supabase = await createClient()
  const { data } = await supabase.from('employees').select('nickname, full_name').eq('id', id).maybeSingle()
  const title = DOC_TITLE[asDoc(doc)]
  return { title: data ? `LB_${title}_${data.nickname || data.full_name}` : title }
}

export default async function HrDocPage({ params, searchParams }: Props) {
  const [{ id }, { doc }] = await Promise.all([params, searchParams])
  const admin = await getAdmin()
  if (!admin) notFound()
  const supabase = await createClient()

  const [{ data: employee }, { data: store }, { data: separation }] = await Promise.all([
    supabase.from('employees').select('*').eq('id', id).maybeSingle(),
    supabase.from('store_settings').select('name, address, phone, tax_id').limit(1).maybeSingle(),
    supabase.from('employee_separations').select('*').eq('employee_id', id).maybeSingle(),
  ])
  if (!employee) notFound()

  return (
    <HrDocView
      doc={asDoc(doc)}
      employee={employee as Employee}
      separation={separation as Separation | null}
      store={store as { name: string; address: string | null; phone: string | null; tax_id: string | null } | null}
      employerName={admin.name ?? ''}
    />
  )
}
