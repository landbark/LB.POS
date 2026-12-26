import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { signedUrls } from '@/lib/acu/server'
import { amountDue, baht, fmtDateTime, type AcuCaseStatus } from '@/lib/acu/types'
import SlipUpload, { CopyNumber } from './SlipUpload'

export const dynamic = 'force-dynamic'
// ลิงก์ส่วนตัวของลูกค้า — ห้ามเข้า Google และไม่ส่ง url ต่อไปให้เว็บอื่น
export const metadata: Metadata = { title: 'นัดฝังเข็มตามบ้าน', robots: { index: false, follow: false }, referrer: 'no-referrer' }

const HEAD: Partial<Record<AcuCaseStatus, string>> = {
  accepted: 'รอชำระมัดจำ', confirmed: 'ยืนยันนัดแล้ว', done: 'สรุปการรักษา', cancelled: 'นัดนี้ถูกยกเลิกแล้ว', declined: 'นัดนี้ถูกยกเลิกแล้ว', offered: 'กำลังรอคุณหมอตอบรับ',
}

/** หน้าที่ลูกค้าเปิดจาก LINE — เลือกคอลัมน์ที่โชว์เองทีละตัว ไม่ส่งแถวทั้งก้อนออกไป */
export default async function AcuPublicPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!/^[0-9a-f]{40}$/.test(token)) notFound()
  const admin = createAdminClient()
  const { data: c } = await admin.from('acu_cases')
    .select('vet_id, visit_id, case_number, status, scheduled_at, treatment_fee, travel_fee, total, deposit_amount, deposit_submitted_at, deposit_received_at, deposit_note, final_amount, final_method, done_at, pets(name)')
    .eq('public_token', token).maybeSingle()
  if (!c) notFound()
  const status = c.status as AcuCaseStatus
  const live = status === 'accepted' || status === 'confirmed'

  const [{ data: vet }, { data: visit }] = await Promise.all([
    admin.from('acu_vets').select('display_name, license_no, photo_path, bank_status, bank_name, bank_account_no, bank_account_name').eq('user_id', c.vet_id).maybeSingle(),
    status === 'done' && c.visit_id ? admin.from('visits').select('client_education, follow_up_date').eq('id', c.visit_id).maybeSingle() : { data: null },
  ])
  const photo = vet?.photo_path ? (await signedUrls([vet.photo_path])).get(vet.photo_path) : null
  const bank = live && vet?.bank_status === 'approved' ? vet : null
  const received = !!c.deposit_received_at
  const deposit = Number(c.deposit_amount)
  const pet = (c.pets as unknown as { name: string } | null)?.name
  const card = 'bg-white rounded-2xl p-5 shadow-sm'

  return (
    <main className="min-h-screen px-4 py-6" style={{ background: '#F0E8DC' }}>
      <div className="max-w-md mx-auto space-y-4">
        <header className="text-center" style={{ color: '#4A4338' }}>
          <p className="text-sm">LANDBARK EXPRESS · ฝังเข็มตามบ้าน</p>
          <h1 className="text-2xl font-bold mt-1">{HEAD[status]}</h1>
        </header>

        <section className={card}>
          <div className="flex items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {photo && <img src={photo} alt="" className="w-16 h-16 rounded-full object-cover" />}
            <div><p className="font-semibold text-gray-900">{vet?.display_name}</p>{vet?.license_no && <p className="text-xs text-gray-500">ใบอนุญาตฯ เลขที่ {vet.license_no}</p>}</div>
          </div>
          <p className="mt-4 text-sm text-gray-600">น้อง{pet}</p>
          <p className="text-gray-900 font-medium">{fmtDateTime(c.scheduled_at)}</p>
        </section>

        {(live || status === 'done') && (
          <section className={`${card} text-sm text-gray-600 space-y-1.5`}>
            <Line k="ค่ารักษา" v={baht(c.treatment_fee)} /><Line k="ค่าเดินทาง" v={baht(c.travel_fee)} /><Line k="รวม" v={baht(c.total)} bold />
            {deposit > 0 && <Line k={received ? 'มัดจำ (ชำระแล้ว)' : 'มัดจำ'} v={`${received ? '−' : ''}${baht(deposit)}`} />}
            {status === 'done'
              ? <Line k={`ชำระวันรักษา (${c.final_method === 'cash' ? 'เงินสด' : 'โอน'})`} v={baht(c.final_amount)} bold />
              : <Line k="ชำระวันรักษา" v={baht(amountDue(Number(c.total), deposit, true))} bold />}
          </section>
        )}

        {bank && (
          <section className={`${card} text-center`}>
            <p className="text-sm text-gray-500">{status === 'accepted' ? `โอนมัดจำ ${baht(deposit)} เข้าบัญชีคุณหมอ` : 'บัญชีคุณหมอ สำหรับยอดวันรักษา'}</p>
            <p className="mt-2 text-gray-700">{bank.bank_name}</p>
            <CopyNumber no={bank.bank_account_no!} />
            <p className="text-gray-900 font-medium">{bank.bank_account_name}</p>
          </section>
        )}
        {status === 'accepted' && !bank && <p className={`${card} text-sm text-gray-600`}>กำลังตรวจสอบบัญชีรับเงินของคุณหมอ กรุณายังไม่ต้องโอน แล้วเปิดลิงก์นี้ใหม่อีกครั้ง</p>}
        {status === 'accepted' && bank && <SlipUpload token={token} sent={!!c.deposit_submitted_at} note={c.deposit_note} />}

        {visit?.client_education && <section className={card}><h2 className="font-semibold text-gray-900 mb-1">คำแนะนำจากคุณหมอ</h2><p className="text-sm text-gray-700 whitespace-pre-line">{visit.client_education}</p></section>}
        {visit?.follow_up_date && <section className={`${card} text-sm text-gray-700`}>แนะนำนัดครั้งถัดไป <b>{new Date(`${visit.follow_up_date}T00:00:00+07:00`).toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'long', year: 'numeric' })}</b></section>}
        <p className="text-center text-xs" style={{ color: '#8A7F70' }}>เลขที่งาน {c.case_number}</p>
      </div>
    </main>
  )
}

const Line = ({ k, v, bold }: { k: string; v: string; bold?: boolean }) => <div className={`flex justify-between ${bold ? 'font-semibold text-gray-900' : ''}`}><span>{k}</span><span>{v}</span></div>
