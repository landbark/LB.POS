'use client'

import { useRef, useState, useTransition } from 'react'
import { ImagePlus, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { compressImage } from '@/lib/compressImage'
import { useProgress } from '@/lib/use-progress'
import type { ActionResult } from '@/lib/acu/types'

// มือถือต้องตัวอักษร 16px ขึ้นไป ไม่งั้น iPhone ซูมหน้าเองทุกครั้งที่จิ้มช่องพิมพ์
export const inputClass = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-base sm:text-sm bg-white disabled:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500'
export const labelClass = 'block text-xs font-medium text-gray-600 mb-1'
export const cardClass = 'bg-white rounded-xl shadow-sm border border-gray-100 p-4'
export const primaryBtn = 'inline-flex items-center justify-center gap-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg'
export const greenBtn = 'inline-flex items-center justify-center gap-1.5 bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg'
export const plainBtn = 'inline-flex items-center justify-center gap-1.5 border border-gray-300 text-gray-600 hover:bg-gray-50 disabled:opacity-50 text-sm px-3 py-2 rounded-lg'

/** เรียก server action แล้วแจ้งผล — เน็ตหลุดกลางทางก็ต้องบอก ไม่ใช่เงียบ */
export function useAction() {
  const [busy, start] = useTransition()
  const { refresh, push } = useProgress()
  function run<T extends object>(
    action: () => Promise<ActionResult<T>>,
    opts: { success?: string; then?: (result: T) => void; goto?: (result: T) => string } = {},
  ) {
    start(async () => {
      try {
        const r = await action()
        if (!r.ok) { toast.error(r.error, { duration: 6000 }); return }
        if (opts.success) toast.success(opts.success)
        opts.then?.(r)
        if (opts.goto) push(opts.goto(r))
        else refresh()
      } catch {
        toast.error('ส่งข้อมูลไม่สำเร็จ เช็คอินเทอร์เน็ตแล้วลองใหม่')
      }
    })
  }
  return { busy, run }
}

/** ย่อรูปแล้วส่งขึ้นที่เก็บส่วนตัว คืน path กลับไปให้ฟอร์ม */
export async function uploadImage(file: File, url: string, fields: Record<string, string> = {}): Promise<{ path?: string }> {
  const { blob } = await compressImage(file)
  const form = new FormData()
  form.set('file', new File([blob], 'image', { type: blob.type }))
  for (const [k, v] of Object.entries(fields)) form.set(k, v)
  const res = await fetch(url, { method: 'POST', body: form })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error ?? 'อัปโหลดไม่สำเร็จ')
  return json
}

export function ImagePick({ kind, label, onUploaded }: { kind: string; label: string; onUploaded: (path: string) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<string | null>(null)

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try {
      const { path } = await uploadImage(file, '/api/acu/upload', { kind })
      setPreview(URL.createObjectURL(file))
      onUploaded(path!)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'อัปโหลดไม่สำเร็จ')
    }
    setBusy(false)
  }

  return (
    <div>
      <input ref={ref} type="file" accept="image/*" onChange={pick} className="hidden" />
      <button type="button" onClick={() => ref.current?.click()} disabled={busy} className={plainBtn}>
        {busy ? <Loader2 size={15} className="animate-spin" /> : <ImagePlus size={15} />}
        {preview ? 'เปลี่ยนรูป' : label}
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {preview && <img src={preview} alt="" className="mt-2 max-h-48 rounded-lg border border-gray-200" />}
    </div>
  )
}

export function Badge({ tone, children }: { tone: string; children: React.ReactNode }) {
  return <span className={`shrink-0 inline-block text-xs px-2.5 py-1 rounded-full font-medium ${tone}`}>{children}</span>
}
