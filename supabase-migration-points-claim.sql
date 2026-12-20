-- ลูกค้าสแกน QR รับแต้มเอง (จอสอง / ใบเสร็จ) — ดู src/lib/pointsClaim.ts
-- เวลาที่ลูกค้าผูกบิลกับบัญชีตัวเอง · NULL = ผูกตอนขาย หรือยังไม่มีใครรับ
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS points_claimed_at TIMESTAMPTZ;
