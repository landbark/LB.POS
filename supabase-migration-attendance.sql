-- ================================================================
-- LANDBARK POS — Migration: พนักงานกดเข้างาน/ออกงานด้วย GPS มือถือ
-- รันใน Supabase SQL Editor (รันซ้ำได้) — ดู src/lib/attendance.ts
--
-- พนักงานกดผ่าน /api/attendance (service role) จากหน้า "ของฉัน" ด้วยบัญชีของตัวเอง
-- server เป็นคนคิดระยะจากร้านและตัดสินว่าให้กดได้ไหม ไม่เชื่อตัวเลขจากเบราว์เซอร์
-- ตาราง attendance อ่าน/แก้ได้เฉพาะเจ้าของ (แก้เวลาให้ตอนลืมกด)
-- ================================================================

-- ใครต้องกดเข้างาน (ขาว = ไม่ต้อง)
ALTER TABLE employees ADD COLUMN IF NOT EXISTS track_attendance BOOLEAN NOT NULL DEFAULT false;
UPDATE employees SET track_attendance = true WHERE nickname IN ('RJ', 'Fluke') AND track_attendance = false;

-- พิกัดร้าน + รัศมีที่ให้กดได้ (เมตร) — เจ้าของกด "ใช้ตำแหน่งนี้" ตอนยืนอยู่ในร้าน
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS shop_lat DOUBLE PRECISION;
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS shop_lng DOUBLE PRECISION;
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS attendance_radius_m INT NOT NULL DEFAULT 150;

CREATE TABLE IF NOT EXISTS attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  work_date DATE NOT NULL,
  -- morning 9–17 · afternoon 12–20 · full 9–20 (วันที่อีกคนหยุด)
  shift TEXT NOT NULL DEFAULT 'full' CHECK (shift IN ('morning', 'afternoon', 'full')),
  clock_in_at TIMESTAMPTZ,
  clock_in_lat DOUBLE PRECISION,
  clock_in_lng DOUBLE PRECISION,
  clock_in_accuracy REAL,
  clock_in_distance REAL,
  clock_out_at TIMESTAMPTZ,
  clock_out_lat DOUBLE PRECISION,
  clock_out_lng DOUBLE PRECISION,
  clock_out_accuracy REAL,
  clock_out_distance REAL,
  note TEXT,
  -- เจ้าของตรวจแล้ว ไม่นับสาย/ไม่ติดธง — แถวที่ไม่มีเวลาเข้างาน = วันหยุดแลกกัน/ไม่ต้องมา
  excused BOOLEAN NOT NULL DEFAULT false,
  -- เจ้าของแก้/เพิ่มให้ — เก็บไว้ว่าตัวเลขไม่ได้มาจากการกดจริง
  edited_by UUID REFERENCES profiles(id),
  edited_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (employee_id, work_date)
);

CREATE INDEX IF NOT EXISTS attendance_date_idx ON attendance(work_date);

ALTER TABLE attendance ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "admin only" ON attendance;
CREATE POLICY "admin only" ON attendance FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "active staff only" ON attendance;
CREATE POLICY "active staff only" ON attendance AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
