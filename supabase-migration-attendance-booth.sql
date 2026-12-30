-- ================================================================
-- LANDBARK POS — Migration: เพิ่มกะ "ออกบูธ" 6–17 ในระบบเข้างาน
-- รันใน Supabase SQL Editor (รันซ้ำได้) — ดู src/lib/attendance.ts
-- วันออกบูธ (booth_trips.trip_date): คนไปบูธ = booth 6–17 · คนเฝ้าร้าน = full 9–20
-- ================================================================

ALTER TABLE attendance DROP CONSTRAINT IF EXISTS attendance_shift_check;
ALTER TABLE attendance ADD CONSTRAINT attendance_shift_check
  CHECK (shift IN ('morning', 'afternoon', 'full', 'booth'));
