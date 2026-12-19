// ตัวช่วยของเอกสารพนักงานที่พิมพ์ออกมา (สัญญาจ้าง / ใบลาออก / หนังสือเลิกจ้าง / หนังสือรับรองการทำงาน)

export const BLANK = '…………………………………………'

/** '2026-10-01' → '1 ตุลาคม 2569' */
export function longDate(date: string | null | undefined) {
  if (!date) return BLANK
  return new Date(date + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' })
}

/** 1234567890123 → 1-2345-67890-12-3 */
export function formatNationalId(id: string | null) {
  const d = (id ?? '').replace(/\D/g, '')
  if (d.length !== 13) return id || BLANK
  return `${d[0]}-${d.slice(1, 5)}-${d.slice(5, 10)}-${d.slice(10, 12)}-${d[12]}`
}

/** CSS หน้ากระดาษ A4 ของเอกสารพนักงาน + เส้นประตอนคลิกแก้ข้อความ */
export const HR_PRINT_CSS = `
  @page { size: A4; margin: 18mm 20mm; }
  @media print {
    .no-print { display: none !important; }
    body { background: white !important; }
  }
  .hr-doc [contenteditable]:focus { outline: 2px dashed #C4865A55; outline-offset: 4px; }
`
