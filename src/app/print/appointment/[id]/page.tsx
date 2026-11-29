import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import type { Appointment } from '@/lib/types'
import AppointmentLabelView from './AppointmentLabelView'

// id = appointmentId — ใบนัดพิมพ์ลงสติกเกอร์ขนาดเดียวกับฉลากยา (80 × 50 มม.) ให้ลูกค้าเอากลับบ้าน
export default async function AppointmentLabelPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()

  const [{ data: appt }, { data: store }] = await Promise.all([
    supabase
      .from('appointments')
      .select('*, pets(id, name, species, hn), customers(id, name, phone, hn), vet:profiles!appointments_vet_id_fkey(name)')
      .eq('id', id)
      .single(),
    supabase.from('store_settings').select('name, phone').limit(1).single(),
  ])
  if (!appt) notFound()

  return <AppointmentLabelView appt={appt as Appointment} store={store as never} />
}
