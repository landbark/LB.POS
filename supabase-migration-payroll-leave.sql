-- ================================================================
-- LANDBARK POS — Migration: ประเภทวันลา + บันทึกการลา (ต่อจาก supabase-migration-payroll.sql)
-- รันใน Supabase SQL Editor (รันซ้ำได้ ไม่พังของเดิม)
--
-- เจ้าของตั้งเองว่ามีวันลาอะไรบ้าง ปีละกี่วัน
-- รอบปีของวันลานับจากวันเริ่มงานของแต่ละคน (ครบรอบเริ่มงาน = รีเซต) ไม่มีวันเริ่มงาน = นับตามปีปฏิทิน
-- ================================================================

CREATE TABLE IF NOT EXISTS leave_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  days_per_year NUMERIC(5,1) NOT NULL DEFAULT 0 CHECK (days_per_year >= 0),
  sort_order INT NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- บันทึกการลาทีละครั้ง (ลาหลายวันติดกัน = วันที่เริ่ม + จำนวนวัน, ลาครึ่งวัน = 0.5)
CREATE TABLE IF NOT EXISTS leave_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  leave_type_id UUID NOT NULL REFERENCES leave_types(id) ON DELETE RESTRICT,
  leave_date DATE NOT NULL,
  days NUMERIC(4,1) NOT NULL DEFAULT 1 CHECK (days > 0),
  note TEXT,
  created_by UUID REFERENCES profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS leave_records_emp_date_idx ON leave_records(employee_id, leave_date);

-- ค่าตั้งต้นตามขั้นต่ำกฎหมายแรงงาน — เจ้าของแก้/ลบ/เพิ่มได้ในหน้าเงินเดือน แท็บ "วันลา"
INSERT INTO leave_types (name, days_per_year, sort_order)
SELECT * FROM (VALUES ('ลาป่วย', 30, 0), ('ลากิจ', 3, 1), ('ลาพักร้อน', 6, 2)) AS v(name, days, sort)
WHERE NOT EXISTS (SELECT 1 FROM leave_types);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['leave_types', 'leave_records']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "admin only" ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY "admin only" ON public.%I FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin())',
      t
    );
    EXECUTE format('DROP POLICY IF EXISTS "active staff only" ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY "active staff only" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (public.is_active_staff()) WITH CHECK (public.is_active_staff())',
      t
    );
  END LOOP;
END $$;
