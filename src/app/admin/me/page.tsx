import LeaveRequestClient from './LeaveRequestClient'

// พนักงานขอลาเอง — ทุก role เข้าได้ (ข้อมูลผ่าน /api/leave-requests ไม่มีเงินเดือน)
export default function LeaveRequestPage() {
  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">ขอลา</h1>
      <p className="text-sm text-gray-500 mb-6">
        เลือกชื่อตัวเอง แล้วส่งคำขอลา — เจ้าของร้านอนุมัติแล้วถึงนับเป็นวันลา
      </p>
      <LeaveRequestClient />
    </div>
  )
}
