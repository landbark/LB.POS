import { isAcuVet, isVet } from './roles'

// หน้าแรกหลังเข้าระบบตาม role
// - admin / หมอ (vet, vet_plus): เข้า dashboard (ภาพรวม) เป็นหน้าแรก
// - หมอฝังเข็มตามบ้าน: เข้าหน้าสรุปของตัวเอง
// - แคชเชียร์ (และ role อื่น/ไม่ระบุ): เข้าหน้าขาย (POS)
export function homePath(role?: string | null): string {
  if (isAcuVet(role)) return '/admin/acu'
  return role === 'admin' || isVet(role) ? '/admin/dashboard' : '/pos'
}
