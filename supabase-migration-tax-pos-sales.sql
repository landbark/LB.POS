-- ภาษี: ยอดขายหน้าร้านดึงจาก POS (ตั้งแต่ พ.ย. 2026) · Shopee/Lazada ยังกรอกเองจากเอกสารของแพลตฟอร์ม (มีค่าธรรมเนียม)

-- ช่อง Lazada (กรอกเอง เหมือน Shopee)
alter table public.tax_monthly_income
  add column if not exists lazada_amount numeric not null default 0 check (lazada_amount >= 0);

-- ยอดขายรายเดือน (เวลาไทย) ที่ร้านรับเงินเอง: หน้าร้าน + ออกบูธ + เว็บร้าน — ไม่นับ marketplace
-- บิลแยกจ่ายนับตามแต่ละช่องทาง · บิลยกเลิกไม่นับ · transactions.total = เงินที่รับจริง (เครดิต/ของคืนที่หักไม่รวม)
-- 'refund' = เงินคืนลูกค้าเป็นเงินสด/โอนจากการคืนของ (คืนเป็นเครดิตร้านไม่ใช่เงินออก ไม่นับ)
-- security invoker: ใช้สิทธิ์ (RLS) ของคนเรียก
create or replace function public.tax_pos_monthly_sales(p_year int)
returns table (month_no int, method text, amount numeric)
language sql
stable
security invoker
set search_path = public
as $$
  with bills as (
    select t.id, t.total, t.payment_method,
           extract(month from t.created_at at time zone 'Asia/Bangkok')::int as m
    from transactions t
    where t.status is distinct from 'cancelled'
      and coalesce(t.sales_channel, 'store') not in ('shopee', 'lazada', 'tiktok')
      and t.created_at >= make_timestamptz(p_year, 1, 1, 0, 0, 0, 'Asia/Bangkok')
      and t.created_at <  make_timestamptz(p_year + 1, 1, 1, 0, 0, 0, 'Asia/Bangkok')
  )
  select b.m, coalesce(p.method, b.payment_method), sum(coalesce(p.amount, b.total))
  from bills b
  left join transaction_payments p on p.transaction_id = b.id
  group by 1, 2
  union all
  select extract(month from r.created_at at time zone 'Asia/Bangkok')::int, 'refund', sum(r.refund_amount)
  from returns r
  join transactions t on t.id = r.transaction_id
  where r.refund_amount > 0
    and r.refund_method in ('cash', 'transfer')
    and coalesce(t.sales_channel, 'store') not in ('shopee', 'lazada', 'tiktok')
    and r.created_at >= make_timestamptz(p_year, 1, 1, 0, 0, 0, 'Asia/Bangkok')
    and r.created_at <  make_timestamptz(p_year + 1, 1, 1, 0, 0, 0, 'Asia/Bangkok')
  group by 1
$$;

revoke execute on function public.tax_pos_monthly_sales(int) from public, anon;
grant execute on function public.tax_pos_monthly_sales(int) to authenticated, service_role;
