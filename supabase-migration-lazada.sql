-- Lazada: เก็บวันหมดอายุของ refresh_token ด้วย
-- access_token อายุ 10 วัน (ต่ออายุเองได้), refresh_token อายุ 50 วัน — หมดแล้วต้องให้เจ้าของร้านกดอนุญาตใหม่
-- จึงต้องรู้วันหมดอายุเพื่อเตือนล่วงหน้า
ALTER TABLE marketplace_channels
  ADD COLUMN IF NOT EXISTS refresh_expires_at TIMESTAMPTZ;
