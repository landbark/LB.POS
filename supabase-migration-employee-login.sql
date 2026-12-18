-- ================================================================
-- LANDBARK POS — Migration: ผูกพนักงาน (เงินเดือน) กับบัญชีล็อกอินของคนนั้น
-- (ต่อจาก supabase-migration-leave-requests.sql) รันใน Supabase SQL Editor (รันซ้ำได้)
--
-- พนักงานล็อกอินด้วยบัญชีตัวเอง → ขอลา + ดูสลิปเงินเดือนของตัวเองได้ ไม่ต้องเลือกชื่อ
-- บัญชีที่ใช้ร่วมกัน (Cashier) ไม่ผูกกับใคร
-- ตาราง employees ยังเป็นเจ้าของเท่านั้น — พนักงานเห็นข้อมูลตัวเองผ่าน /api/leave-requests
-- ================================================================

ALTER TABLE employees
  ADD COLUMN IF NOT EXISTS profile_id UUID REFERENCES profiles(id) ON DELETE SET NULL;

-- บัญชีหนึ่งผูกได้กับพนักงานคนเดียว ไม่งั้นจะเห็นสลิปของคนอื่น
CREATE UNIQUE INDEX IF NOT EXISTS employees_profile_unique ON employees(profile_id) WHERE profile_id IS NOT NULL;

-- ผูกให้เลยสำหรับคนที่มีบัญชีชื่อตรงกัน (เจ้าของเปลี่ยนได้ในแท็บพนักงาน)
UPDATE employees e SET profile_id = p.id
FROM profiles p
WHERE e.profile_id IS NULL
  AND p.active
  AND NOT EXISTS (SELECT 1 FROM employees x WHERE x.profile_id = p.id)
  AND ((e.nickname = 'RJ' AND p.name = 'RJ') OR (e.nickname = 'ฟลุค' AND p.name = 'Fluke'));
