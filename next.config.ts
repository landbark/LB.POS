import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // เตือนตอน build ว่ามี Next เวอร์ชันที่ปิดช่องโหว่ออกมาแล้ว (เฉพาะเรื่องความปลอดภัย
    // ไม่เตือนเรื่องเวอร์ชันใหม่ทั่วไป) — 16.4.2 เคยติดช่องโหว่แล้วไม่มีใครรู้จนขึ้นตอน build
    // ร้านนี้ deploy เองด้วยมือ ไม่มี bot คอยอัปให้ บรรทัดนี้คือตัวเดียวที่จะมาบอก
    agentUpgrade: 'security',
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // ห้ามเว็บอื่นฝังเว็บเราใน iframe — กันหน้าขาย/หลังร้านถูกเอาไปครอบ
          // แล้วหลอกให้พนักงานกดปุ่มในนั้น (clickjacking)
          //
          // SAMEORIGIN ไม่ใช่ DENY เพราะหน้าขายฝัง /print/receipt?embed=1 ใน iframe
          // ของตัวเองเพื่อสั่งพิมพ์ (ดู lib/use-receipt-print.ts) — DENY จะพิมพ์ใบเสร็จไม่ได้
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
          // เบราว์เซอร์ห้ามเดาชนิดไฟล์เอง — ไฟล์ที่อัปโหลดมาจะไม่ถูกรันเป็น HTML
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // ลิงก์ออกนอกเว็บไม่ต้องติด path ไปด้วย (เลขที่บิล/id ลูกค้าอยู่ใน url)
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // กล้อง = สแกนบาร์โค้ด · ตำแหน่ง = พนักงานกดเข้างาน/เจ้าของตั้งพิกัดร้าน (lib/attendance)
          // เปิดให้โดเมนตัวเองเท่านั้น — ใส่ geolocation=() ไว้ เบราว์เซอร์จะปฏิเสธทันทีโดยไม่ถามด้วยซ้ำ
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(self)' },
          // บังคับ https ทั้งโดเมนรวมซับโดเมน (Cloudflare ออกใบให้ทุกตัวอยู่แล้ว)
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        ],
      },
    ]
  },
};

export default nextConfig;

// เปิดให้ `next dev` มองเห็น binding ของ Cloudflare (R2 ที่ใช้เก็บผล revalidate)
// ต้องอยู่ท้ายไฟล์ หลัง export default ตามที่ adapter กำหนด
import { initOpenNextCloudflareForDev } from '@opennextjs/cloudflare'
void initOpenNextCloudflareForDev()
