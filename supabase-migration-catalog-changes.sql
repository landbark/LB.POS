-- ================================================================
-- LANDBARK POS — Migration: จดว่าสินค้าตัวไหนถูกแก้ (ลด egress)
-- รันใน Supabase SQL Editor (รันซ้ำได้) — ดู src/lib/catalog.ts
--
-- หน้าขาย/สินค้า/ตรวจรักษา/ร้านออนไลน์เคยดึงสินค้าทั้งร้าน (~2 MB) ทุกครั้งที่เปิดหรือปิดบิล
-- จนเกือบเต็มโควตา egress 5 GB/เดือน ตอนนี้เก็บสำเนาไว้ฝั่ง Cloudflare แล้วดึงเฉพาะตัวที่ถูกแก้
--
-- ไม่นับ avg_cost (ระบบคิดใหม่เองทุกครั้งที่สต็อกขยับ = ทุกบิล) และไม่นับสต็อก ซึ่งดึงสดเสมอ
-- กู้ฐานข้อมูลจาก backup เมื่อไหร่ ให้รัน: UPDATE catalog_stamp SET epoch = gen_random_uuid();
-- ================================================================

BEGIN;

-- แถวเดียว: seq = เลขการแก้ล่าสุด · epoch เปลี่ยน = ทิ้งสำเนาทั้งก้อน (แก้หมวดหมู่กระทบสินค้าหลายตัว)
CREATE TABLE IF NOT EXISTS catalog_stamp (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  epoch UUID NOT NULL DEFAULT gen_random_uuid(),
  seq BIGINT NOT NULL DEFAULT 0
);
INSERT INTO catalog_stamp (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ไม่ผูก FK กับ products เพราะต้องจำตัวที่ถูกลบด้วย
CREATE TABLE IF NOT EXISTS catalog_changes (
  product_id UUID PRIMARY KEY,
  seq BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS catalog_changes_seq_idx ON catalog_changes (seq);

ALTER TABLE catalog_stamp ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_changes ENABLE ROW LEVEL SECURITY; -- อ่านผ่าน service role เท่านั้น ไม่มี policy อนุญาต
DROP POLICY IF EXISTS "staff read" ON catalog_stamp;
CREATE POLICY "staff read" ON catalog_stamp FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "active staff only" ON catalog_stamp;
CREATE POLICY "active staff only" ON catalog_stamp AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
DROP POLICY IF EXISTS "active staff only" ON catalog_changes;
CREATE POLICY "active staff only" ON catalog_changes AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());

-- UPDATE แถวเดียวกันล็อกคิวให้จนจบ transaction เลข seq จึงเรียงตามลำดับที่บันทึกจริง ไม่มีตัวไหนหลุด
-- SECURITY DEFINER เพราะพนักงานที่แก้สินค้าไม่มีสิทธิ์เขียนสองตารางนี้ตรงๆ
CREATE OR REPLACE FUNCTION public.log_catalog_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_old JSONB := CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END;
  v_new JSONB := CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END;
  v_col TEXT := CASE WHEN TG_TABLE_NAME = 'products' THEN 'id' ELSE 'product_id' END;
  v_seq BIGINT;
BEGIN
  IF (v_old - 'avg_cost') IS NOT DISTINCT FROM (v_new - 'avg_cost') THEN RETURN NULL; END IF;

  UPDATE catalog_stamp SET seq = seq + 1 WHERE id = 1 RETURNING seq INTO v_seq;
  INSERT INTO catalog_changes (product_id, seq)
  SELECT DISTINCT x::uuid, v_seq
  FROM unnest(ARRAY[v_old ->> v_col, v_new ->> v_col]) AS x
  WHERE x IS NOT NULL
  ON CONFLICT (product_id) DO UPDATE SET seq = EXCLUDED.seq;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.reset_catalog_epoch()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE catalog_stamp SET epoch = gen_random_uuid() WHERE id = 1;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.log_catalog_change() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reset_catalog_epoch() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_catalog_change ON products;
CREATE TRIGGER trg_catalog_change AFTER INSERT OR UPDATE OR DELETE ON products
  FOR EACH ROW EXECUTE FUNCTION public.log_catalog_change();

DROP TRIGGER IF EXISTS trg_catalog_change ON product_units;
CREATE TRIGGER trg_catalog_change AFTER INSERT OR UPDATE OR DELETE ON product_units
  FOR EACH ROW EXECUTE FUNCTION public.log_catalog_change();

DROP TRIGGER IF EXISTS trg_catalog_epoch ON categories;
CREATE TRIGGER trg_catalog_epoch AFTER INSERT OR UPDATE OR DELETE ON categories
  FOR EACH STATEMENT EXECUTE FUNCTION public.reset_catalog_epoch();

-- ลองจริงก่อนบันทึก: ถ้า trigger ผิดพลาดจะ error ตรงนี้แล้วยกเลิกทั้งไฟล์ ของเดิมไม่ถูกแตะ
-- (การแก้สินค้าที่ใช้ลองถูกย้อนกลับในตัวเสมอ)
DO $$
DECLARE
  v_id UUID; v_unit UUID; v_before BIGINT; v_after BIGINT; v_epoch UUID; v_ok BOOLEAN := false;
BEGIN
  SELECT id INTO v_id FROM products WHERE active LIMIT 1;
  SELECT id INTO v_unit FROM product_units LIMIT 1;
  SELECT seq, epoch INTO v_before, v_epoch FROM catalog_stamp WHERE id = 1;
  BEGIN
    UPDATE products SET avg_cost = COALESCE(avg_cost, 0) + 1 WHERE id = v_id;
    SELECT seq INTO v_after FROM catalog_stamp WHERE id = 1;
    IF v_after <> v_before THEN RAISE EXCEPTION 'avg_cost ไม่ควรทำให้ seq ขยับ'; END IF;

    UPDATE products SET price = price + 1 WHERE id = v_id;
    SELECT seq INTO v_after FROM catalog_stamp WHERE id = 1;
    IF v_after <> v_before + 1 OR NOT EXISTS (SELECT 1 FROM catalog_changes WHERE product_id = v_id AND seq = v_after)
      THEN RAISE EXCEPTION 'แก้ราคาแล้วไม่ถูกจด'; END IF;

    IF v_unit IS NOT NULL THEN
      UPDATE product_units SET sort_order = COALESCE(sort_order, 0) + 1 WHERE id = v_unit;
      SELECT seq INTO v_after FROM catalog_stamp WHERE id = 1;
      IF v_after <> v_before + 2 THEN RAISE EXCEPTION 'แก้หน่วยขายแล้วไม่ถูกจด'; END IF;
    END IF;

    UPDATE categories SET name = name;
    IF (SELECT epoch FROM catalog_stamp WHERE id = 1) = v_epoch THEN RAISE EXCEPTION 'แก้หมวดแล้ว epoch ไม่เปลี่ยน'; END IF;

    v_ok := true;
    RAISE EXCEPTION USING ERRCODE = 'ZZ999', MESSAGE = 'undo';
  EXCEPTION WHEN SQLSTATE 'ZZ999' THEN NULL; -- ย้อนการแก้ที่ใช้ลองทั้งหมด
  END;
  IF NOT v_ok THEN RAISE EXCEPTION 'ทดสอบ trigger ไม่ผ่าน'; END IF;
END $$;

COMMIT;

SELECT 'พร้อมใช้งาน' AS result, epoch, seq FROM catalog_stamp;
