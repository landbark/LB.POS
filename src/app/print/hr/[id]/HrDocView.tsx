'use client'

import { useState } from 'react'
import PrintToolbar from '@/components/PrintToolbar'
import { thaiToday } from '@/lib/thaiDate'
import { baht, type Employee } from '@/lib/payroll'
import { serviceLength } from '@/lib/leave'
import { BLANK, formatNationalId, HR_PRINT_CSS, longDate } from '@/lib/hrDoc'
import { payDeadline, type Separation } from '@/lib/separation'

export type HrDoc = 'resign' | 'terminate' | 'certificate'

interface Store {
  name: string
  address: string | null
  phone: string | null
  tax_id: string | null
}

const TITLE: Record<HrDoc, string> = { resign: 'ใบลาออก', terminate: 'หนังสือเลิกจ้าง', certificate: 'หนังสือรับรองการทำงาน' }

/** วันถัดจากวันสุดท้ายที่ทำงาน = วันที่พ้นสภาพ */
function dayAfter(date: string) {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

export default function HrDocView({
  doc, employee: e, separation: sep, store, employerName,
}: {
  doc: HrDoc
  employee: Employee
  separation: Separation | null
  store: Store | null
  employerName: string
}) {
  const [showSalary, setShowSalary] = useState(false)
  const today = thaiToday()
  const shop = store?.name ?? 'LANDBARK'
  const shopAddress = store?.address?.replace(/\s*\n\s*/g, ' ') ?? ''
  const who = e.nickname || e.full_name
  const position = e.position || 'พนักงานประจำร้าน'
  const needsSep = doc !== 'certificate'

  const payRows: [string, number][] = sep
    ? ([
        ['ค่าชดเชยตามอายุงาน', Number(sep.severance)],
        ['ค่าจ้างแทนการบอกกล่าวล่วงหน้า', Number(sep.notice_pay)],
        [`ค่าวันลาพักผ่อนคงเหลือ ${Number(sep.unused_leave_days)} วัน`, Number(sep.leave_pay)],
        ['อื่นๆ' + (sep.note ? ` (${sep.note})` : ''), Number(sep.other_pay)],
      ] as [string, number][]).filter(([, v]) => v > 0)
    : []
  const payTotal = payRows.reduce((s, [, v]) => s + v, 0)

  const sign = (role: string, name: string) => (
    <div className="text-center">
      <p>ลงชื่อ ……………………………………… {role}</p>
      <p contentEditable suppressContentEditableWarning>({name || '………………………………………'})</p>
    </div>
  )

  const payTable = sep && payRows.length > 0 && (
    <div className="my-4" style={{ breakInside: 'avoid' }}>
      <table className="w-full border-collapse" style={{ fontSize: '0.95em' }}>
        <tbody>
          <tr className="border-b border-gray-300">
            <td className="py-1">ค่าจ้างถึงวันสุดท้ายที่ทำงาน</td>
            <td className="py-1 text-right text-gray-600">จ่ายตามรอบเงินเดือน</td>
          </tr>
          {payRows.map(([label, v]) => (
            <tr key={label} className="border-b border-gray-300">
              <td className="py-1">{label}</td>
              <td className="py-1 text-right">{baht(v)} บาท</td>
            </tr>
          ))}
          <tr className="font-bold">
            <td className="py-1">รวมจ่ายเพิ่ม</td>
            <td className="py-1 text-right">{baht(payTotal)} บาท</td>
          </tr>
        </tbody>
      </table>
    </div>
  )

  const receipt = sep && payRows.length > 0 && (
    <div className="mt-10 pt-4 border-t border-dashed border-gray-400" style={{ breakInside: 'avoid' }}>
      <p className="font-bold mb-1">บันทึกการรับเงิน</p>
      <p className="indent-8">
        ข้าพเจ้า {e.full_name} ได้รับเงินตามรายการข้างต้น รวม {baht(payTotal)} บาท และค่าจ้างถึงวันสุดท้ายที่ทำงานครบถ้วนแล้ว
        เมื่อวันที่ ………………………………
      </p>
      <div className="grid grid-cols-2 gap-x-10 mt-8">
        {sign('ผู้รับเงิน', e.full_name)}
        {sign('ผู้จ่ายเงิน', employerName)}
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-gray-100 print:bg-white">
      <style>{HR_PRINT_CSS}</style>

      <PrintToolbar
        fileName={`LB_${TITLE[doc]}_${who}`}
        backHref="/admin/payroll"
        size="a4"
        onSizeChange={() => {}}
        sizes={[{ value: 'a4', label: 'A4' }]}
        extra={
          <>
            {doc === 'certificate' && (
              <label className="flex items-center gap-1.5 text-sm text-gray-700">
                <input type="checkbox" checked={showSalary} onChange={(ev) => setShowSalary(ev.target.checked)} />
                แสดงเงินเดือน
              </label>
            )}
            <span className="text-xs text-gray-500">คลิกแก้ข้อความบนใบได้ก่อนพิมพ์ (ไม่บันทึกในระบบ)</span>
          </>
        }
      />

      {needsSep && !sep && (
        <p className="no-print mx-auto mt-4 max-w-[700px] rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          ยังไม่ได้บันทึกการลาออก/เลิกจ้างของ {who} — กดปุ่ม &quot;ลาออก/เลิกจ้าง&quot; ในแท็บพนักงาน แล้วบันทึกก่อน
        </p>
      )}

      <div className="flex justify-center py-6 print:py-0">
        <article
          className="hr-doc bg-white shadow-lg print:shadow-none px-12 py-10 print:p-0 text-gray-900"
          style={{ width: '760px', maxWidth: '100%', fontSize: '14.5px', lineHeight: 1.75 }}
        >
          {/* ─── ใบลาออก: พนักงานเขียนถึงร้าน ─── */}
          {doc === 'resign' && (
            <>
              <div contentEditable suppressContentEditableWarning>
                <h1 className="text-center font-bold mb-4" style={{ fontSize: '1.45em' }}>ใบลาออก</h1>
                <p className="text-right">เขียนที่ {shop}</p>
                <p className="text-right mb-4">วันที่ {longDate(sep?.notice_date)}</p>
                <p><b>เรื่อง</b> ขอลาออกจากงาน</p>
                <p className="mb-3"><b>เรียน</b> {employerName || BLANK} ({shop})</p>
                <p className="indent-8 mb-3">
                  ข้าพเจ้า <b>{e.full_name}</b> เลขประจำตัวประชาชน {formatNationalId(e.national_id)} ตำแหน่ง {position}{' '}
                  เริ่มทำงานเมื่อวันที่ {longDate(e.start_date)} มีความประสงค์ขอลาออกจากการเป็นพนักงานของ {shop}{' '}
                  โดยจะทำงานเป็นวันสุดท้ายในวันที่ <b>{longDate(sep?.last_day)}</b>
                  {sep?.reason ? <> เนื่องจาก{sep.reason}</> : null}
                </p>
                <p className="indent-8 mb-3">
                  ข้าพเจ้าลาออกด้วยความสมัครใจของข้าพเจ้าเอง ไม่ได้ถูกบังคับหรือกดดันจากผู้ใด
                  และจะส่งมอบงาน เอกสาร และทรัพย์สินของร้านคืนให้ครบถ้วนภายในวันสุดท้ายที่ทำงาน
                </p>
                <p className="indent-8">จึงเรียนมาเพื่อโปรดพิจารณา</p>
              </div>
              {payTable}
              <div className="flex justify-end mt-10">
                <div>
                  <p className="text-center mb-6">ขอแสดงความนับถือ</p>
                  {sign('ผู้ลาออก', e.full_name)}
                </div>
              </div>
              <div className="mt-10 pt-4 border-t border-gray-300" style={{ breakInside: 'avoid' }} contentEditable suppressContentEditableWarning>
                <p className="font-bold mb-1">สำหรับนายจ้าง</p>
                <p>ได้รับใบลาออกเมื่อวันที่ ……………………………… อนุมัติให้ลาออก มีผลตั้งแต่วันที่ {sep ? longDate(dayAfter(sep.last_day)) : BLANK}</p>
              </div>
              <div className="flex justify-end mt-8">{sign('นายจ้าง', employerName)}</div>
              {receipt}
            </>
          )}

          {/* ─── หนังสือเลิกจ้าง: ร้านเขียนถึงพนักงาน ─── */}
          {doc === 'terminate' && (
            <>
              <div contentEditable suppressContentEditableWarning>
                <div className="text-center mb-4">
                  <p className="font-bold" style={{ fontSize: '1.15em' }}>{shop}</p>
                  {shopAddress && <p style={{ fontSize: '0.9em' }}>{shopAddress}{store?.phone ? ` โทร ${store.phone}` : ''}</p>}
                </div>
                <h1 className="text-center font-bold mb-4" style={{ fontSize: '1.45em' }}>หนังสือเลิกจ้าง</h1>
                <p className="text-right mb-4">วันที่ {longDate(sep?.notice_date)}</p>
                <p><b>เรื่อง</b> แจ้งเลิกจ้าง</p>
                <p className="mb-3"><b>เรียน</b> {e.full_name}</p>
                <p className="indent-8 mb-3">
                  ตามที่ท่านเข้าทำงานกับ {shop} ในตำแหน่ง {position} ตั้งแต่วันที่ {longDate(e.start_date)} นั้น
                  ร้านขอแจ้งเลิกจ้างท่าน โดยให้ท่านทำงานเป็นวันสุดท้ายในวันที่ <b>{longDate(sep?.last_day)}</b>
                  {sep?.reason && !sep.serious_fault ? <> เนื่องจาก{sep.reason}</> : null}
                  {e.start_date && sep ? <> รวมอายุงาน {serviceLength(e.start_date, dayAfter(sep.last_day))}</> : null}
                </p>
                {sep?.serious_fault ? (
                  <p className="indent-8 mb-3">
                    การเลิกจ้างครั้งนี้เนื่องจากท่าน<b>{sep.reason || BLANK}</b> ซึ่งเป็นกรณีตามมาตรา 119
                    แห่งพระราชบัญญัติคุ้มครองแรงงาน ร้านจึงไม่จ่ายค่าชดเชย
                    {payRows.length > 0 ? ' โดยร้านจะจ่ายเงินดังต่อไปนี้' : ' และจะจ่ายค่าจ้างถึงวันสุดท้ายที่ทำงาน'}
                    {' '}ภายในวันที่ {sep ? longDate(payDeadline(sep.last_day)) : BLANK}
                  </p>
                ) : (
                  <p className="indent-8 mb-3">
                    ร้านจะจ่ายค่าจ้างและเงินตามสิทธิ์ของท่านตามรายการด้านล่าง ภายในวันที่ {sep ? longDate(payDeadline(sep.last_day)) : BLANK}
                  </p>
                )}
              </div>
              {payTable}
              <p className="indent-8" contentEditable suppressContentEditableWarning>
                ร้านขอขอบคุณที่ท่านได้ร่วมงานกับร้านตลอดระยะเวลาที่ผ่านมา และขอให้ท่านส่งมอบงาน เอกสาร และทรัพย์สินของร้านคืนภายในวันสุดท้ายที่ทำงาน
              </p>
              <div className="flex justify-end mt-10">
                <div>
                  <p className="text-center mb-6">ขอแสดงความนับถือ</p>
                  {sign('นายจ้าง', employerName)}
                </div>
              </div>
              <div className="mt-10 pt-4 border-t border-gray-300" style={{ breakInside: 'avoid' }}>
                <p>ข้าพเจ้าได้รับหนังสือฉบับนี้แล้ว เมื่อวันที่ ………………………………</p>
                <div className="flex justify-end mt-8">{sign('ลูกจ้าง', e.full_name)}</div>
              </div>
              {receipt}
            </>
          )}

          {/* ─── หนังสือรับรองการทำงาน ─── */}
          {doc === 'certificate' && (
            <div contentEditable suppressContentEditableWarning>
              <div className="text-center mb-6">
                <p className="font-bold" style={{ fontSize: '1.15em' }}>{shop}</p>
                {shopAddress && <p style={{ fontSize: '0.9em' }}>{shopAddress}{store?.phone ? ` โทร ${store.phone}` : ''}</p>}
              </div>
              <h1 className="text-center font-bold mb-6" style={{ fontSize: '1.45em' }}>หนังสือรับรองการทำงาน</h1>
              <p className="indent-8 mb-3">
                หนังสือฉบับนี้ให้ไว้เพื่อรับรองว่า <b>{e.full_name}</b> เลขประจำตัวประชาชน {formatNationalId(e.national_id)}{' '}
                {e.end_date && e.end_date < today ? 'ได้ทำงาน' : 'ทำงาน'}กับ {shop} ในตำแหน่ง <b>{position}</b>{' '}
                ตั้งแต่วันที่ {longDate(e.start_date)}{' '}
                {e.end_date ? <>ถึงวันที่ {longDate(e.end_date)}</> : <>จนถึงปัจจุบัน</>}
                {e.start_date && <> รวมระยะเวลา {serviceLength(e.start_date, e.end_date ? dayAfter(e.end_date) : today)}</>}
                {showSalary && (
                  <>
                    {' '}โดย{e.end_date && e.end_date < today ? 'ได้รับเงินเดือนสุดท้าย' : 'ปัจจุบันได้รับเงินเดือน'}เดือนละ{' '}
                    {baht(Number(e.base_salary))} บาท
                  </>
                )}
              </p>
              <p className="indent-8 mb-3">ให้ไว้ ณ วันที่ {longDate(today)}</p>
              <div className="flex justify-end mt-16">{sign('นายจ้าง', employerName)}</div>
            </div>
          )}
        </article>
      </div>
    </div>
  )
}
