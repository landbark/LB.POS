// สั่งลิ้นชักเงินให้เด้ง โดยไม่ต้องพิมพ์ใบเสร็จ
//
// ลิ้นชักเสียบอยู่กับเครื่องพิมพ์ใบเสร็จ แต่ Chrome ส่งได้แค่งานพิมพ์ ส่งคำสั่งเปิดลิ้นชักเดี่ยว ๆ ไม่ได้
// จึงมีโปรแกรมตัวเล็กรันอยู่ที่คอมหน้าร้าน (public/drawer/drawer.txt) รับคำสั่งจากหน้านี้
// ผ่าน localhost แล้วส่งต่อให้เครื่องพิมพ์ — วิธีติดตั้งอยู่ในหน้ากะ (components/CashDrawerCard)

import toast from 'react-hot-toast'

const OPEN_URL = 'http://localhost:17817/open'
const ENABLED_KEY = 'landbark.cashDrawer'

// เปิดใช้เป็นรายเครื่อง ไม่ใช่ทั้งร้าน — POS เปิดจากมือถือหรือคอมเครื่องอื่นด้วย เครื่องพวกนั้นไม่มี
// ลิ้นชัก ถ้ายิง localhost ทุกเครื่องจะขึ้นแจ้งเตือน "ไม่เด้ง" ทุกบิลเงินสด
const listeners = new Set<() => void>()

export function isDrawerEnabled(): boolean {
  try {
    return localStorage.getItem(ENABLED_KEY) === '1'
  } catch {
    return false
  }
}

export function setDrawerEnabled(on: boolean) {
  try {
    if (on) localStorage.setItem(ENABLED_KEY, '1')
    else localStorage.removeItem(ENABLED_KEY)
  } catch {
    // เบราว์เซอร์ปิด localStorage ไว้ — เปิดใช้ไม่ได้ แต่ห้ามทำหน้าอื่นพัง
  }
  listeners.forEach((l) => l())
}

/** ใช้คู่กับ useSyncExternalStore */
export function subscribeDrawer(onChange: () => void) {
  listeners.add(onChange)
  return () => { listeners.delete(onChange) }
}

/** offline = โปรแกรมไม่ตอบ (ไม่ได้รัน หรือ Chrome ไม่ให้ต่อ) · printer = โปรแกรมตอบ แต่ส่งเข้าเครื่องพิมพ์ไม่ได้ */
export type DrawerResult = 'ok' | 'offline' | 'printer'

export async function openDrawer(timeoutMs: number): Promise<DrawerResult> {
  try {
    const res = await fetch(OPEN_URL, { method: 'POST', signal: AbortSignal.timeout(timeoutMs) })
    return res.ok ? 'ok' : 'printer'
  } catch {
    return 'offline'
  }
}

/**
 * เด้งลิ้นชักหลังเงินสดเข้า/ออกเก๊ะ — เรียกแล้วไปต่อได้เลย ไม่ต้องรอ
 * บิลบันทึกไปแล้ว ลิ้นชักไม่เด้งก็ห้ามขวางการขาย แค่บอกให้เปิดเอง
 */
export function kickDrawer() {
  if (!isDrawerEnabled()) return
  void openDrawer(4000).then((result) => {
    if (result === 'ok') return
    toast.error(
      result === 'printer'
        ? 'ลิ้นชักไม่เด้ง — เช็คว่าเครื่องพิมพ์ใบเสร็จเปิดอยู่ (บิลบันทึกแล้ว)'
        : 'ลิ้นชักไม่เด้ง — โปรแกรมลิ้นชักไม่ทำงาน (บิลบันทึกแล้ว)',
      { id: 'cash-drawer', duration: 6000 },
    )
  })
}
