'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { ChevronLeft, ChevronRight, Crosshair, Pencil, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { shiftMonth, thaiMonthLabel, thaiToday } from '@/lib/thaiDate'
import { shortDate, type LeaveRecord } from '@/lib/leave'
import { DAY_SHORT_TH, baht, weekday, type Employee } from '@/lib/payroll'
import {
  ATTENDANCE_COLS, CLOSURE_COLS, DEFAULT_RADIUS_M, LATE_GRACE_MIN, SHIFTS, attendanceRange, bkkTime, firstUseDates, summarizeMonth,
  type AttendanceRecord, type DayRow, type Shift, type StoreClosure,
} from '@/lib/attendance'

type Emp = Employee & { track_attendance?: boolean }

interface Shop {
  id: string
  shop_lat: number | null
  shop_lng: number | null
  attendance_radius_m: number | null
}

const inputClass =
  'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#C4865A]/40'

/** วันที่ + 'HH:MM' เวลาไทย → ISO */
const toIso = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`).toISOString()

export default function AttendanceTab({ employees, leaveRecords, boothTrips }: {
  employees: Emp[]
  leaveRecords: LeaveRecord[]
  boothTrips: { trip_date: string }[]
}) {
  const today = thaiToday()
  const [month, setMonth] = useState(today.slice(0, 7))
  const [records, setRecords] = useState<AttendanceRecord[]>([])
  const [firstUse, setFirstUse] = useState<Record<string, string>>({})
  const [shop, setShop] = useState<Shop | null>(null)
  // null = ยังโหลดไม่เสร็จ · 'missing' = ยังไม่ได้สร้างตาราง
  const [closures, setClosures] = useState<StoreClosure[] | 'missing' | null>(null)
  const [ready, setReady] = useState<boolean | null>(null)
  const [tracked, setTracked] = useState<Set<string>>(
    () => new Set(employees.filter((e) => e.track_attendance).map((e) => e.id)),
  )
  const [editing, setEditing] = useState<{ empId: string; date: string; rec: AttendanceRecord | null } | null>(null)

  const team = useMemo(() => employees.filter((e) => tracked.has(e.id)), [employees, tracked])
  const migrated = employees.length === 0 || 'track_attendance' in employees[0]

  const load = useCallback(async () => {
    const supabase = createClient()
    const ids = team.map((e) => e.id)
    const range = attendanceRange(month)
    const [{ data, error }, { data: store }, first, closed] = await Promise.all([
      supabase.from('attendance').select(ATTENDANCE_COLS).gte('work_date', range.start).lte('work_date', range.end),
      supabase.from('store_settings').select('id, shop_lat, shop_lng, attendance_radius_m').limit(1).maybeSingle(),
      firstUseDates(supabase as never, ids),
      supabase.from('store_closures').select(CLOSURE_COLS).order('start_date'),
    ])
    setClosures(closed.error ? 'missing' : ((closed.data ?? []) as StoreClosure[]))
    setReady(!error)
    setRecords((data ?? []) as AttendanceRecord[])
    setShop(store as Shop | null)
    setFirstUse(first)
  }, [month, team])

  useEffect(() => {
    async function run() {
      await load()
    }
    run()
  }, [load])

  const summary = useMemo(
    () => summarizeMonth(month, team, records, {
      leaves: leaveRecords,
      closures: Array.isArray(closures) ? closures : [],
      boothDates: boothTrips.map((t) => t.trip_date),
    }, today, firstUse),
    [month, team, records, leaveRecords, today, firstUse, closures, boothTrips],
  )

  if (!migrated || ready === false) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        ยังไม่ได้รัน <code>supabase-migration-attendance.sql</code> ใน Supabase SQL Editor
      </div>
    )
  }

  async function toggleTracked(emp: Emp) {
    const on = !tracked.has(emp.id)
    const { error } = await createClient().from('employees').update({ track_attendance: on }).eq('id', emp.id)
    if (error) { toast.error('บันทึกไม่สำเร็จ: ' + error.message); return }
    setTracked((cur) => {
      const next = new Set(cur)
      if (on) next.add(emp.id)
      else next.delete(emp.id)
      return next
    })
  }

  return (
    <div className="space-y-4">
      <ShopLocation shop={shop} onSaved={load} />
      {closures && <Closures closures={closures} month={month} today={today} onSaved={load} />}

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1 bg-white border border-gray-200 rounded-lg">
          <button onClick={() => setMonth(shiftMonth(month, -1))} className="p-2 text-gray-500 hover:text-gray-900" aria-label="เดือนก่อน">
            <ChevronLeft size={16} />
          </button>
          <span className="text-sm font-semibold text-gray-900 px-2">{thaiMonthLabel(month)}</span>
          <button
            onClick={() => setMonth(shiftMonth(month, 1))}
            disabled={month >= today.slice(0, 7)}
            className="p-2 text-gray-500 hover:text-gray-900 disabled:opacity-30"
            aria-label="เดือนถัดไป"
          >
            <ChevronRight size={16} />
          </button>
        </div>
        <p className="text-xs text-gray-500">
          สาย = เข้าเกินเวลาเริ่มกะ {LATE_GRACE_MIN} นาที · {Object.values(SHIFTS).map((s) => `${s.label} ${s.start}–${s.end}`).join(' · ')}
        </p>
      </div>

      {summary.map((s) => (
        <div key={s.emp.id} className="bg-white rounded-xl border border-gray-100 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-gray-100">
            <div>
              <p className="font-semibold text-gray-900">{s.emp.nickname || s.emp.full_name}</p>
              <p className="text-xs text-gray-500">
                ทำงาน {s.workedDays} วัน ·{' '}
                {s.lateDays ? <span className="text-red-600 font-medium">สาย {s.lateDays} วัน รวม {s.lateTotal} นาที</span> : 'ไม่สาย'}
                {s.flagCount > 0 && <span className="text-amber-700"> · ต้องตรวจ {s.flagCount} รายการ</span>}
              </p>
            </div>
            {Number(s.emp.diligence_default) > 0 && (
              <p className="text-xs rounded-lg bg-[#FDF6EE] px-3 py-1.5 text-[#7A4E2D]">
                เบี้ยขยัน ฿{baht(Number(s.emp.diligence_default))} —{' '}
                {s.lateDays || s.flagCount ? 'ดูรายการด้านล่างก่อนตัดสินใจ' : 'เดือนนี้ไม่มีอะไรติด'}
              </p>
            )}
          </div>
          {s.days.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-gray-400">ยังไม่มีบันทึกเดือนนี้ (นับตั้งแต่วันแรกที่กดเข้างาน)</p>
          ) : (
            <div className="divide-y divide-gray-50">
              {[...s.days].reverse().map((d) => (
                <DayLine key={d.date} day={d} onEdit={() => setEditing({ empId: s.emp.id, date: d.date, rec: d.rec })} />
              ))}
            </div>
          )}
        </div>
      ))}

      <div className="bg-white rounded-xl border border-gray-100 shadow-sm px-4 py-3">
        <p className="text-sm font-semibold text-gray-900 mb-2">ใครต้องกดเข้างาน</p>
        <div className="flex flex-wrap gap-3">
          {employees.filter((e) => e.active).map((e) => (
            <label key={e.id} className="flex items-center gap-1.5 text-sm text-gray-700">
              <input type="checkbox" checked={tracked.has(e.id)} onChange={() => toggleTracked(e)} />
              {e.nickname || e.full_name}
            </label>
          ))}
        </div>
      </div>

      {editing && (
        <EditModal
          empName={employees.find((e) => e.id === editing.empId)?.nickname ?? ''}
          empId={editing.empId}
          date={editing.date}
          rec={editing.rec}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load() }}
        />
      )}
    </div>
  )
}

function offLabel(day: DayRow) {
  if (day.offReason === 'closed') return `ร้านปิด${day.closedReason ? ` · ${day.closedReason}` : ''}`
  if (day.swapWith) return `หยุด · สลับกับ ${dayLabel(day.swapWith)}`
  return day.offReason === 'leave' ? 'ลา' : 'วันหยุด'
}

const dayLabel = (date: string) => `${DAY_SHORT_TH[weekday(date)]} ${shortDate(date)}`

function DayLine({ day, onEdit }: { day: DayRow; onEdit: () => void }) {
  const { rec } = day
  const label = dayLabel(day.date)
  let body: React.ReactNode
  if (day.status === 'off') body = <span className="text-gray-400">{offLabel(day)}</span>
  else if (day.status === 'excused') body = <span className="text-gray-500">ไม่นับ{rec?.note ? ` · ${rec.note}` : ''}</span>
  else if (day.status === 'pending') body = <span className="text-gray-400">ยังไม่กดเข้างาน</span>
  else if (day.status === 'missing') body = null
  else if (rec?.clock_in_at) {
    body = (
      <span className="text-gray-700">
        {SHIFTS[rec.shift].label} · {bkkTime(rec.clock_in_at)}–{rec.clock_out_at ? bkkTime(rec.clock_out_at) : '?'}
        {day.late > 0 && <span className="ml-1.5 text-red-600 font-medium">สาย {day.late} นาที</span>}
        {day.swapWith && <span className="ml-1.5 text-gray-400">สลับจาก {dayLabel(day.swapWith)}</span>}
        {rec.shift === 'booth' && rec.clock_in_distance != null && (
          <span className="ml-1.5 text-gray-400">กดห่างร้าน {(rec.clock_in_distance / 1000).toFixed(1)} กม.</span>
        )}
        {rec.excused && <span className="ml-1.5 text-green-700">ตรวจแล้ว</span>}
        {rec.edited_at && <span className="ml-1.5 text-gray-400">(แก้โดยเจ้าของ)</span>}
        {rec.note && <span className="ml-1.5 text-gray-400">· {rec.note}</span>}
      </span>
    )
  }
  return (
    <div className="flex items-start gap-3 px-4 py-2 text-sm">
      <span className="w-24 shrink-0 text-gray-500">{label}</span>
      <div className="flex-1 min-w-0">
        {body}
        {day.flags.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-0.5">
            {day.flags.map((f) => (
              <span key={f} className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-800">{f}</span>
            ))}
          </div>
        )}
      </div>
      {day.status !== 'pending' && (
        <button onClick={onEdit} className="p-1 text-gray-400 hover:text-[#7A4E2D]" title="แก้ไข">
          <Pencil size={14} />
        </button>
      )}
    </div>
  )
}

function EditModal({ empName, empId, date, rec, onClose, onSaved }: {
  empName: string
  empId: string
  date: string
  rec: AttendanceRecord | null
  onClose: () => void
  onSaved: () => void
}) {
  const [shift, setShift] = useState<Shift>(rec?.shift ?? 'morning')
  const [inTime, setInTime] = useState(rec?.clock_in_at ? bkkTime(rec.clock_in_at) : '')
  const [outTime, setOutTime] = useState(rec?.clock_out_at ? bkkTime(rec.clock_out_at) : '')
  const [excused, setExcused] = useState(rec?.excused ?? false)
  const [note, setNote] = useState(rec?.note ?? '')
  const [saving, setSaving] = useState(false)

  async function save() {
    if (outTime && !inTime) { toast.error('ใส่เวลาเข้างานก่อน'); return }
    setSaving(true)
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    const row = {
      employee_id: empId,
      work_date: date,
      shift,
      clock_in_at: inTime ? toIso(date, inTime) : null,
      clock_out_at: outTime ? toIso(date, outTime) : null,
      excused,
      note: note.trim() || null,
      edited_by: user?.id ?? null,
      edited_at: new Date().toISOString(),
    }
    const { error } = rec
      ? await supabase.from('attendance').update(row).eq('id', rec.id)
      : await supabase.from('attendance').insert(row)
    setSaving(false)
    if (error) { toast.error('บันทึกไม่สำเร็จ: ' + error.message); return }
    toast.success('บันทึกแล้ว')
    onSaved()
  }

  async function remove() {
    if (!rec) return
    const { error } = await createClient().from('attendance').delete().eq('id', rec.id)
    if (error) { toast.error('ลบไม่สำเร็จ: ' + error.message); return }
    onSaved()
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <p className="font-bold text-gray-900">{empName} · {shortDate(date)}</p>
          <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-700"><X size={18} /></button>
        </div>
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">กะ</label>
            <select className={inputClass} value={shift} onChange={(e) => setShift(e.target.value as Shift)}>
              {(Object.keys(SHIFTS) as Shift[]).map((s) => (
                <option key={s} value={s}>{SHIFTS[s].label} {SHIFTS[s].start}–{SHIFTS[s].end}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">เข้างาน</label>
              <input type="time" className={inputClass} value={inTime} onChange={(e) => setInTime(e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">ออกงาน</label>
              <input type="time" className={inputClass} value={outTime} onChange={(e) => setOutTime(e.target.value)} />
            </div>
          </div>
          <label className="flex items-start gap-2 text-sm text-gray-700">
            <input type="checkbox" className="mt-1" checked={excused} onChange={(e) => setExcused(e.target.checked)} />
            <span>
              ตรวจแล้ว ไม่นับสาย/ไม่ติดธง
              <span className="block text-[11px] text-gray-400">ไม่ใส่เวลาเข้างาน = วันนี้ไม่ต้องมา (เช่น แลกวันหยุด)</span>
            </span>
          </label>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">หมายเหตุ</label>
            <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น ลืมกด / แลกวันหยุดกับ Fluke" />
          </div>
        </div>
        <div className="flex gap-2 mt-5">
          {rec && (
            <button onClick={remove} className="px-4 py-2.5 rounded-xl border border-red-200 text-sm text-red-600 hover:bg-red-50">ลบ</button>
          )}
          <button
            onClick={save}
            disabled={saving}
            className="flex-1 bg-[#C4865A] hover:bg-[#7A4E2D] disabled:opacity-50 text-white font-bold py-2.5 rounded-xl text-sm"
          >
            {saving ? 'กำลังบันทึก…' : 'บันทึก'}
          </button>
        </div>
      </div>
    </div>
  )
}

/** วันปิดร้าน — ตั้งช่วงครั้งเดียว ทุกคนไม่ต้องกดเข้างานและไม่ติดธง (ตั้งล่วงหน้าหรือย้อนหลังก็ได้) */
function Closures({ closures, month, today, onSaved }: {
  closures: StoreClosure[] | 'missing'
  month: string
  today: string
  onSaved: () => void
}) {
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)

  if (closures === 'missing') {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        ตั้งวันปิดร้านยังไม่ได้ — ต้องรัน <code>supabase-migration-store-closures.sql</code> ใน Supabase SQL Editor ก่อน
      </div>
    )
  }

  // ช่วงที่จบก่อนเดือนที่เปิดดูอยู่ไม่ต้องโชว์ เปิดเดือนเก่าก็เห็นเอง
  const shown = closures.filter((c) => c.end_date >= `${month}-01`)

  async function add() {
    if (!from || !to) { toast.error('เลือกวันที่ก่อน'); return }
    if (to < from) { toast.error('วันสุดท้ายต้องไม่ก่อนวันแรก'); return }
    setSaving(true)
    const { error } = await createClient()
      .from('store_closures')
      .insert({ start_date: from, end_date: to, reason: reason.trim() || null })
    setSaving(false)
    if (error) { toast.error('บันทึกไม่สำเร็จ: ' + error.message); return }
    toast.success('บันทึกวันปิดร้านแล้ว')
    setReason('')
    onSaved()
  }

  async function remove(id: string) {
    const { error } = await createClient().from('store_closures').delete().eq('id', id)
    if (error) { toast.error('ลบไม่สำเร็จ: ' + error.message); return }
    onSaved()
  }

  return (
    <div className="bg-white rounded-xl border border-gray-100 shadow-sm px-4 py-3">
      <p className="text-sm font-semibold text-gray-900">วันปิดร้าน</p>
      <p className="text-xs text-gray-500 mb-2">ช่วงนี้ไม่มีใครต้องกดเข้างาน ไม่ขึ้นว่าขาด — ตั้งล่วงหน้าหรือย้อนหลังก็ได้</p>
      {shown.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-3">
          {shown.map((c) => (
            <span key={c.id} className="flex items-center gap-1.5 rounded-lg bg-[#FDF6EE] pl-3 pr-1.5 py-1 text-sm text-[#7A4E2D]">
              {shortDate(c.start_date)}{c.end_date !== c.start_date && ` – ${shortDate(c.end_date)}`}
              {c.reason && ` · ${c.reason}`}
              <button onClick={() => remove(c.id)} className="p-1 text-[#7A4E2D]/50 hover:text-red-600" aria-label="ลบวันปิดร้าน">
                <X size={14} />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-gray-600">
          วันแรก
          <input
            type="date"
            className={`${inputClass} mt-1`}
            value={from}
            onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value) }}
          />
        </label>
        <label className="text-xs text-gray-600">
          วันสุดท้าย
          <input type="date" className={`${inputClass} mt-1`} value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label className="text-xs text-gray-600 flex-1 min-w-32">
          เหตุผล
          <input className={`${inputClass} mt-1`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="เช่น ปีใหม่" />
        </label>
        <button
          onClick={add}
          disabled={saving}
          className="bg-[#C4865A] hover:bg-[#7A4E2D] disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg"
        >
          {saving ? 'กำลังบันทึก…' : 'เพิ่ม'}
        </button>
      </div>
    </div>
  )
}

function ShopLocation({ shop, onSaved }: { shop: Shop | null; onSaved: () => void }) {
  const [radius, setRadius] = useState(String(shop?.attendance_radius_m ?? DEFAULT_RADIUS_M))
  const [busy, setBusy] = useState(false)
  const ready = shop?.shop_lat != null && shop?.shop_lng != null

  async function save(patch: Partial<Shop>) {
    if (!shop) return
    const { error } = await createClient().from('store_settings').update(patch).eq('id', shop.id)
    if (error) { toast.error('บันทึกไม่สำเร็จ: ' + error.message); return false }
    onSaved()
    return true
  }

  function useHere() {
    if (!navigator.geolocation) { toast.error('เบราว์เซอร์นี้ใช้ตำแหน่งไม่ได้'); return }
    setBusy(true)
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const ok = await save({ shop_lat: pos.coords.latitude, shop_lng: pos.coords.longitude })
        setBusy(false)
        if (ok) toast.success(`ตั้งพิกัดร้านแล้ว (GPS คลาด ±${Math.round(pos.coords.accuracy)} ม.)`)
      },
      (err) => {
        setBusy(false)
        toast.error(
          err.code === err.PERMISSION_DENIED
            ? 'เบราว์เซอร์ไม่อนุญาตให้ใช้ตำแหน่ง — กดรูปแม่กุญแจ/ตั้งค่าข้างช่อง URL แล้วเปิด "ตำแหน่ง" ให้เว็บนี้'
            : err.code === err.TIMEOUT
              ? 'หาตำแหน่งไม่ทัน — เปิด GPS ของเครื่องไว้ แล้วกดใหม่'
              : 'หาตำแหน่งไม่ได้ — เปิด GPS ของเครื่องไว้ แล้วกดใหม่',
          { id: 'shop-location' },
        )
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    )
  }

  return (
    <div className={`rounded-xl border px-4 py-3 ${ready ? 'bg-white border-gray-100 shadow-sm' : 'bg-amber-50 border-amber-200'}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm">
          <p className="font-semibold text-gray-900">พิกัดร้าน</p>
          {ready ? (
            <a
              href={`https://www.google.com/maps?q=${shop!.shop_lat},${shop!.shop_lng}`}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-[#7A4E2D] underline"
            >
              {shop!.shop_lat!.toFixed(5)}, {shop!.shop_lng!.toFixed(5)} (ดูในแผนที่)
            </a>
          ) : (
            <p className="text-xs text-amber-900">ยังไม่ได้ตั้ง — พนักงานจะกดเข้างานไม่ได้ ยืนอยู่ในร้านแล้วกดปุ่มขวามือ</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-gray-600">รัศมี</label>
          <input
            type="number"
            inputMode="numeric"
            className="w-20 border border-gray-200 rounded-lg px-2 py-1.5 text-sm"
            value={radius}
            onChange={(e) => setRadius(e.target.value)}
            onBlur={() => {
              const r = Math.round(Number(radius))
              if (r >= 30 && r !== shop?.attendance_radius_m) save({ attendance_radius_m: r }).then((ok) => ok && toast.success('บันทึกรัศมีแล้ว'))
            }}
          />
          <span className="text-xs text-gray-600">เมตร</span>
          <button
            onClick={useHere}
            disabled={busy}
            className="flex items-center gap-1.5 bg-[#C4865A] hover:bg-[#7A4E2D] disabled:opacity-50 text-white text-sm font-medium px-3 py-1.5 rounded-lg"
          >
            <Crosshair size={14} /> {busy ? 'กำลังหา…' : 'ใช้ตำแหน่งที่ยืนอยู่ตอนนี้'}
          </button>
        </div>
      </div>
    </div>
  )
}
