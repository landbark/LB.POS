-- ================================================================
-- LANDBARK POS — Migration: ฝังเข็มตามบ้าน + role "หมอฝังเข็ม" (acu_vet)
-- รันใน Supabase SQL Editor (รันซ้ำได้) — ดู src/lib/acu/*
--
-- หลักการ
--   1. หมอฝังเข็มเป็น "คนนอก" ที่ล็อกอินเข้าระบบได้ ไม่ใช่พนักงาน
--      is_active_staff() จึงตอบ false ให้ role นี้ → policy "active staff only" ที่มีทุกตาราง
--      ปิดข้อมูลร้านทั้งหมด (ลูกค้า/บิล/สต็อค/ต้นทุน) แม้จะยิง API ของ Supabase ตรง ๆ
--      หมอเข้าถึงงานของตัวเองผ่าน server ของเราเท่านั้น (service role + เช็คสิทธิ์ใน lib/acu)
--   2. เงินค่ารักษาเป็นของหมอ ไม่ใช่ยอดขายร้าน → ไม่แตะตาราง transactions เลย
--      ร้านได้แค่ส่วนแบ่ง (share_amount) สะสมไว้จนกว่าหมอจะโอน (acu_payouts)
-- ================================================================

-- ── 1. role ใหม่ ─────────────────────────────────────────────────────────────
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE profiles ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('admin', 'cashier', 'vet', 'vet_plus', 'acu_vet'));

ALTER TABLE staff_emails DROP CONSTRAINT IF EXISTS staff_emails_role_check;
ALTER TABLE staff_emails ADD CONSTRAINT staff_emails_role_check
  CHECK (role IN ('admin', 'cashier', 'vet', 'vet_plus', 'acu_vet'));

CREATE OR REPLACE FUNCTION public.is_active_staff()
RETURNS boolean
SECURITY DEFINER SET search_path = public
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND active = true AND role <> 'acu_vet'
  );
$$;

-- ── 2. ฟังก์ชัน SECURITY DEFINER ที่ไม่ได้เช็คสิทธิ์ในตัว ─────────────────────────
-- สองตัวนี้ข้าม RLS และเดิมใครที่ล็อกอินได้ก็เรียกได้ (ยอดขายทั้งปี / รวมชื่อโรค)
-- ครอบด้วยฟังก์ชันชื่อเดิมที่เช็คก่อน — ตัวจริงเปลี่ยนชื่อเป็น *_unguarded เนื้อในไม่ถูกแตะ
DO $$
DECLARE f record; call_args text; body text;
BEGIN
  FOR f IN
    SELECT p.oid, p.proname, p.proretset,
           pg_get_function_arguments(p.oid) AS args,
           pg_get_function_identity_arguments(p.oid) AS ident,
           pg_get_function_result(p.oid) AS result
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('vat_sales_by_month', 'merge_diagnoses')
      AND p.prosrc NOT LIKE '%_unguarded(%'
  LOOP
    SELECT COALESCE(string_agg('$' || i, ', ' ORDER BY i), '') INTO call_args
    FROM generate_series(1, (SELECT pronargs FROM pg_proc WHERE oid = f.oid)) AS i;

    -- เคยครอบไว้แล้วแต่มี migration อื่นมาสร้างตัวจริงทับ → ทิ้งตัวเก่า ใช้ตัวใหม่
    EXECUTE format('DROP FUNCTION IF EXISTS public.%I(%s)', f.proname || '_unguarded', f.ident);
    EXECUTE format('ALTER FUNCTION public.%I(%s) RENAME TO %I', f.proname, f.ident, f.proname || '_unguarded');

    body := CASE
      WHEN f.proretset THEN format('RETURN QUERY SELECT * FROM public.%I(%s);', f.proname || '_unguarded', call_args)
      WHEN f.result = 'void' THEN format('PERFORM public.%I(%s);', f.proname || '_unguarded', call_args)
      ELSE format('RETURN public.%I(%s);', f.proname || '_unguarded', call_args)
    END;

    EXECUTE format(
      'CREATE FUNCTION public.%I(%s) RETURNS %s LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS %L',
      f.proname, f.args, f.result,
      'BEGIN IF NOT public.is_active_staff() AND COALESCE(auth.role(), '''') <> ''service_role'' THEN '
      || 'RAISE EXCEPTION ''ไม่มีสิทธิ์ใช้งานส่วนนี้''; END IF; ' || body || ' END');

    EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', f.proname || '_unguarded', f.ident);
    EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon', f.proname, f.ident);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO authenticated, service_role', f.proname, f.ident);
  END LOOP;
END $$;

-- ── 3. ตาราง ─────────────────────────────────────────────────────────────────
-- ข้อมูลหมอ + ราคา + บัญชีรับเงิน (บัญชีและใบ certificate ต้องให้เจ้าของร้านอนุมัติก่อนรับงาน)
CREATE TABLE IF NOT EXISTS acu_vets (
  user_id UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  display_name TEXT,
  phone TEXT,
  license_no TEXT,
  photo_path TEXT,
  accepting BOOLEAN NOT NULL DEFAULT false,
  fee NUMERIC(10,2) NOT NULL DEFAULT 2000 CHECK (fee BETWEEN 2000 AND 100000),
  travel_mode TEXT NOT NULL DEFAULT 'distance' CHECK (travel_mode IN ('distance', 'fixed')),
  travel_fixed_fee NUMERIC(10,2) CHECK (travel_fixed_fee BETWEEN 500 AND 100000),
  share_pct NUMERIC(5,2) NOT NULL DEFAULT 15 CHECK (share_pct BETWEEN 0 AND 100),
  bank_name TEXT,
  bank_account_no TEXT,
  bank_account_name TEXT,
  bank_doc_path TEXT,
  bank_status TEXT NOT NULL DEFAULT 'none' CHECK (bank_status IN ('none', 'pending', 'approved', 'rejected')),
  bank_note TEXT,
  cert_doc_path TEXT,
  cert_status TEXT NOT NULL DEFAULT 'none' CHECK (cert_status IN ('none', 'pending', 'approved', 'rejected')),
  cert_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (travel_mode = 'distance' OR travel_fixed_fee IS NOT NULL)
);

-- เจ้าของสัตว์ที่หมอคนนี้ดูแล — หมอเห็นเฉพาะคนในนี้ ไม่ใช่ลูกค้าทั้งร้าน
CREATE TABLE IF NOT EXISTS acu_vet_customers (
  vet_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (vet_id, customer_id)
);

-- เวชระเบียนใช้ตาราง visits เดิม (ประวัติสัตว์จะได้อยู่ที่เดียว) แค่ติดป้ายว่าเป็นงานตามบ้าน
-- หน้าตรวจรักษา/คิวเก็บเงินของร้านกรอง home_acu ออก เพราะเงินไม่ได้เข้าร้าน
ALTER TABLE visits ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'clinic';
ALTER TABLE visits DROP CONSTRAINT IF EXISTS visits_kind_check;
ALTER TABLE visits ADD CONSTRAINT visits_kind_check CHECK (kind IN ('clinic', 'home_acu'));

CREATE TABLE IF NOT EXISTS visit_acupuncture (
  visit_id UUID PRIMARY KEY REFERENCES visits(id) ON DELETE CASCADE,
  tongue TEXT,
  pulse TEXT,
  pattern TEXT,
  constitution TEXT CHECK (constitution IN ('wood', 'fire', 'earth', 'metal', 'water')),
  -- [{code, side: 'L'|'R'|'B'|null, tech: 'DN'|'EA'|'AQ'|'MX'|'LS', note}]
  points JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(points) = 'array'),
  needle_count INT CHECK (needle_count BETWEEN 0 AND 500),
  duration_min INT CHECK (duration_min BETWEEN 0 AND 600),
  ea_setting TEXT,
  aqua_solution TEXT,
  pain_before INT CHECK (pain_before BETWEEN 0 AND 10),
  pain_after INT CHECK (pain_after BETWEEN 0 AND 10),
  response TEXT,
  next_plan TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS acu_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_number TEXT NOT NULL UNIQUE,
  -- ลิงก์ของลูกค้า /acu/<token> — ใครมีลิงก์ก็เปิดได้ จึงต้องเดาไม่ได้
  public_token TEXT NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  pet_id UUID NOT NULL REFERENCES pets(id) ON DELETE RESTRICT,
  vet_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  visit_id UUID UNIQUE REFERENCES visits(id) ON DELETE SET NULL,
  scheduled_at TIMESTAMPTZ NOT NULL,
  address TEXT,
  map_url TEXT,
  symptoms TEXT,

  -- offered รอหมอตอบ → accepted รอมัดจำ → confirmed พร้อมไป → done เก็บเงินครบ
  status TEXT NOT NULL DEFAULT 'offered'
    CHECK (status IN ('offered', 'accepted', 'confirmed', 'done', 'declined', 'cancelled')),
  status_note TEXT,

  treatment_fee NUMERIC(10,2) NOT NULL CHECK (treatment_fee >= 2000),
  travel_fee NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (travel_fee >= 0),
  distance_km NUMERIC(6,1) CHECK (distance_km >= 0),
  total NUMERIC(10,2) GENERATED ALWAYS AS (treatment_fee + travel_fee) STORED,

  deposit_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0),
  deposit_slip_path TEXT,
  deposit_submitted_at TIMESTAMPTZ,
  deposit_received_at TIMESTAMPTZ,
  deposit_note TEXT,

  -- ยอดที่เก็บวันงาน (= total หักมัดจำที่ได้รับแล้ว)
  final_method TEXT CHECK (final_method IN ('transfer', 'cash')),
  final_amount NUMERIC(10,2) CHECK (final_amount >= 0),
  done_at TIMESTAMPTZ,

  -- ล็อก % ตอนเปิดงาน — เปลี่ยน % ของหมอทีหลังไม่กระทบงานเก่า, คิดจากค่ารักษาไม่รวมค่าเดินทาง
  share_pct NUMERIC(5,2) NOT NULL CHECK (share_pct BETWEEN 0 AND 100),
  share_amount NUMERIC(10,2) GENERATED ALWAYS AS (round(treatment_fee * share_pct / 100, 2)) STORED,

  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (deposit_amount <= treatment_fee + travel_fee),
  CHECK (status <> 'done' OR (done_at IS NOT NULL AND final_amount IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS acu_cases_vet_idx ON acu_cases(vet_id, scheduled_at DESC);
CREATE INDEX IF NOT EXISTS acu_cases_status_idx ON acu_cases(status);
CREATE INDEX IF NOT EXISTS acu_cases_pet_idx ON acu_cases(pet_id);
CREATE INDEX IF NOT EXISTS acu_cases_customer_idx ON acu_cases(customer_id);

-- หมอโอนส่วนแบ่งเข้าร้าน — หักยอดสะสมเมื่อเจ้าของกดยืนยันว่าเงินเข้าแล้วเท่านั้น
CREATE TABLE IF NOT EXISTS acu_payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vet_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  slip_path TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
  reject_reason TEXT,
  reviewed_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS acu_payouts_vet_idx ON acu_payouts(vet_id, created_at DESC);

-- ── 4. สิทธิ์ตาราง ────────────────────────────────────────────────────────────
-- เปิด RLS โดยไม่มี policy อนุญาตใครเลย = ผ่าน server ของเราได้ทางเดียว
-- (ใส่ "active staff only" ไว้ด้วยตามกติกาของโปรเจกต์ เผื่อวันหน้ามีคนเพิ่ม policy อนุญาต)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['acu_vets', 'acu_vet_customers', 'visit_acupuncture', 'acu_cases', 'acu_payouts'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "active staff only" ON public.%I', t);
    EXECUTE format('CREATE POLICY "active staff only" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated '
      || 'USING (public.is_active_staff()) WITH CHECK (public.is_active_staff())', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- ── 5. เลขที่งาน ACU + วันเดือนปี ค.ศ. + ลำดับ 4 หลัก ──────────────────────────
CREATE OR REPLACE FUNCTION public.next_acu_case_number()
RETURNS text
SECURITY DEFINER SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE prefix text := 'ACU' || to_char(now() AT TIME ZONE 'Asia/Bangkok', 'DDMMYYYY'); seq int;
BEGIN
  SELECT COALESCE(MAX(SUBSTRING(case_number FROM 12)::int), 0) + 1 INTO seq
  FROM acu_cases WHERE case_number LIKE prefix || '%';
  RETURN prefix || LPAD(seq::text, 4, '0');
END;
$$;
REVOKE ALL ON FUNCTION public.next_acu_case_number() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_acu_case_number() TO service_role;

-- ── 6. "รวมข้อมูลซ้ำ" ต้องพางานฝังเข็มตามไปด้วย ─────────────────────────────────
-- merge_customers / merge_pets ย้ายตามรายชื่อตารางในตัวมันเอง ซึ่งไม่รู้จักตารางใหม่
-- ทั้งสองตัวเขียน merge_log ก่อนลบใบซ้ำเสมอ → ย้ายตรงจังหวะนั้น
CREATE OR REPLACE FUNCTION public.acu_follow_merge()
RETURNS trigger
SECURITY DEFINER SET search_path = public
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind = 'customer' THEN
    UPDATE acu_cases SET customer_id = NEW.kept_id WHERE customer_id = NEW.merged_id;
    INSERT INTO acu_vet_customers (vet_id, customer_id)
      SELECT vet_id, NEW.kept_id FROM acu_vet_customers WHERE customer_id = NEW.merged_id
      ON CONFLICT DO NOTHING;
  ELSIF NEW.kind = 'pet' THEN
    UPDATE acu_cases SET pet_id = NEW.kept_id WHERE pet_id = NEW.merged_id;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.acu_follow_merge() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_acu_follow_merge ON merge_log;
CREATE TRIGGER trg_acu_follow_merge AFTER INSERT ON merge_log
  FOR EACH ROW EXECUTE FUNCTION public.acu_follow_merge();

-- ── 7. ที่เก็บไฟล์ส่วนตัว (book bank / certificate / สลิป / รูปหมอ) ──────────────
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('acu-docs', 'acu-docs', false, 10485760)
ON CONFLICT (id) DO NOTHING;

-- ── 8. ยอดรวมรายเดือน + ยอดที่โอนแล้ว (บวกใน DB ไม่ต้องลากทุกงานมาบวกที่เว็บ) ────────
CREATE OR REPLACE FUNCTION public.acu_monthly()
RETURNS TABLE (vet_id uuid, month text, jobs bigint, treatment numeric, travel numeric, share numeric)
SECURITY DEFINER SET search_path = public
LANGUAGE sql STABLE AS $$
  SELECT c.vet_id, to_char(c.done_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM'),
         COUNT(*), SUM(c.treatment_fee), SUM(c.travel_fee), SUM(c.share_amount)
  FROM acu_cases c WHERE c.status = 'done' GROUP BY 1, 2;
$$;
CREATE OR REPLACE FUNCTION public.acu_paid()
RETURNS TABLE (vet_id uuid, confirmed numeric, pending numeric)
SECURITY DEFINER SET search_path = public
LANGUAGE sql STABLE AS $$
  SELECT p.vet_id,
         COALESCE(SUM(p.amount) FILTER (WHERE p.status = 'confirmed'), 0),
         COALESCE(SUM(p.amount) FILTER (WHERE p.status = 'pending'), 0)
  FROM acu_payouts p GROUP BY 1;
$$;
REVOKE ALL ON FUNCTION public.acu_monthly(), public.acu_paid() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acu_monthly(), public.acu_paid() TO service_role;

-- ── 9. กระดิ่งแจ้งเตือนในร้าน เพิ่มเรื่องฝังเข็มตามบ้าน ────────────────────────────
ALTER TABLE app_notifications DROP CONSTRAINT IF EXISTS app_notifications_kind_check;
ALTER TABLE app_notifications ADD CONSTRAINT app_notifications_kind_check CHECK (kind IN (
  'new_order', 'payment_slip', 'receipt_cancelled', 'product_return', 'new_appointment',
  'member_link', 'stock_count_edit', 'leave_request',
  'home_acu'            -- หมอตอบรับ/ไม่รับงาน, ส่งเอกสาร, แจ้งโอนส่วนแบ่ง
));

NOTIFY pgrst, 'reload schema';
