-- ================================================================
-- LANDBARK POS — Migration: LANDBARK EXPRESS เห็นเฉพาะเจ้าของร้าน + หมอฝังเข็ม
-- รันใน Supabase SQL Editor (รันซ้ำได้) — ต้องรัน home-acu มาก่อน
--
-- เมนูกับหน้า /admin/acu กันไว้ในโค้ดแล้ว (proxy.ts, lib/acu/server.ts)
-- ตรงนี้ปิดสองทางที่พนักงานอ่านตรงจาก Supabase: กระดิ่งแจ้งเตือน และประวัติรักษา
-- หมอฝังเข็มอ่านผ่าน server (service role) จึงไม่กระทบ
-- ================================================================

DROP POLICY IF EXISTS "home_acu owner only" ON public.app_notifications;
CREATE POLICY "home_acu owner only" ON public.app_notifications AS RESTRICTIVE FOR ALL TO authenticated
  USING (kind <> 'home_acu' OR public.is_admin())
  WITH CHECK (kind <> 'home_acu' OR public.is_admin());

DROP POLICY IF EXISTS "home_acu owner only" ON public.visits;
CREATE POLICY "home_acu owner only" ON public.visits AS RESTRICTIVE FOR ALL TO authenticated
  USING (kind <> 'home_acu' OR public.is_admin())
  WITH CHECK (kind <> 'home_acu' OR public.is_admin());
