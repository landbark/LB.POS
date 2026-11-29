import { createClient } from '@/lib/supabase/server'
import { monthFetchRange, parseMonthKey } from '@/lib/appointmentMonth'
import AppointmentsClient from './AppointmentsClient'

export default async function AppointmentsPage({ searchParams }: { searchParams: Promise<{ m?: string | string[] }> }) {
  const monthKey = parseMonthKey((await searchParams).m)
  const { from, to } = monthFetchRange(monthKey)
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  const [{ data: appointments }, { data: pets }] = await Promise.all([
    supabase
      .from('appointments')
      .select('*, pets(id, name, species, hn), customers(id, name, phone, hn), vet:profiles!appointments_vet_id_fkey(name)')
      // ดึงเฉพาะเดือนที่ดูอยู่ (เลื่อนเดือน = เปลี่ยน ?m=) — เดิมดึงทั้งตารางเรียงเก่า→ใหม่แล้วตัดที่ 500
      // พอนัดสะสมเกิน 500 นัดที่หายคือนัดในอนาคต ซึ่งเป็นตัวที่ต้องใช้ และไม่มีอะไรเตือน
      .gte('scheduled_at', from)
      .lt('scheduled_at', to)
      .order('scheduled_at'),
    // รายชื่อตั้งต้นของช่องเลือกสัตว์ — พิมพ์ค้นแล้วค่อยยิงไปค้นที่ server
    // (เดิมดึงสัตว์ทั้งตาราง พอเกิน 1000 แถวจะหายจากช่องเลือกโดยไม่มีสัญญาณ)
    supabase.from('pets').select('*, customers(id, name, phone, hn)').eq('active', true)
      .order('created_at', { ascending: false }).limit(12),
  ])

  return <AppointmentsClient monthKey={monthKey} appointments={appointments ?? []} recentPets={pets ?? []} userId={user?.id ?? ''} />
}
