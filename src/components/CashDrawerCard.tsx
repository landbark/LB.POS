'use client'

import { useState, useSyncExternalStore } from 'react'
import { Copy, Inbox } from 'lucide-react'
import toast from 'react-hot-toast'
import { isDrawerEnabled, openDrawer, setDrawerEnabled, subscribeDrawer } from '@/lib/cashDrawer'

const INSTALL_COMMAND = 'irm https://pos.landbark.app/drawer/install.txt | iex'

/**
 * เปิดใช้ลิ้นชักเด้งอัตโนมัติบน "เครื่องนี้" — ตั้งครั้งเดียวที่คอมหน้าร้าน
 *
 * ต้องกดทดสอบผ่านก่อนถึงจะเปิดใช้ เพราะครั้งแรก Chrome จะถามขออนุญาตต่อกับโปรแกรมในเครื่อง
 * ให้ถามตรงนี้ ดีกว่าไปโผล่ตอนแคชเชียร์กำลังทอนเงินลูกค้า
 *
 * ปุ่มทดสอบเปิดลิ้นชักได้โดยไม่มีบิลและไม่มีบันทึก — หลังเปิดใช้แล้วให้เห็นเฉพาะเจ้าของ
 * พนักงานเห็นแค่ "ทดสอบและเปิดใช้" ตอนเครื่องยังไม่ได้เปิดใช้ (เผื่อค่าหายไปจะได้ตั้งเองได้)
 * และปิดใช้ไม่ได้ ไม่งั้นปิดแล้วเปิดใหม่ก็เปิดลิ้นชักได้อีก
 */
export default function CashDrawerCard({ isOwner }: { isOwner: boolean }) {
  const enabled = useSyncExternalStore(subscribeDrawer, isDrawerEnabled, () => false)
  const [testing, setTesting] = useState(false)

  async function test() {
    setTesting(true)
    // ให้เวลานาน — ครั้งแรกต้องรอคนกดอนุญาตในหน้าต่างของ Chrome
    const result = await openDrawer(60000)
    setTesting(false)
    if (result === 'ok') {
      setDrawerEnabled(true)
      toast.success('ส่งคำสั่งเปิดลิ้นชักแล้ว')
    } else if (result === 'printer') {
      toast.error('ส่งคำสั่งเข้าเครื่องพิมพ์ไม่ได้ — เช็คว่าเครื่องพิมพ์ใบเสร็จเปิดอยู่')
    } else {
      toast.error('ไม่เจอโปรแกรมลิ้นชักในเครื่องนี้ — ติดตั้งก่อน หรือกดอนุญาตใน Chrome แล้วลองใหม่', { duration: 7000 })
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(INSTALL_COMMAND)
      toast.success('คัดลอกแล้ว')
    } catch {
      toast.error('คัดลอกไม่ได้ — ลากคลุมข้อความแล้วกด Ctrl+C')
    }
  }

  return (
    <details className="mt-4 bg-white rounded-xl border border-gray-200 print:hidden">
      <summary className="flex items-center gap-2 px-4 py-3 text-sm cursor-pointer">
        <Inbox size={16} className="text-gray-400" />
        <span className="font-medium text-gray-900">ลิ้นชักเด้งอัตโนมัติ</span>
        <span className={`text-xs ${enabled ? 'text-green-700' : 'text-gray-400'}`}>
          {enabled ? 'เครื่องนี้เปิดใช้อยู่' : 'เครื่องนี้ยังไม่ได้เปิดใช้'}
        </span>
      </summary>

      <div className="px-4 pb-4 space-y-3 text-sm text-gray-600">
        <p>
          เด้งเองเมื่อรับเงินสดหรือคืนเงินสดหน้าร้าน ไม่ว่าจะพิมพ์ใบเสร็จหรือไม่
          ตั้งครั้งเดียวที่คอมหน้าร้าน (Windows) เครื่องอื่นไม่ต้องตั้ง
        </p>

        {!enabled && (
          <ol className="list-decimal pl-5 space-y-2">
            <li>กดปุ่ม Start พิมพ์ <strong>powershell</strong> แล้วเปิด Windows PowerShell</li>
            <li>
              วางคำสั่งนี้แล้วกด Enter
              <div className="mt-1 flex items-center gap-2">
                <code className="flex-1 min-w-0 overflow-x-auto whitespace-nowrap rounded-lg bg-gray-100 px-3 py-2 text-xs text-gray-900">
                  {INSTALL_COMMAND}
                </code>
                <button
                  onClick={copy}
                  className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
                >
                  <Copy size={13} /> คัดลอก
                </button>
              </div>
            </li>
            <li>กด Enter เลือกเครื่องพิมพ์ใบเสร็จ ลิ้นชักจะเด้ง แล้วตอบ <strong>y</strong></li>
            <li>กลับมากดปุ่มทดสอบข้างล่าง ถ้า Chrome ถามขออนุญาต ให้กด <strong>อนุญาต</strong></li>
          </ol>
        )}

        {enabled && !isOwner && (
          <p className="text-xs text-gray-400">ทดสอบหรือปิดใช้ได้เฉพาะบัญชีเจ้าของร้าน</p>
        )}

        {(isOwner || !enabled) && (
          <div className="flex gap-2">
            <button
              onClick={test}
              disabled={testing}
              className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-black disabled:opacity-50"
            >
              {testing ? 'กำลังทดสอบ…' : enabled ? 'ทดสอบ' : 'ทดสอบและเปิดใช้'}
            </button>
            {enabled && (
              <button
                onClick={() => setDrawerEnabled(false)}
                className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                ปิดใช้ในเครื่องนี้
              </button>
            )}
          </div>
        )}
      </div>
    </details>
  )
}
