-- ================================================================
-- LANDBARK POS — Migration: พนักงานลาออก / เลิกจ้าง
-- (ต่อจาก supabase-migration-employment-contract.sql) รันใน Supabase SQL Editor (รันซ้ำได้)
--
-- หนึ่งคนมีได้หนึ่งรายการ — ระบบเสนอยอดค่าชดเชย/ค่าบอกกล่าวล่วงหน้า/วันลาคงเหลือ
-- เจ้าของแก้ตัวเลขได้ บันทึกแล้วใช้พิมพ์ใบลาออก/หนังสือเลิกจ้าง
-- employees.end_date = วันสุดท้ายที่ทำงาน (เดือนนั้นยังทำเงินเดือนให้ตามปกติ)
-- ================================================================

ALTER TABLE employees ADD COLUMN IF NOT EXISTS end_date DATE;

CREATE TABLE IF NOT EXISTS employee_separations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL UNIQUE REFERENCES employees(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('resign', 'terminate')),
  notice_date DATE NOT NULL,          -- วันที่ยื่นใบลาออก / วันที่ออกหนังสือเลิกจ้าง
  last_day DATE NOT NULL,             -- วันสุดท้ายที่ทำงาน
  reason TEXT,
  serious_fault BOOLEAN NOT NULL DEFAULT false, -- เลิกจ้างเพราะทำผิดร้ายแรง (ไม่จ่ายค่าชดเชย)
  severance NUMERIC(12,2) NOT NULL DEFAULT 0,
  notice_pay NUMERIC(12,2) NOT NULL DEFAULT 0,
  unused_leave_days NUMERIC(5,1) NOT NULL DEFAULT 0,
  leave_pay NUMERIC(12,2) NOT NULL DEFAULT 0,
  other_pay NUMERIC(12,2) NOT NULL DEFAULT 0,
  note TEXT,
  created_by UUID REFERENCES profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE employee_separations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin only" ON employee_separations;
CREATE POLICY "admin only" ON employee_separations
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "active staff only" ON employee_separations;
CREATE POLICY "active staff only" ON employee_separations AS RESTRICTIVE
  FOR ALL USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
