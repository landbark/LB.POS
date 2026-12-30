'use client'

import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { LogIn, LogOut, MapPin } from 'lucide-react'
import { LATE_GRACE_MIN, SHIFTS, bkkTime, lateMinutes, type AttendanceRecord, type DayRow, type Shift } from '@/lib/attendance'
import { shortDate } from '@/lib/leave'

type Data =
  | { tracked: false }
  | {
      tracked: true
      name: string
      today: string
      record: AttendanceRecord | null
      closedToday: { reason: string | null; end_date: string } | null
      suggestedShift: Shift
      boothToday: boolean
      shopReady: boolean
      radius: number
      month: { lateDays: number; lateTotal: number; workedDays: number; days: DayRow[] } | null
    }

/** ขอพิกัดจากมือถือ — เปิด GPS ความแม่นสูง รอได้ถึง 20 วิ (ในอาคารจับดาวเทียมช้า) */
function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('เบราว์เซอร์นี้ใช้ตำแหน่งไม่ได้'))
      return
    }
    navigator.geolocation.getCurrentPosition(resolve, (err) => {
      reject(new Error(
        err.code === err.PERMISSION_DENIED
          ? 'ยังไม่ได้อนุญาตให้ใช้ตำแหน่ง — เปิดสิทธิ์ตำแหน่งให้เว็บนี้ในตั้งค่าเบราว์เซอร์ แล้วกดใหม่'
          : err.code === err.TIMEOUT
            ? 'หาตำแหน่งไม่ทัน ลองใหม่อีกครั้ง (เปิด GPS ไว้หรือยัง)'
            : 'หาตำแหน่งไม่ได้ — เปิด GPS แล้วลองใหม่',
      ))
    }, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 })
  })
}

const SHOP_SHIFTS: Shift[] = ['morning', 'afternoon', 'full']
/** วันออกบูธ: คนนึงไปบูธ อีกคนเฝ้าร้านทั้งวัน */
const BOOTH_DAY_SHIFTS: Shift[] = ['booth', 'full']

export default function AttendanceCard() {
  const [data, setData] = useState<Data | null>(null)
  const [shift, setShift] = useState<Shift | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [showDays, setShowDays] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch('/api/attendance')
    if (!res.ok) { setData({ tracked: false }); return }
    setData(await res.json())
  }, [])

  useEffect(() => {
    async function run() {
      await load()
    }
    run()
  }, [load])

  if (!data || !data.tracked) return null

  const rec = data.record
  const chosen = shift ?? rec?.shift ?? data.suggestedShift

  async function press(action: 'in' | 'out') {
    setBusy(true)
    setProblem('')
    try {
      const pos = await getPosition()
      const res = await fetch('/api/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          shift: chosen,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setProblem(json.error ?? 'บันทึกไม่สำเร็จ')
      } else {
        toast.success(`${action === 'in' ? 'เข้างาน' : 'ออกงาน'} ${bkkTime(json.at)} น.`)
        await load()
      }
    } catch (e) {
      setProblem((e as Error).message)
    }
    setBusy(false)
  }

  const late = rec?.clock_in_at ? lateMinutes(rec) : 0
  const month = data.month

  return (
    <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
      <div className="flex items-center justify-between mb-3">
        <p className="text-sm font-semibold text-gray-900">เข้างาน / ออกงาน</p>
        <p className="text-xs text-gray-400">{shortDate(data.today)}</p>
      </div>

      {data.closedToday && !rec?.clock_in_at && (
        <p className="mb-3 rounded-lg bg-[#FDF6EE] px-3 py-2 text-xs text-[#7A4E2D]">
          วันนี้ร้านปิด{data.closedToday.reason ? ` (${data.closedToday.reason})` : ''}
          {data.closedToday.end_date > data.today && ` ถึง ${shortDate(data.closedToday.end_date)}`} — ไม่ต้องกดเข้างาน
        </p>
      )}

      {!data.shopReady && (
        <p className="mb-3 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
          ร้านยังไม่ได้ตั้งพิกัด — ให้เจ้าของร้านตั้งก่อน ถึงจะกดได้
        </p>
      )}

      {!rec?.clock_in_at ? (
        <>
          <p className="text-xs font-medium text-gray-600 mb-1.5">วันนี้เข้ากะไหน</p>
          <div className={`grid gap-2 mb-3 ${data.boothToday ? 'grid-cols-2' : 'grid-cols-3'}`}>
            {(data.boothToday ? BOOTH_DAY_SHIFTS : SHOP_SHIFTS).map((s) => (
              <button
                key={s}
                onClick={() => setShift(s)}
                className={`rounded-lg border px-2 py-2 text-center transition-colors ${
                  chosen === s ? 'border-[#C4865A] bg-[#FDF6EE] text-[#7A4E2D]' : 'border-gray-200 text-gray-600'
                }`}
              >
                <span className="block text-sm font-semibold">{data.boothToday && s === 'full' ? 'เฝ้าร้าน' : SHIFTS[s].label}</span>
                <span className="block text-[11px]">{SHIFTS[s].start}–{SHIFTS[s].end}</span>
              </button>
            ))}
          </div>
          <button
            onClick={() => press('in')}
            disabled={busy || !data.shopReady}
            className="w-full flex items-center justify-center gap-2 bg-[#C4865A] hover:bg-[#7A4E2D] disabled:opacity-50 text-white font-bold py-3 rounded-xl"
          >
            <LogIn size={18} /> {busy ? 'กำลังหาตำแหน่ง…' : 'กดเข้างาน'}
          </button>
        </>
      ) : (
        <>
          <div className="rounded-lg bg-[#FDF6EE] px-3 py-2.5 text-sm text-[#7A4E2D] mb-3 space-y-0.5">
            <p>
              {SHIFTS[rec.shift].label} ({SHIFTS[rec.shift].start}–{SHIFTS[rec.shift].end}) · เข้างาน <b>{bkkTime(rec.clock_in_at)}</b>
              {late > 0 && <span className="ml-1.5 text-red-600 font-medium">สาย {late} นาที</span>}
            </p>
            {rec.clock_out_at && <p>ออกงาน <b>{bkkTime(rec.clock_out_at)}</b></p>}
          </div>
          {!rec.clock_out_at && (
            <button
              onClick={() => press('out')}
              disabled={busy}
              className="w-full flex items-center justify-center gap-2 bg-gray-900 hover:bg-gray-800 disabled:opacity-50 text-white font-bold py-3 rounded-xl"
            >
              <LogOut size={18} /> {busy ? 'กำลังหาตำแหน่ง…' : 'กดออกงาน'}
            </button>
          )}
        </>
      )}

      {problem && (
        <p className="mt-3 flex gap-1.5 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
          <MapPin size={14} className="shrink-0 mt-0.5" /> {problem}
        </p>
      )}

      <p className="text-[11px] text-gray-400 mt-2">
        กดได้เมื่ออยู่ในร้าน (ไม่เกิน {data.radius} เมตร){data.boothToday && ' คนไปบูธกดจากที่บูธได้เลย'} · เข้าเกินเวลาเริ่มกะ {LATE_GRACE_MIN} นาทีนับว่าสาย · ลืมกดแจ้งเจ้าของร้านให้แก้ได้
      </p>

      {month && month.workedDays > 0 && (
        <div className="mt-3 border-t border-gray-100 pt-3">
          <button onClick={() => setShowDays(!showDays)} className="w-full flex justify-between text-sm">
            <span className="text-gray-600">เดือนนี้ทำงาน {month.workedDays} วัน</span>
            <span className={month.lateDays ? 'text-red-600 font-medium' : 'text-green-700'}>
              {month.lateDays ? `สาย ${month.lateDays} วัน (${month.lateTotal} นาที)` : 'ไม่สายเลย'}
            </span>
          </button>
          {showDays && (
            <div className="mt-2 divide-y divide-gray-50 text-xs">
              {month.days.filter((d) => d.rec?.clock_in_at).map((d) => (
                <div key={d.date} className="flex justify-between py-1.5">
                  <span className="text-gray-500">{shortDate(d.date)} · {SHIFTS[d.rec!.shift].label}</span>
                  <span>
                    {bkkTime(d.rec!.clock_in_at!)}–{d.rec!.clock_out_at ? bkkTime(d.rec!.clock_out_at) : '?'}
                    {d.late > 0 && <span className="ml-1.5 text-red-600">สาย {d.late}</span>}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
