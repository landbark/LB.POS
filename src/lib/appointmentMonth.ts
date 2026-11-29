/**
 * เดือนที่หน้านัดหมายกำลังดู — ใช้ทั้งฝั่ง server (ดึงนัด) และฝั่ง client (ปุ่มเลื่อนเดือน)
 *
 * แยกไฟล์ไว้ไม่ใส่ 'use client' เพราะค่าที่ export จากไฟล์ client ไปถึง server component เป็น proxy
 * ไม่ใช่ค่าจริง (เทียบค่าแล้วพังเงียบ)
 */

/** 'YYYY-MM' ของวันนี้ตามเวลาไทย — server บน Cloudflare เป็น UTC ใช้ new Date() ตรงๆ ไม่ได้ */
export function currentMonthKey(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' }).slice(0, 7)
}

/** รับ ?m= จาก URL — รูปแบบผิดหรือไม่ได้ส่งมาก็ใช้เดือนนี้ */
export function parseMonthKey(raw: string | string[] | undefined): string {
  const v = Array.isArray(raw) ? raw[0] : raw
  return v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : currentMonthKey()
}

export function shiftMonthKey(key: string, delta: number): string {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/**
 * ช่วงเวลาที่ต้องดึงนัดมาให้ปฏิทินเดือนนั้น (เวลาไทย)
 *
 * ตารางปฏิทินมี 42 ช่อง เริ่มวันอาทิตย์ — โผล่วันของเดือนก่อนได้สูงสุด 6 วัน และเดือนถัดไปสูงสุด 13 วัน
 * เผื่อหัวท้ายตามนั้น ช่องสีจางของเดือนข้างเคียงจะได้มีนัดโชว์ครบด้วย
 */
export function monthFetchRange(key: string): { from: string; to: string } {
  const [y, m] = key.split('-').map(Number)
  const iso = (d: Date) => `${d.toISOString().slice(0, 10)}T00:00:00+07:00`
  const from = new Date(Date.UTC(y, m - 1, 1 - 7))
  const to = new Date(Date.UTC(y, m, 1 + 14))
  return { from: iso(from), to: iso(to) }
}
