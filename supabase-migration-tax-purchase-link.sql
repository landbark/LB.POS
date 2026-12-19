-- ภาษี: ผูกเอกสารกับใบนำเข้า (purchases) + ชนิดเอกสาร เพื่อดูว่าใบนำเข้าแต่ละใบได้ใบกำกับภาษี/ใบเสร็จครบหรือยัง
-- ใบนำเข้า 1 ใบมีเอกสารได้หลายใบ (เช่น 1 PO ส่งของ 3 บิล หรือใบกำกับมาก่อน ใบเสร็จตามมาทีหลัง)

alter table public.tax_transactions
  add column if not exists purchase_id uuid references public.purchases(id) on delete set null;
create index if not exists tax_transactions_purchase_idx on public.tax_transactions (purchase_id);

-- ชนิดเอกสารที่ระบุบนหน้าเอกสาร (ฟอร์มรวมมีได้หลายชนิด) — AI ใส่ให้ แก้เองได้
alter table public.tax_transactions
  add column if not exists document_types text[] not null default '{}';
alter table public.tax_transactions drop constraint if exists tax_transactions_document_types_check;
alter table public.tax_transactions add constraint tax_transactions_document_types_check
  check (document_types <@ array['delivery_note', 'tax_invoice', 'receipt', 'quotation', 'other']::text[]);

-- 'attached' = เอกสารของบิลเดียวกับรายการที่บันทึกแล้ว (เช่น ใบเสร็จที่ตามมาทีหลัง)
-- เก็บรูปและชนิดเอกสารไว้ แต่ไม่นับยอดซ้ำ — duplicate_of ชี้ไปรายการหลัก
alter table public.tax_transactions drop constraint if exists tax_transactions_status_check;
alter table public.tax_transactions add constraint tax_transactions_status_check
  check (status in ('pending', 'confirmed', 'duplicate', 'attached'));

-- รายการที่บอทใหม่บันทึกไว้แล้ว: ดึงชนิดเอกสารจาก ai_raw
update public.tax_transactions
set document_types = array(
  select jsonb_array_elements_text(ai_raw -> 'document_types')
  intersect
  select unnest(array['delivery_note', 'tax_invoice', 'receipt', 'quotation', 'other'])
)
where document_types = '{}'
  and jsonb_typeof(ai_raw -> 'document_types') = 'array';
