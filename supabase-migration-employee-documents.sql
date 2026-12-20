-- ================================================================
-- LANDBARK POS — Migration: ไฟล์แนบของพนักงาน (สำเนาบัตรประชาชน / สัญญา / สมุดบัญชี ฯลฯ)
-- รันใน Supabase SQL Editor (รันซ้ำได้)
--
-- เอกสารส่วนตัว — เจ้าของร้านเท่านั้น (RLS is_admin) บัคเก็ตเป็นแบบส่วนตัว
-- อัปโหลด/เปิดไฟล์ผ่าน /api/employee-document (service role หลังเช็คว่าเป็นเจ้าของ)
-- เปิดไฟล์ได้ทีละครั้งด้วยลิงก์ชั่วคราว 5 นาที ไม่มีลิงก์ถาวร
-- ================================================================

CREATE TABLE IF NOT EXISTS employee_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  -- path ในบัคเก็ต employee-documents
  path TEXT NOT NULL,
  -- ชื่อไฟล์เดิมตอนอัปโหลด (ไว้โชว์)
  file_name TEXT NOT NULL,
  -- ประเภทเอกสาร เช่น บัตรประชาชน / สัญญาจ้าง
  label TEXT,
  mime TEXT,
  size INT,
  uploaded_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS employee_documents_emp_idx ON employee_documents(employee_id, created_at);

ALTER TABLE employee_documents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "admin only" ON employee_documents;
CREATE POLICY "admin only" ON employee_documents FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "active staff only" ON employee_documents;
CREATE POLICY "active staff only" ON employee_documents AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());

-- บัคเก็ตส่วนตัว 10MB/ไฟล์ — รูปถูกย่อฝั่งเบราว์เซอร์แล้ว ที่ใหญ่คือ PDF สแกน
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('employee-documents', 'employee-documents', false, 10485760)
ON CONFLICT (id) DO NOTHING;
