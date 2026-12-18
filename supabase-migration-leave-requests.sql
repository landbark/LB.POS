-- ================================================================
-- LANDBARK POS — Migration: พนักงานขอลาเอง เจ้าของอนุมัติ
-- (ต่อจาก supabase-migration-payroll-leave.sql) รันใน Supabase SQL Editor (รันซ้ำได้)
--
-- ใช้ตาราง leave_records เดิม เพิ่มสถานะ:
--   approved = นับเป็นวันลาแล้ว (เจ้าของบันทึกเอง หรืออนุมัติคำขอแล้ว) — ของเดิมทั้งหมดเป็นอันนี้
--   pending  = พนักงานขอมา รอเจ้าของ · rejected = ไม่อนุมัติ
-- สิทธิ์วันลา / ช่องวันลาในเงินเดือน นับเฉพาะ approved
--
-- RLS ของ leave_records ยังเป็นเจ้าของเท่านั้น — พนักงานขอลาผ่าน /api/leave-requests
-- (server เช็คว่าเป็นพนักงานที่อนุมัติแล้ว และบังคับ status = pending เอง)
-- ================================================================

ALTER TABLE leave_records ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'approved';
ALTER TABLE leave_records DROP CONSTRAINT IF EXISTS leave_records_status_check;
ALTER TABLE leave_records ADD CONSTRAINT leave_records_status_check CHECK (status IN ('pending', 'approved', 'rejected'));
ALTER TABLE leave_records ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES profiles(id);
ALTER TABLE leave_records ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
-- เหตุผลที่ไม่อนุมัติ (พนักงานเห็นในหน้าขอลา)
ALTER TABLE leave_records ADD COLUMN IF NOT EXISTS review_note TEXT;

CREATE INDEX IF NOT EXISTS leave_records_pending_idx ON leave_records(created_at) WHERE status = 'pending';

-- กระดิ่งแจ้งเตือนในระบบ: เพิ่มประเภท "คำขอลา"
ALTER TABLE app_notifications DROP CONSTRAINT IF EXISTS app_notifications_kind_check;
ALTER TABLE app_notifications ADD CONSTRAINT app_notifications_kind_check CHECK (kind IN (
  'new_order',          -- ออเดอร์ออนไลน์ใหม่ (รอลูกค้าชำระเงิน)
  'payment_slip',       -- ลูกค้าแจ้งโอน/ส่งสลิปมาแล้ว รอตรวจ
  'receipt_cancelled',  -- มีคนยกเลิกใบเสร็จ
  'product_return',     -- รับคืน / เปลี่ยนสินค้า
  'new_appointment',    -- นัดหมายใหม่จากหน้าเว็บ
  'member_link',        -- ลูกค้าขอผูก LINE กับสมาชิกเดิม รอร้านยืนยันตัวตน
  'stock_count_edit',   -- พนักงานขอแก้ผลนับของรอบที่ปรับสต็อกแล้ว รอเจ้าของอนุมัติ
  'leave_request'       -- พนักงานขอลา รอเจ้าของอนุมัติ
));
