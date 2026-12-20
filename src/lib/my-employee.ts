import { createAdminClient } from '@/lib/supabase/admin'
import { thaiToday } from '@/lib/thaiDate'

type Admin = ReturnType<typeof createAdminClient>

/**
 * พนักงานของบัญชีนี้ — ถ้ายังไม่ผูก แต่เจ้าของใส่อีเมลของบัญชีนี้ไว้ในฟอร์มพนักงาน ผูกให้เลย
 * (พนักงานใหม่: เจ้าของใส่อีเมล → พนักงานสร้างบัญชี/ล็อกอิน Google → เปิดหน้านี้ครั้งแรกก็ผูกเอง)
 */
export async function myEmployee<T = Record<string, unknown>>(
  admin: Admin,
  profileId: string,
  cols: string,
): Promise<{ emp: T | null; error: { message: string } | null }> {
  const { data, error } = await admin
    .from('employees')
    .select(cols)
    .eq('profile_id', profileId)
    // ลาออก/เลิกจ้างแล้วยังเข้าได้จนถึงวันสุดท้ายที่ทำงาน
    .or(`active.eq.true,end_date.gte.${thaiToday()}`)
    .maybeSingle()
  if (error || data) return { emp: (data as T | null) ?? null, error }

  const { data: profile } = await admin.from('profiles').select('email, role').eq('id', profileId).maybeSingle()
  let email = profile?.email as string | null | undefined
  if (!email) email = (await admin.auth.admin.getUserById(profileId)).data.user?.email
  // บัญชีเจ้าของไม่ผูกกับพนักงาน
  if (!email || profile?.role === 'admin') return { emp: null, error: null }

  const { data: linked } = await admin
    .from('employees')
    .update({ profile_id: profileId })
    .eq('login_email', email.trim().toLowerCase())
    .is('profile_id', null)
    .eq('active', true)
    .select(cols)
    .maybeSingle()
  return { emp: (linked as T | null) ?? null, error: null }
}
