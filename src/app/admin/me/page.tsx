import MyClient from './MyClient'

// พนักงานดูของตัวเอง — กดเข้า/ออกงาน + ขอลา + สลิปเงินเดือน (ข้อมูลผ่าน /api/leave-requests ผูกกับบัญชีที่ล็อกอิน)
export default function MyPage() {
  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">เข้างาน / ลา / เงินเดือนของฉัน</h1>
      <p className="text-sm text-gray-500 mb-6">กดเข้างาน-ออกงาน ขอลา ดูวันลาที่เหลือ และสลิปเงินเดือนของตัวเอง — คนอื่นไม่เห็น</p>
      <MyClient />
    </div>
  )
}
