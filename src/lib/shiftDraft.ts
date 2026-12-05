// ร่างใบนับหน้าปิดกะ — เก็บในเบราว์เซอร์เครื่องนั้น ผูกกับกะที่เปิดอยู่
//
// พนักงานนับเงินค้างไว้ มีลูกค้ามาเลยสลับไปหน้าขาย กลับมาใบนับหายต้องนับใหม่ (25 พ.ย. 69)
// ร่างเป็นของกะเดียว ปิดกะแล้วหรือเป็นกะอื่นถือว่าไม่มีร่าง

const KEY = 'landbark-shift-draft'

export interface ShiftDraft {
  shiftId: string
  savedAt: string
  counts: Record<number, string>
  transfers: Record<string, string>
  keepEdit: string | null
  notes: string
  /** เงินสดที่ควรมีตอนเริ่มนับ — กลับมาแล้วยอดนี้ขยับ = มีเงินเข้าออกหลังนับ */
  baseCash: number | null
  /** ยอดโอน/QR ในระบบตอนเริ่มกรอกยอดบัญชี */
  baseBank: number | null
  /**
   * ยอดนับรอบแรกตอนกด "ยืนยันยอดนับ" — null = ยังไม่ยืนยัน หน้าจอยังซ่อนยอดที่ควรมี/ขาดเกิน
   * ต้องอยู่ในร่างด้วย ไม่งั้นสลับหน้าไปขายแล้วกลับมา จะกลายเป็นยังไม่ยืนยันแล้วกดใหม่ได้เรื่อย ๆ
   */
  firstCount?: FirstCount | null
  /** ใช้สิทธิ์นับซ้ำหลังเห็นส่วนต่างไปแล้ว (ได้ครั้งเดียว) */
  recounting?: boolean
}

export interface FirstCount {
  at: string
  cash: number
  /** ขาด(−)/เกิน(+) ตอนยืนยันรอบแรก */
  cashDiff: number
  /** ยอดเข้าบัญชีที่กรอกตอนยืนยัน · null = ไม่ได้กรอก */
  bank: number | null
}

const filled = (o: Record<string, string>) => Object.values(o).some((v) => v.trim() !== '')

export function loadShiftDraft(shiftId: string): ShiftDraft | null {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null') as ShiftDraft | null
    return d && d.shiftId === shiftId ? d : null
  } catch {
    return null
  }
}

/** บันทึกร่าง · ไม่มีอะไรกรอกไว้เลย = ลบร่างทิ้ง (ปิดกะแล้วหน้าจอล้างช่องเอง ร่างหายตาม) */
export function saveShiftDraft(d: Omit<ShiftDraft, 'savedAt'>) {
  try {
    if (!filled(d.counts) && !filled(d.transfers) && d.keepEdit == null && !d.notes.trim() && !d.firstCount) {
      // ลบเฉพาะร่างของกะตัวเอง — อีกแท็บที่ยังค้างกะเก่าต้องไม่ลบร่างของกะใหม่
      if (loadShiftDraft(d.shiftId)) localStorage.removeItem(KEY)
      return
    }
    // แค่เปิดหน้ากลับมาดู ไม่ใช่การกรอก — เวลาร่างต้องเป็นเวลาที่กรอกจริงครั้งล่าสุด
    const old = loadShiftDraft(d.shiftId)
    if (old && JSON.stringify({ ...old, savedAt: '' }) === JSON.stringify({ ...d, savedAt: '' })) return
    localStorage.setItem(KEY, JSON.stringify({ ...d, savedAt: new Date().toISOString() }))
  } catch {
    // เบราว์เซอร์ปิด storage ไว้ — ไม่มีร่าง แต่ปิดกะได้ตามปกติ
  }
}

// ยอดนับส่งเวรระหว่างวัน (17.00 คนเช้าออก คนบ่ายอยู่ต่อ) — เก็บไว้เทียบตอนปิดกะ
// ว่าส่วนต่างเกิดก่อนหรือหลังส่งเวร · ร้านมีคอมเครื่องเดียว เก็บในเครื่องพอ
// ตัวจริงที่เจ้าของเห็นอยู่ในหมายเหตุของกะ (เขียนลงฐานข้อมูลตอนกดบันทึก)
const HANDOVER_KEY = 'landbark-shift-handover'

export interface ShiftHandover {
  shiftId: string
  at: string
  counted: number
  expected: number
  /** ขาด(−)/เกิน(+) ตอนส่งเวร */
  diff: number
}

export function loadHandover(shiftId: string): ShiftHandover | null {
  try {
    const h = JSON.parse(localStorage.getItem(HANDOVER_KEY) ?? 'null') as ShiftHandover | null
    return h && h.shiftId === shiftId ? h : null
  } catch {
    return null
  }
}

export function saveHandover(h: ShiftHandover) {
  try {
    localStorage.setItem(HANDOVER_KEY, JSON.stringify(h))
  } catch {
    // ไม่มี storage — ยังมีบรรทัดในหมายเหตุของกะอยู่
  }
}
