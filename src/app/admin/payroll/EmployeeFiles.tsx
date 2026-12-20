'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { FileText, Image as ImageIcon, Paperclip, Trash2 } from 'lucide-react'
import { compressImage } from '@/lib/compressImage'
import { confirmDialog } from '@/lib/confirm'
import { shortDate } from '@/lib/leave'

interface Doc {
  id: string
  file_name: string
  label: string | null
  mime: string | null
  size: number | null
  created_at: string
}

const LABELS = ['บัตรประชาชน', 'ทะเบียนบ้าน', 'สัญญาจ้าง', 'สมุดบัญชีธนาคาร', 'วุฒิการศึกษา', 'อื่น ๆ']

const sizeText = (n: number | null) =>
  !n ? '' : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`

/** ไฟล์แนบของพนักงานหนึ่งคน — อยู่ในฟอร์มแก้ไขพนักงาน (เจ้าของร้านเท่านั้น) */
export default function EmployeeFiles({ employeeId }: { employeeId: string }) {
  const [docs, setDocs] = useState<Doc[] | null>(null)
  const [error, setError] = useState('')
  const [label, setLabel] = useState(LABELS[0])
  const [uploading, setUploading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    const res = await fetch(`/api/employee-document?employee_id=${employeeId}`)
    const json = await res.json().catch(() => ({}))
    if (!res.ok) { setError(json.error ?? 'โหลดไม่สำเร็จ'); return }
    setDocs(json.documents)
  }, [employeeId])

  useEffect(() => {
    async function run() {
      await load()
    }
    run()
  }, [load])

  async function upload(files: FileList | null) {
    if (!files?.length) return
    setUploading(true)
    for (const file of Array.from(files)) {
      let body: Blob = file
      // รูปจากมือถือใบละหลาย MB — ย่อก่อน (1600px ยังอ่านตัวหนังสือบนบัตรได้ชัด)
      if (file.type.startsWith('image/')) {
        try {
          body = (await compressImage(file)).blob
        } catch {
          // ถอดรูปไม่ได้ (เช่น HEIC บน Chrome) — ส่งไฟล์เดิมไป server ตัดสินเอง
        }
      }
      const fd = new FormData()
      fd.append('file', body, file.name)
      fd.append('file_name', file.name)
      fd.append('employee_id', employeeId)
      fd.append('label', label)
      const res = await fetch('/api/employee-document', { method: 'POST', body: fd })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) toast.error(`${file.name}: ${json.error ?? 'อัปโหลดไม่สำเร็จ'}`)
    }
    setUploading(false)
    if (inputRef.current) inputRef.current.value = ''
    load()
  }

  async function remove(doc: Doc) {
    const { confirmed } = await confirmDialog({
      message: `ลบไฟล์ "${doc.label ?? doc.file_name}"? ลบแล้วกู้คืนไม่ได้`,
      confirmLabel: 'ลบไฟล์',
      tone: 'danger',
    })
    if (!confirmed) return
    const res = await fetch('/api/employee-document', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: doc.id }),
    })
    if (!res.ok) { toast.error('ลบไม่สำเร็จ'); return }
    load()
  }

  if (error) return <p className="text-xs text-amber-800">{error}</p>

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <select
          className="border border-gray-200 rounded-lg px-2 py-2 text-sm"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        >
          {LABELS.map((l) => <option key={l}>{l}</option>)}
        </select>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="flex items-center gap-1.5 border border-[#C4865A] text-[#7A4E2D] hover:bg-[#FDF6EE] disabled:opacity-50 text-sm font-medium px-3 py-2 rounded-lg"
        >
          <Paperclip size={14} /> {uploading ? 'กำลังอัปโหลด…' : 'แนบไฟล์'}
        </button>
        <span className="text-[11px] text-gray-400">รูปหรือ PDF ไม่เกิน 10MB · ถ่ายจากมือถือได้เลย · เจ้าของร้านเห็นคนเดียว</span>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/*,application/pdf"
          className="hidden"
          onChange={(e) => upload(e.target.files)}
        />
      </div>

      {docs && docs.length > 0 && (
        <div className="mt-2 divide-y divide-gray-100 rounded-lg border border-gray-100">
          {docs.map((d) => (
            <div key={d.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              {d.mime === 'application/pdf'
                ? <FileText size={16} className="shrink-0 text-red-500" />
                : <ImageIcon size={16} className="shrink-0 text-[#C4865A]" />}
              <a
                href={`/api/employee-document?open=${d.id}`}
                target="_blank"
                rel="noopener"
                className="min-w-0 flex-1 truncate text-gray-800 hover:text-[#7A4E2D] hover:underline"
              >
                <b className="font-medium">{d.label ?? 'ไฟล์'}</b> <span className="text-gray-400">· {d.file_name}</span>
              </a>
              <span className="shrink-0 text-[11px] text-gray-400">{sizeText(d.size)} · {shortDate(d.created_at.slice(0, 10))}</span>
              <button type="button" onClick={() => remove(d)} className="p-1 text-gray-300 hover:text-red-500" title="ลบ">
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      {docs && docs.length === 0 && <p className="mt-1.5 text-xs text-gray-400">ยังไม่มีไฟล์แนบ</p>}
    </div>
  )
}
