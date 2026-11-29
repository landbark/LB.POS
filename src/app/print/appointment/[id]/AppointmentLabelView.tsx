'use client'

import { APPOINTMENT_TYPE_LABELS, SPECIES_LABELS, type Appointment } from '@/lib/types'

interface Store {
  name: string
  phone: string | null
}

/** เจ้าของเอาแต่ชื่อ ไม่เอานามสกุล — เหมือนฉลากสัตว์ป่วย */
const firstName = (name: string | null | undefined) => (name ?? '').trim().split(/\s+/)[0] || '—'

// ล็อกเขตเวลาไว้ที่กรุงเทพ — เครื่องที่สั่งพิมพ์ตั้งเขตเวลาผิดก็ยังออกวันเวลานัดถูก
const TZ = 'Asia/Bangkok'
const fmtWeekday = (iso: string) => new Date(iso).toLocaleDateString('th-TH', { timeZone: TZ, weekday: 'long' })
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('th-TH', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' })
const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('th-TH', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false })

export default function AppointmentLabelView({ appt, store }: { appt: Appointment; store: Store | null }) {
  const pet = appt.pets
  const notes = appt.notes?.trim()
  const inactive = appt.status === 'cancelled' || appt.status === 'done' || appt.status === 'missed'

  return (
    <>
      {/* line-height 1.62 / 1.7 (ตัวหนา) มาจากที่วัดไว้ในฉลากสัตว์ป่วย — ต่ำกว่านี้วรรณยุกต์ไทยโดนตัด
          เพราะบรรทัดบนฉลากเป็น nowrap+overflow:hidden ทั้งหมด ดูหมายเหตุใน globals.css */}
      <style>{`
        @page { size: 80mm 50mm; margin: 0; }
        @media print {
          .no-print { display: none !important; }
          body { background: #fff; }
          .label { box-shadow: none !important; border: none !important; }
        }
        .label {
          width: 80mm; height: 50mm;
          padding: 2.5mm 3mm;
          box-sizing: border-box;
          display: flex; flex-direction: column;
          overflow: hidden;
        }
        .row { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .clamp2 { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
      `}</style>

      <div className="no-print sticky top-0 z-10 bg-white border-b border-gray-200 px-4 py-3 flex flex-wrap items-center gap-3">
        <button onClick={() => window.close()} className="text-sm text-gray-500 hover:text-gray-700">
          ✕ ปิดหน้านี้
        </button>
        <span className="text-sm text-gray-400">ใบนัด · ขนาด 80 × 50 มม. — เท่าฉลากยา</span>
        {inactive && (
          <span className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-0.5">
            นัดนี้ไม่ได้อยู่ในสถานะ “นัดแล้ว”
          </span>
        )}
        <button
          onClick={() => window.print()}
          className="ml-auto bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-1.5 rounded-lg"
        >
          พิมพ์
        </button>
      </div>

      <div className="p-4 print:p-0">
        <div className="label bg-white border border-gray-300 shadow-sm print:shadow-none" style={{ fontSize: '8.4pt', lineHeight: 1.62 }}>
          <div className="flex items-baseline justify-between gap-2 border-b border-gray-300 pb-0.5">
            <span className="font-bold truncate" style={{ fontSize: '8pt' }}>
              {store?.name ?? 'LANDBARK'}
            </span>
            <span className="shrink-0 text-gray-600" style={{ fontSize: '7pt' }}>
              {store?.phone ? `โทร ${store.phone}` : ''}
            </span>
          </div>

          <div className="flex items-baseline justify-between gap-2 mt-0.5">
            <span className="font-bold leading-[1.7]" style={{ fontSize: '11pt' }}>
              ใบนัด
            </span>
            <span className="row font-semibold leading-[1.7] text-right" style={{ fontSize: '9pt' }}>
              {APPOINTMENT_TYPE_LABELS[appt.type]}
            </span>
          </div>

          {/* วันเวลานัดคือสิ่งที่ลูกค้าต้องอ่าน — ตัวใหญ่สุดและอยู่กลางใบ */}
          <div className="flex-1 min-h-0 overflow-hidden flex flex-col justify-center border border-gray-400 rounded px-1.5">
            <p className="row font-bold leading-[1.7]" style={{ fontSize: '12.5pt' }}>
              {fmtWeekday(appt.scheduled_at)} {fmtDate(appt.scheduled_at)}
            </p>
            <p className="row font-bold leading-[1.7]" style={{ fontSize: '12.5pt' }}>
              เวลา {fmtTime(appt.scheduled_at)} น.
            </p>
          </div>

          {notes && (
            <p className="clamp2 text-gray-800 mt-0.5" style={{ fontSize: '7.4pt' }}>
              {notes}
            </p>
          )}

          <div className="flex items-baseline justify-between gap-2 border-t border-gray-300 pt-0.5 mt-0.5">
            <span className="row font-bold leading-[1.7]" style={{ fontSize: '10pt' }}>
              {pet?.name ?? '—'}
              {pet && (
                <span className="font-normal text-gray-500" style={{ fontSize: '7.5pt' }}>
                  {' '}
                  {SPECIES_LABELS[pet.species]}
                  {pet.hn && ` · HN ${pet.hn}`}
                </span>
              )}
            </span>
            <span className="shrink-0 font-semibold" style={{ fontSize: '9pt' }}>
              <span className="font-normal text-gray-500" style={{ fontSize: '7.5pt' }}>
                เจ้าของ{' '}
              </span>
              {firstName(appt.customers?.name)}
            </span>
          </div>
        </div>
      </div>
    </>
  )
}
