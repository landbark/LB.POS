-- ================================================================
-- LANDBARK POS — Migration: วันหยุดประจำสัปดาห์ + อัตรา OT ตามกฎหมาย + เงินออกบูธ
-- (ต่อจาก supabase-migration-payroll.sql) รันใน Supabase SQL Editor (รันซ้ำได้)
--
-- อัตราตาม พ.ร.บ.คุ้มครองแรงงาน (พนักงานรายเดือน) ค่าจ้างต่อชั่วโมง = เงินเดือน ÷ 30 ÷ 8
--   OT วันทำงานปกติ 1.5 เท่า · ทำงานวันหยุด (เวลาปกติ) +1 เท่า = เงินเดือน ÷ 30 ต่อวัน · OT ในวันหยุด 3 เท่า
-- ช่องอัตราของพนักงานเว้นว่าง (NULL) = คิดตามสูตรนี้อัตโนมัติ ใส่ตัวเลข = ใช้ตัวเลขนั้นแทน
-- ================================================================

ALTER TABLE employees ADD COLUMN IF NOT EXISTS days_off SMALLINT[] NOT NULL DEFAULT '{}'; -- 0 = อาทิตย์ … 6 = เสาร์
ALTER TABLE employees ADD COLUMN IF NOT EXISTS booth_staff BOOLEAN NOT NULL DEFAULT false; -- ไปออกบูธด้วย

DO $$
BEGIN
  -- ทำครั้งเดียวตอนเพิ่มคอลัมน์นี้ (รันซ้ำจะไม่ล้างอัตราที่เจ้าของตั้งเองทีหลัง)
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'employees' AND column_name = 'holiday_ot_rate'
  ) THEN
    ALTER TABLE employees ADD COLUMN holiday_ot_rate NUMERIC(12,2) CHECK (holiday_ot_rate IS NULL OR holiday_ot_rate >= 0);
    ALTER TABLE employees ALTER COLUMN ot_rate DROP NOT NULL;
    ALTER TABLE employees ALTER COLUMN ot_rate DROP DEFAULT;
    -- เดิมเหมา OT 50 บาท/ชม. ทุกคน → เปลี่ยนเป็นตามกฎหมาย (เงินเดือนเดือนเก่าเก็บตัวเลขที่จ่ายจริงไว้ ไม่เปลี่ยน)
    UPDATE employees SET ot_rate = NULL;
    -- ปกติออกบูธสองคน = พนักงานหน้าร้าน
    UPDATE employees SET booth_staff = true WHERE nickname IN ('RJ', 'ฟลุค') AND active;
  END IF;
END $$;

ALTER TABLE payroll_items ADD COLUMN IF NOT EXISTS holiday_ot_hours NUMERIC(6,2) NOT NULL DEFAULT 0;
ALTER TABLE payroll_items ADD COLUMN IF NOT EXISTS holiday_ot_pay NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE payroll_items ADD COLUMN IF NOT EXISTS booth_days NUMERIC(4,1) NOT NULL DEFAULT 0;
ALTER TABLE payroll_items ADD COLUMN IF NOT EXISTS booth_pay NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE payroll_items ADD COLUMN IF NOT EXISTS booth_detail TEXT;

-- รวม/สุทธิ ต้องนับ OT วันหยุด + เงินออกบูธด้วย — generated column แก้สูตรตรงๆ ไม่ได้ ต้องสร้างใหม่
-- (ค่าคำนวณจากช่องอื่นทั้งหมด ไม่มีข้อมูลหาย) สูตรต้องตรงกับ grossOf/netOf ใน src/lib/payroll.ts
ALTER TABLE payroll_items DROP COLUMN IF EXISTS net;
ALTER TABLE payroll_items DROP COLUMN IF EXISTS gross;
ALTER TABLE payroll_items ADD COLUMN gross NUMERIC(12,2) GENERATED ALWAYS AS
  (base_salary + diligence + ot_pay + holiday_pay + holiday_ot_pay + booth_pay + other_income - other_deduction) STORED;
ALTER TABLE payroll_items ADD COLUMN net NUMERIC(12,2) GENERATED ALWAYS AS
  (base_salary + diligence + ot_pay + holiday_pay + holiday_ot_pay + booth_pay + other_income - other_deduction
   - social_security - advance) STORED;
