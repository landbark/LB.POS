-- ภาษี: ผูกเอกสารกับซัพพลายเออร์ของ POS (ตาราง suppliers ตัวเดียวกับที่ใบนำเข้าใช้)
-- vendor เดิมยังเก็บไว้ = ชื่อที่อ่านได้จากหน้าเอกสาร (เช่น ซิลลิค ฟาร์มา ที่ส่งของให้ BI/Elanco)
-- supplier_id = บริษัทที่ใช้นับยอด/จับคู่ใบนำเข้า
alter table public.tax_transactions
  add column if not exists supplier_id uuid references public.suppliers(id) on delete set null;

create index if not exists tax_transactions_supplier_idx on public.tax_transactions (supplier_id);
