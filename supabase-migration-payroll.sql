-- ================================================================
-- LANDBARK POS — Migration: เงินเดือนพนักงาน (เฉพาะเจ้าของร้าน)
-- รันใน Supabase SQL Editor (รันซ้ำได้ ไม่พังของเดิม)
--
-- แทนชีต "LB Salary" — โครงเดียวกับชีต: เงินเดือน, เบี้ยขยัน, OT, ทำวันหยุด,
-- วันลา, ประกันสังคม, เบิกล่วงหน้า, สุทธิ
--
-- ทุกตารางอ่าน/เขียนได้เฉพาะ role = 'admin' (มีเลขบัตรประชาชน + ยอดเงินเดือน)
-- แคชเชียร์/หมอเห็นไม่ได้แม้ยิง REST ตรง
-- ================================================================

-- ── พนักงานที่รับเงินเดือน ───────────────────────────────────────────────
-- แยกจาก profiles เพราะไม่ใช่ทุกคนมีบัญชีล็อกอิน (และคนที่ออกไปแล้วต้องยังอยู่ในประวัติ)
CREATE TABLE IF NOT EXISTS employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  national_id TEXT,
  full_name TEXT NOT NULL,
  nickname TEXT,
  base_salary NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (base_salary >= 0),
  -- เบี้ยขยันตั้งต้นตอนสร้างเดือนใหม่ (แก้รายเดือนได้)
  diligence_default NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (diligence_default >= 0),
  -- บาทต่อชั่วโมง OT
  ot_rate NUMERIC(12,2) NOT NULL DEFAULT 50 CHECK (ot_rate >= 0),
  -- บาทต่อวันที่มาทำวันหยุด — NULL = เงินเดือน ÷ 30
  holiday_rate NUMERIC(12,2) CHECK (holiday_rate IS NULL OR holiday_rate >= 0),
  -- หักประกันสังคมไหม + กี่ % ของยอดรวม
  social_security BOOLEAN NOT NULL DEFAULT false,
  social_security_rate NUMERIC(5,2) NOT NULL DEFAULT 5 CHECK (social_security_rate >= 0),
  -- วันลาต่อปี (ชีตเขียนเป็น x/20)
  leave_quota NUMERIC(5,1) NOT NULL DEFAULT 20 CHECK (leave_quota >= 0),
  start_date DATE,
  active BOOLEAN NOT NULL DEFAULT true,
  sort_order INT NOT NULL DEFAULT 0,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── รอบเงินเดือน (เดือนละแถว) ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS payroll_months (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- วันที่ 1 ของเดือนนั้น (ค.ศ.) เช่น 2026-12-01 = ธันวาคม 2569
  period DATE NOT NULL UNIQUE CHECK (EXTRACT(DAY FROM period) = 1),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'paid')),
  paid_at TIMESTAMPTZ,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── แถวของแต่ละคนในเดือนนั้น ───────────────────────────────────────────────
-- เก็บค่าที่ใช้จ่ายจริงเป็นตัวเลขทุกช่อง (ไม่คำนวณจากโปรไฟล์ทีหลัง)
-- ขึ้นเงินเดือนเดือนหน้าแล้ว เดือนเก่าต้องยังเป็นตัวเลขเดิม
CREATE TABLE IF NOT EXISTS payroll_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  month_id UUID NOT NULL REFERENCES payroll_months(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  base_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
  diligence NUMERIC(12,2) NOT NULL DEFAULT 0,
  ot_hours NUMERIC(6,2) NOT NULL DEFAULT 0,
  ot_pay NUMERIC(12,2) NOT NULL DEFAULT 0,
  holiday_days NUMERIC(5,1) NOT NULL DEFAULT 0,
  holiday_pay NUMERIC(12,2) NOT NULL DEFAULT 0,
  -- เงินเพิ่มอื่นๆ (โบนัส ฯลฯ) และหักอื่นๆ (หยุดเกิน/ขาดงาน) — ชีตปี 68 มี "วันหยุดเพิ่ม" ที่หักออกจากรวม
  other_income NUMERIC(12,2) NOT NULL DEFAULT 0,
  other_deduction NUMERIC(12,2) NOT NULL DEFAULT 0,
  -- วันลาของเดือนนี้ (สะสมทั้งปีคำนวณจากผลรวม)
  leave_days NUMERIC(5,1) NOT NULL DEFAULT 0,
  social_security NUMERIC(12,2) NOT NULL DEFAULT 0,
  advance NUMERIC(12,2) NOT NULL DEFAULT 0,
  gross NUMERIC(12,2) GENERATED ALWAYS AS
    (base_salary + diligence + ot_pay + holiday_pay + other_income - other_deduction) STORED,
  net NUMERIC(12,2) GENERATED ALWAYS AS
    (base_salary + diligence + ot_pay + holiday_pay + other_income - other_deduction - social_security - advance) STORED,
  note TEXT,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (month_id, employee_id)
);

CREATE INDEX IF NOT EXISTS payroll_items_employee_idx ON payroll_items(employee_id);

-- ── เบิกล่วงหน้า (รายครั้ง) ───────────────────────────────────────────────
-- ระหว่างเดือนบันทึกทีละครั้ง ตอนทำเงินเดือนระบบรวมยอดของเดือนนั้นให้
CREATE TABLE IF NOT EXISTS salary_advances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  advance_date DATE NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  note TEXT,
  created_by UUID REFERENCES profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS salary_advances_emp_date_idx ON salary_advances(employee_id, advance_date);

-- ── สิทธิ์: เจ้าของร้านเท่านั้น ─────────────────────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['employees', 'payroll_months', 'payroll_items', 'salary_advances']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);

    EXECUTE format('DROP POLICY IF EXISTS "admin only" ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY "admin only" ON public.%I FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin())',
      t
    );

    -- ชั้นเดียวกับตารางอื่น (supabase-migration-rls-active-staff.sql) — ต้องเป็นพนักงานที่อนุมัติแล้ว
    EXECUTE format('DROP POLICY IF EXISTS "active staff only" ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY "active staff only" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (public.is_active_staff()) WITH CHECK (public.is_active_staff())',
      t
    );
  END LOOP;
END $$;
