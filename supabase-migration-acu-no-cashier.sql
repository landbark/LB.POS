-- ================================================================
-- LANDBARK POS — Migration: LANDBARK EXPRESS เจ้าของร้าน + หมอ จัดการกันเอง แคชเชียร์ไม่เห็น
-- รันใน Supabase SQL Editor (รันซ้ำได้) — ต้องรัน home-acu มาก่อน
--
-- เมนูกับหน้า /admin/acu กันไว้ในโค้ดแล้ว (proxy.ts, lib/acu/server.ts)
-- ตรงนี้ปิดสองทางที่แคชเชียร์อ่านตรงจาก Supabase: กระดิ่งแจ้งเตือน และประวัติรักษา
-- หมอของร้าน (is_vet) เห็นได้ · หมอฝังเข็มอ่านผ่าน server (service role) จึงไม่กระทบ
-- ================================================================

DROP POLICY IF EXISTS "home_acu owner only" ON public.app_notifications;
DROP POLICY IF EXISTS "home_acu not cashier" ON public.app_notifications;
CREATE POLICY "home_acu not cashier" ON public.app_notifications AS RESTRICTIVE FOR ALL TO authenticated
  USING (kind <> 'home_acu' OR public.is_admin() OR public.is_vet())
  WITH CHECK (kind <> 'home_acu' OR public.is_admin() OR public.is_vet());

DROP POLICY IF EXISTS "home_acu owner only" ON public.visits;
DROP POLICY IF EXISTS "home_acu not cashier" ON public.visits;
CREATE POLICY "home_acu not cashier" ON public.visits AS RESTRICTIVE FOR ALL TO authenticated
  USING (kind <> 'home_acu' OR public.is_admin() OR public.is_vet())
  WITH CHECK (kind <> 'home_acu' OR public.is_admin() OR public.is_vet());
