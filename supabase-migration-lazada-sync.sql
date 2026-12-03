-- LANDBARK POS — Migration: ตั้งค่าการซิงค์สต็อกขึ้นมาร์เก็ตเพลส (รันซ้ำได้)
--
-- ขายกองเดียวทุกช่องทาง ไม่แบ่งสต็อค — แต่ของบนมาร์เก็ตเพลสขายช้ากว่าที่หน้าร้านตัด
-- ถ้าดันตัวเลขจริงขึ้นไปเป๊ะ ๆ จะเจอ "ขายของที่ไม่มี" เวลาหน้าร้านขายตัวสุดท้ายไปก่อน
-- Lazada ตัดคะแนนร้านหนักเมื่อผู้ขายยกเลิกออเดอร์เพราะของไม่มี จึงกันไว้สองชั้น:
--
--   stock_buffer      กันไว้ให้หน้าร้าน ไม่ดันขึ้นขาย (ดันเท่ากับ สต็อคจริง − buffer)
--   min_stock_to_list ต่ำกว่านี้ให้ขึ้น 0 ไปเลย ไม่ต้องเสี่ยงกับของชิ้นท้าย ๆ

ALTER TABLE marketplace_channels
  ADD COLUMN IF NOT EXISTS stock_buffer INT NOT NULL DEFAULT 2
    CHECK (stock_buffer >= 0),
  ADD COLUMN IF NOT EXISTS min_stock_to_list INT NOT NULL DEFAULT 5
    CHECK (min_stock_to_list >= 0);

-- รอบซิงค์เต็มอ่านลิงก์ทั้งหมดของ channel ทีเดียว — มี index ให้ตรงกับที่ query ใช้
CREATE INDEX IF NOT EXISTS idx_product_marketplace_links_channel
  ON product_marketplace_links(channel_id) WHERE sync_enabled;

-- ครั้งแรกหลัง import ยังไม่เคยดัน ปล่อย NULL ไว้ให้รอบแรกดันทุกตัว
COMMENT ON COLUMN product_marketplace_links.last_synced_stock IS
  'จำนวนที่ดันขึ้นช่องทางนั้นสำเร็จครั้งล่าสุด — ใช้ข้ามตัวที่ไม่เปลี่ยน ไม่ใช่สต็อคจริงใน POS';
