-- ================================================================
-- LANDBARK POS — Migration: ใบสัญญาจ้าง + สิทธิ์ลาปีแรก
-- (ต่อจาก supabase-migration-employee-email.sql) รันใน Supabase SQL Editor (รันซ้ำได้)
--
-- leave_types.first_year_days = สิทธิ์ในปีแรกของการทำงาน (เริ่มงาน → ก่อนครบรอบ 1 ปี)
--   ว่าง = เท่ากับ days_per_year
-- ตามเงื่อนไขสัญญาจ้าง: ปีแรก ลาป่วย 30 · ลากิจ 5 · ยังไม่มีลาพักร้อน
-- ================================================================

ALTER TABLE leave_types ADD COLUMN IF NOT EXISTS first_year_days NUMERIC(5,1)
  CHECK (first_year_days IS NULL OR first_year_days >= 0);

-- ลาพักผ่อน/ลาพักร้อน: ปีแรกยังไม่มีสิทธิ์ (ลาป่วย 30 · ลากิจ 5 เจ้าของตั้งไว้แล้ว)
UPDATE leave_types SET first_year_days = 0 WHERE name LIKE 'ลาพัก%' AND first_year_days IS NULL;

-- ข้อมูลที่ขึ้นในสัญญา
ALTER TABLE employees ADD COLUMN IF NOT EXISTS position TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS address TEXT;
