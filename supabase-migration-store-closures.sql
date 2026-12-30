-- ================================================================
-- LANDBARK POS — Migration: วันปิดร้าน (ปีใหม่ / สงกรานต์ / ปิดพิเศษ)
-- รันใน Supabase SQL Editor (รันซ้ำได้) — ดู src/lib/attendance.ts
--
-- ตั้งที่ เงินเดือน > เวลาเข้างาน — วันในช่วงนี้ไม่ต้องกดเข้างาน ไม่ติดธงว่าไม่มีบันทึก
-- อ่าน/แก้ได้เฉพาะเจ้าของ (หน้า "ของฉัน" อ่านผ่าน /api/attendance ที่ใช้ service role)
-- ================================================================

CREATE TABLE IF NOT EXISTS store_closures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL, -- รวมวันนี้ด้วย (ปิดวันเดียว = เท่ากับ start_date)
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);

ALTER TABLE store_closures ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "admin only" ON store_closures;
CREATE POLICY "admin only" ON store_closures FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "active staff only" ON store_closures;
CREATE POLICY "active staff only" ON store_closures AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
