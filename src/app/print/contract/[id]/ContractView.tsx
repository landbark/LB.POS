'use client'

import PrintToolbar from '@/components/PrintToolbar'
import { bahtText } from '@/lib/bahtText'
import { baht, daysOffLabel, type Employee } from '@/lib/payroll'
import { leaveYear, quotaFor, type LeaveType } from '@/lib/leave'

interface Store {
  name: string
  address: string | null
  phone: string | null
  tax_id: string | null
}

// ขึ้นเงินเดือนเมื่อครบ 1 ปี ตามผลการปฏิบัติงาน
const RAISE_MIN = 0.05
const RAISE_MAX = 0.1

const BLANK = '…………………………………………'

/** '2026-10-01' → '1 ตุลาคม 2569' */
function longDate(date: string | null) {
  if (!date) return BLANK
  return new Date(date + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' })
}

/** 1234567890123 → 1-2345-67890-12-3 */
function formatNationalId(id: string | null) {
  const d = (id ?? '').replace(/\D/g, '')
  if (d.length !== 13) return id || BLANK
  return `${d[0]}-${d.slice(1, 5)}-${d.slice(5, 10)}-${d.slice(10, 12)}-${d[12]}`
}

export default function ContractView({
  employee: e, store, employerName, leaveTypes,
}: {
  employee: Employee
  store: Store | null
  employerName: string
  leaveTypes: LeaveType[]
}) {
  const salary = Number(e.base_salary)
  const diligence = Number(e.diligence_default ?? 0)
  const start = e.start_date
  // ครบ 1 ปี = วันเริ่มรอบวันลาที่ 2 (เริ่มงาน 29 ก.พ. → 28 ก.พ. ปีถัดไป)
  const anniversary = start ? leaveYear(start, start).end : null
  const firstYear = start ? { start } : null
  const shopName = store?.name ?? 'LANDBARK'
  const shopAddress = store?.address?.replace(/\s*\n\s*/g, ' ') ?? BLANK
  const raise = (r: number) => baht(Math.round(salary * (1 + r)))

  // สิทธิ์ลาจากการตั้งค่าในหน้าเงินเดือน — ใบสัญญาจะตรงกับที่ระบบนับให้เสมอ
  const firstYearLeave = leaveTypes.map((t) => ({
    name: t.name,
    days: firstYear ? quotaFor(t, start, firstYear) : t.first_year_days != null ? Number(t.first_year_days) : Number(t.days_per_year),
  }))
  const laterLeave = leaveTypes.map((t) => ({ name: t.name, days: Number(t.days_per_year) }))
  const leaveText = (list: { name: string; days: number }[]) => {
    const have = list.filter((l) => l.days > 0).map((l) => `${l.name}ได้ไม่เกิน ${l.days} วัน`)
    const none = list.filter((l) => l.days <= 0).map((l) => l.name)
    return [have.join(' '), none.length ? `ยังไม่มีสิทธิ์${none.join(' ')}` : ''].filter(Boolean).join(' และ')
  }
  const firstYearDiffers = firstYearLeave.some((l, i) => l.days !== laterLeave[i].days)

  let n = 0
  const clause = (title: string, body: React.ReactNode) => (
    <div className="mb-3">
      <p>
        <b>ข้อ {++n} {title}</b>
      </p>
      <div className="indent-8">{body}</div>
    </div>
  )

  return (
    <div className="min-h-screen bg-gray-100 print:bg-white">
      <style>{`
        @page { size: A4; margin: 18mm 20mm; }
        @media print {
          .no-print { display: none !important; }
          body { background: white !important; }
        }
        .contract [contenteditable]:focus { outline: 2px dashed #C4865A55; outline-offset: 4px; }
      `}</style>

      <PrintToolbar
        fileName={`LB_สัญญาจ้าง_${e.nickname || e.full_name}`}
        backHref="/admin/payroll"
        size="a4"
        onSizeChange={() => {}}
        sizes={[{ value: 'a4', label: 'A4' }]}
        extra={<span className="text-xs text-gray-500">คลิกแก้ข้อความบนใบได้ก่อนพิมพ์ (ไม่บันทึกในระบบ)</span>}
      />

      {!start && (
        <p className="no-print mx-auto mt-4 max-w-[700px] rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          ยังไม่ได้ใส่วันเริ่มงานของ {e.nickname || e.full_name} — ใส่ที่หน้าเงินเดือน แท็บพนักงาน แล้วเปิดใบนี้ใหม่
        </p>
      )}

      <div className="flex justify-center py-6 print:py-0">
        <article
          className="contract bg-white shadow-lg print:shadow-none px-12 py-10 print:p-0 text-gray-900"
          style={{ width: '760px', maxWidth: '100%', fontSize: '14.5px', lineHeight: 1.75 }}
        >
          <div contentEditable suppressContentEditableWarning>
            <h1 className="text-center font-bold mb-1" style={{ fontSize: '1.45em' }}>หนังสือสัญญาจ้างแรงงาน</h1>
            <p className="text-right">ทำที่ {shopName}</p>
            <p className="text-right mb-4">วันที่ {longDate(start)}</p>

            <p className="indent-8 mb-3">
              สัญญาฉบับนี้ทำขึ้นระหว่าง <b>{employerName || BLANK}</b> ผู้ประกอบกิจการ <b>{shopName}</b> ตั้งอยู่เลขที่ {shopAddress}
              {store?.phone ? ` โทร ${store.phone}` : ''} ซึ่งต่อไปในสัญญานี้เรียกว่า <b>&quot;นายจ้าง&quot;</b> ฝ่ายหนึ่ง กับ{' '}
              <b>{e.full_name}</b> เลขประจำตัวประชาชน {formatNationalId(e.national_id)} อยู่บ้านเลขที่ {e.address || BLANK}{' '}
              ซึ่งต่อไปในสัญญานี้เรียกว่า <b>&quot;ลูกจ้าง&quot;</b> อีกฝ่ายหนึ่ง ทั้งสองฝ่ายตกลงทำสัญญากันดังต่อไปนี้
            </p>

            {clause(
              'การจ้างงาน',
              <>
                นายจ้างตกลงจ้างและลูกจ้างตกลงทำงานให้นายจ้างในตำแหน่ง <b>{e.position || 'พนักงานประจำร้าน'}</b> เริ่มงานตั้งแต่วันที่{' '}
                <b>{longDate(start)}</b> เป็นสัญญาจ้างแบบไม่มีกำหนดระยะเวลา ลูกจ้างตกลงปฏิบัติงานตามที่นายจ้างมอบหมาย
                และปฏิบัติตามระเบียบของร้านด้วยความซื่อสัตย์สุจริต
              </>,
            )}

            {clause(
              'ค่าจ้าง',
              <>
                นายจ้างตกลงจ่ายค่าจ้างให้ลูกจ้างเป็นรายเดือน เดือนละ <b>{baht(salary)} บาท</b> ({bahtText(salary)})
                {diligence > 0 && <> และเบี้ยขยันเดือนละ {baht(diligence)} บาท เมื่อลูกจ้างมาทำงานครบตามเงื่อนไขของร้าน</>}{' '}
                โดยจ่ายเดือนละหนึ่งครั้งภายในวันสิ้นเดือนของทุกเดือน นายจ้างมีสิทธิ์หักเงินที่ลูกจ้างเบิกล่วงหน้าในเดือนนั้น
                {e.social_security && <> และเงินสมทบกองทุนประกันสังคมตามอัตราที่กฎหมายกำหนด</>} ออกจากค่าจ้าง
              </>,
            )}

            {clause(
              'เวลาทำงานและวันหยุด',
              <>
                ลูกจ้างทำงานวันละ 8 ชั่วโมง ตามตารางเวรที่นายจ้างกำหนด มีวันหยุดประจำสัปดาห์
                {e.days_off?.length ? <> <b>{daysOffLabel(e.days_off).replace(/^หยุด/, '')}</b></> : <> สัปดาห์ละ 1 วัน</>}{' '}
                และมีวันหยุดตามประเพณีไม่น้อยกว่าปีละ 13 วัน ตามที่นายจ้างประกาศ
              </>,
            )}

            {clause(
              'ค่าล่วงเวลาและการทำงานในวันหยุด',
              <>
                หากนายจ้างให้ลูกจ้างทำงานเกินเวลาทำงานปกติ นายจ้างจ่ายค่าล่วงเวลา 1.5 เท่าของค่าจ้างต่อชั่วโมง
                หากให้ทำงานในวันหยุด จ่ายค่าทำงานในวันหยุดเพิ่มอีก 1 เท่าของค่าจ้างต่อวัน และหากทำงานล่วงเวลาในวันหยุด
                จ่าย 3 เท่าของค่าจ้างต่อชั่วโมง (ค่าจ้างต่อชั่วโมง = ค่าจ้างรายเดือน ÷ 30 ÷ 8)
                {e.booth_staff && <> ทั้งนี้รวมถึงวันที่ร้านออกบูธนอกสถานที่ ซึ่งคิดเป็นการทำงานล่วงเวลา 3 ชั่วโมงตามอัตราข้างต้น</>}
              </>,
            )}

            {clause(
              'วันลา',
              <>
                {firstYearDiffers ? (
                  <>
                    ในปีแรกของการทำงาน ({longDate(start)} ถึงวันก่อนวันที่ {longDate(anniversary)}) ลูกจ้างมีสิทธิ์{leaveText(firstYearLeave)}{' '}
                    เมื่อทำงานครบ 1 ปีแล้ว ลูกจ้างมีสิทธิ์{leaveText(laterLeave)} ต่อปี
                  </>
                ) : (
                  <>ลูกจ้างมีสิทธิ์{leaveText(laterLeave)} ต่อปี</>
                )}{' '}
                โดยนับรอบปีจากวันเริ่มงาน สิทธิ์ที่ไม่ได้ใช้ไม่สะสมไปปีถัดไป การลาต้องแจ้งขอผ่านระบบของร้านล่วงหน้าและได้รับอนุมัติจากนายจ้าง
                ยกเว้นลาป่วยให้แจ้งโดยเร็วที่สุด กรณีลาป่วยตั้งแต่ 3 วันทำงานขึ้นไป นายจ้างอาจขอใบรับรองแพทย์ได้
              </>,
            )}

            {clause(
              'การปรับค่าจ้าง',
              <>
                เมื่อลูกจ้างทำงานครบ 1 ปี ในวันที่ <b>{longDate(anniversary)}</b> นายจ้างจะพิจารณาปรับขึ้นค่าจ้าง
                ร้อยละ 5 ถึง 10 ตามผลการปฏิบัติงานของลูกจ้าง (คิดเป็นค่าจ้างใหม่ประมาณเดือนละ {raise(RAISE_MIN)} – {raise(RAISE_MAX)} บาท)
              </>,
            )}

            {clause(
              'การสิ้นสุดสัญญา',
              <>
                หากฝ่ายใดประสงค์จะเลิกสัญญา ให้บอกกล่าวอีกฝ่ายเป็นหนังสือล่วงหน้าอย่างน้อยหนึ่งงวดการจ่ายค่าจ้าง
                กรณีนายจ้างเลิกจ้างโดยลูกจ้างไม่ได้กระทำความผิด นายจ้างจะจ่ายค่าชดเชยตามพระราชบัญญัติคุ้มครองแรงงาน
              </>,
            )}

            {clause(
              'อื่นๆ',
              <>เรื่องใดที่ไม่ได้ระบุไว้ในสัญญานี้ ให้เป็นไปตามพระราชบัญญัติคุ้มครองแรงงานและกฎหมายที่เกี่ยวข้อง</>,
            )}

            <p className="indent-8 mt-4">
              สัญญานี้ทำขึ้นสองฉบับ มีข้อความถูกต้องตรงกัน คู่สัญญาได้อ่านและเข้าใจข้อความโดยตลอดแล้ว
              จึงลงลายมือชื่อไว้เป็นสำคัญต่อหน้าพยาน และต่างยึดถือไว้ฝ่ายละหนึ่งฉบับ
            </p>
          </div>

          <div className="grid grid-cols-2 gap-x-10 gap-y-10 mt-14 text-center" style={{ breakInside: 'avoid' }}>
            {[
              ['นายจ้าง', employerName],
              ['ลูกจ้าง', e.full_name],
              ['พยาน', ''],
              ['พยาน', ''],
            ].map(([role, name], i) => (
              <div key={i}>
                <p>ลงชื่อ ……………………………………… {role}</p>
                <p contentEditable suppressContentEditableWarning>({name || '………………………………………'})</p>
              </div>
            ))}
          </div>
        </article>
      </div>
    </div>
  )
}
