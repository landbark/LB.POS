-- ================================================================
-- LANDBARK POS — ปิดไม่ให้คนที่ไม่ได้ล็อกอินเรียกฟังก์ชันภายใน
-- รันแล้วบน production 31 ธ.ค. 2026 (รันซ้ำได้)
--
-- Supabase ให้สิทธิ์ anon กับฟังก์ชันใหม่ทุกตัวโดยตรง REVOKE ... FROM PUBLIC อย่างเดียวจึงไม่พอ
-- ต้องสั่ง FROM anon ด้วยเสมอ
-- ================================================================
DO $$
DECLARE f regprocedure;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
      AND p.proname IN ('assign_missing_hn','consume_rate_limit','next_pet_hn','recalc_avg_cost',
        'hn_year_prefix','next_booth_trip_number','next_clinic_doc_number','next_customer_hn',
        'next_order_number','next_return_number','next_transaction_number','next_visit_number',
        'stock_count_is_open','apply_active_staff_policy')
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f);
  END LOOP;
END $$;
