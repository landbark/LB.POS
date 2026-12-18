-- ================================================================
-- LANDBARK POS — Migration: ผูกพนักงานกับบัญชีล็อกอินอัตโนมัติด้วยอีเมล
-- (ต่อจาก supabase-migration-employee-login.sql) รันใน Supabase SQL Editor (รันซ้ำได้)
--
-- เจ้าของใส่อีเมลของพนักงานในฟอร์ม → ถ้ามีบัญชีอีเมลนั้นอยู่แล้วผูกทันทีตอนบันทึก
-- ถ้ายังไม่มี ผูกเองตอนพนักงานเปิดหน้า "ลา / เงินเดือนของฉัน" ครั้งแรก
-- เก็บเป็นตัวพิมพ์เล็กเสมอ
-- ================================================================

ALTER TABLE employees ADD COLUMN IF NOT EXISTS login_email TEXT;

ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_login_email_lower;
ALTER TABLE employees ADD CONSTRAINT employees_login_email_lower CHECK (login_email = lower(login_email));

-- อีเมลหนึ่งใช้กับพนักงานได้คนเดียว
CREATE UNIQUE INDEX IF NOT EXISTS employees_login_email_unique ON employees(login_email) WHERE login_email IS NOT NULL;

-- คนที่ผูกไว้แล้ว (RJ, ฟลุค) เติมอีเมลจากบัญชีให้
UPDATE employees e SET login_email = lower(p.email)
FROM profiles p
WHERE e.profile_id = p.id AND e.login_email IS NULL AND p.email IS NOT NULL;
