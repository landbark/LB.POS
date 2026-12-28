// สิทธิ์ตาม role — รวมไว้ที่เดียวเพราะมีคนเช็คหลายจุด (proxy, เมนู, หน้าเวชระเบียน)
//
// 'vet'      = สัตวแพทย์ — งานคลินิก + ดูสินค้า/สต็อค/ลูกค้า แต่ไม่ยุ่งกับการขาย/จัดซื้อ/เงิน
// 'vet_plus' = สัตวแพทย์พิเศษ — เหมือน vet แต่ดูรายงาน / เอกสาร / สรุปรายวัน ได้ด้วย
// 'acu_vet'  = หมอฝังเข็มตามบ้าน — คนนอก ไม่นับเป็นพนักงาน เข้าได้เฉพาะเมนู /admin/acu ของตัวเอง
//              (is_active_staff() ใน DB และ getStaff() ตอบว่า "ไม่ใช่" เสมอ)

/** หน้าที่ปลดล็อกให้ "สัตวแพทย์พิเศษ" เพิ่มจากสัตวแพทย์ทั่วไป */
export const VET_PLUS_PATHS = ['/admin/reports', '/admin/documents', '/admin/daily']

/** หมอทุกแบบ — ใช้ตรงที่เงื่อนไขเดิมเขียนว่า role === 'vet' */
export function isVet(role?: string | null): boolean {
  return role === 'vet' || role === 'vet_plus'
}

/** หมอฝังเข็มตามบ้าน — จงใจไม่รวมใน isVet() เพราะไม่มีสิทธิ์แบบหมอของร้าน */
export function isAcuVet(role?: string | null): boolean {
  return role === 'acu_vet'
}

/** ทุกหน้า/ทุก API ที่หมอฝังเข็มเข้าได้ นอกเหนือจากหน้าสาธารณะ — ไม่อยู่ในนี้ = เข้าไม่ได้ */
export function isAcuVetPath(pathname: string): boolean {
  return ['/admin/acu', '/api/acu', '/api/visit-attachment'].some((p) => pathname === p || pathname.startsWith(p + '/'))
}

/** ตรวจรักษา / แก้เวชระเบียน / จัดการชื่อโรคได้ */
export function canExamine(role?: string | null): boolean {
  return role === 'admin' || isVet(role)
}

/** LANDBARK EXPRESS — เจ้าของร้าน หมอของร้าน และหมอฝังเข็ม จัดการกันเอง แคชเชียร์ไม่เกี่ยว */
export function canUseExpress(role?: string | null): boolean {
  return canExamine(role) || isAcuVet(role)
}

/** หน้าที่เปิดให้เฉพาะสัตวแพทย์พิเศษ (นอกเหนือจากสิทธิ์หมอทั่วไป) */
export function isVetPlusPath(pathname: string): boolean {
  return VET_PLUS_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'))
}
