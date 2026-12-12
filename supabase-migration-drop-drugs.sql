-- ยาหยอดตา/หยอดหู — วิธีใช้เป็น "หยด" + ข้างไหน ไม่ใช่ ml แบบยาน้ำ
-- products.drug_form: NULL = ดูจากหน่วยขายเหมือนเดิม, 'eye' = ยาหยอดตา, 'ear' = ยาหยอดหู
-- visit_items.site: ตา/หูข้างไหน (left / right / both)

ALTER TABLE products ADD COLUMN IF NOT EXISTS drug_form TEXT
  CHECK (drug_form IN ('eye', 'ear'));

ALTER TABLE visit_items ADD COLUMN IF NOT EXISTS site TEXT
  CHECK (site IN ('left', 'right', 'both'));

-- ยาหยอดตาที่มีอยู่ในร้าน (ขายเป็นขวด เลยโดนนับเป็นยาน้ำ)
UPDATE products SET drug_form = 'eye' WHERE id IN (
  '92998863-b5b4-4388-b858-5b696eac3483', -- Atropine Eye
  '54848ab6-c128-40d4-a7b7-d1a4d9aa0a2b', -- Clavit - Eye drop
  '531f226c-7ec0-46d1-9cdc-35cf4c2f597e', -- Cravit 0.5%
  '847eabbb-81df-4dd8-aa73-c3c8256d65ac', -- Hialid 0.3
  'd2519e8a-c82d-4f20-8f0d-aea800540212', -- Lac-Oph
  'c90dcae2-5087-4673-9fe8-11bad127d8f6', -- Poly Oph
  '62534529-5efa-4be8-96e3-cca629d74d17', -- Pred Forte 5ml
  'ade1b41f-ae12-44fd-941b-e13271ab41c9', -- Systane Ultra
  '005ed9df-03de-41a8-90f3-25be8e2538ce', -- T-OPH EYE DROPS
  'c1285a9e-fe7e-4a47-aa9b-6e44fe2be568', -- Tobradex Drop 5ml
  '2a51b87a-38ca-4283-96dc-07000a8ec190', -- Tobrex Drop 5ml
  'ddc4a847-e052-4c13-a13b-42d2ac5a55ae', -- Vigamox
  '6faf515e-9196-4400-bd95-0aa7451347cf'  -- ZT (ยากระตุ้นน้ำตา)
);

-- ยาหยอดหู
UPDATE products SET drug_form = 'ear' WHERE id IN (
  'ca6d81fa-51d7-4713-9366-88b9ffeeae55'  -- Mometamax 15g
);
