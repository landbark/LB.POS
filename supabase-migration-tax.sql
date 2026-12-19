-- ภาษีร้าน (ย้ายมาจากแอป petshop-tax เดิมที่ landbark.vercel.app)
-- เห็นเฉพาะเจ้าของร้าน: RLS = is_admin() + active staff เหมือนหน้าเงินเดือน
-- บอท Telegram ภาษีเขียนผ่าน service role (ข้าม RLS) ที่ /api/tax/telegram
--
-- รันใน Supabase SQL Editor ของโปรเจกต์ POS (gsjrykqqdoikaanyazse) — รันซ้ำได้

-- 1) รายรับ-รายจ่ายจากเอกสาร (บอทอ่านรูป หรือกรอกเอง)
create table if not exists public.tax_transactions (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('income', 'expense')),
  amount numeric not null check (amount >= 0),
  vendor text,
  transaction_date date not null default current_date,
  category text,
  description text,
  -- รายการสินค้าที่บอทเดิมอ่านไว้ — เก็บไว้เป็นประวัติ ไม่ได้แสดง/ไม่อ่านเพิ่มแล้ว
  items jsonb,
  -- path ใน bucket tax-receipts (private) ไม่ใช่ URL
  receipt_image_url text,
  source text not null default 'manual' check (source in ('manual', 'telegram')),
  status text not null default 'confirmed' check (status in ('pending', 'confirmed', 'duplicate')),
  ai_raw jsonb,
  telegram_message_id bigint,
  -- status='duplicate': ชี้ไปรายการเดิมที่ยอด+วันที่ชนกัน / status='pending': แค่คำใบ้ว่ามียอดเท่ากันวันใกล้กัน
  duplicate_of uuid references public.tax_transactions(id) on delete set null,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz
);

create index if not exists tax_transactions_date_idx on public.tax_transactions (transaction_date);
create index if not exists tax_transactions_status_idx on public.tax_transactions (status);

-- 2) ตั้งค่าการคำนวณภาษี (แถวเดียว)
create table if not exists public.tax_settings (
  id int primary key default 1,
  deduction_method text not null default 'actual' check (deduction_method in ('flat60', 'actual')),
  personal_allowance numeric not null default 60000,
  other_deductions numeric not null default 0,
  updated_at timestamptz not null default now(),
  constraint tax_settings_single_row check (id = 1)
);

insert into public.tax_settings (id) values (1) on conflict (id) do nothing;

-- 3) ยอดขายรายเดือนแยกช่องทาง (กรอกเอง / แคปรายงาน POSPOS เข้าบอท)
create table if not exists public.tax_monthly_income (
  year int not null,
  month int not null check (month between 1 and 12),
  cash_amount numeric not null default 0 check (cash_amount >= 0),
  transfer_amount numeric not null default 0 check (transfer_amount >= 0),
  qr_amount numeric not null default 0 check (qr_amount >= 0),
  credit_amount numeric not null default 0 check (credit_amount >= 0),
  shopee_amount numeric not null default 0 check (shopee_amount >= 0),
  updated_at timestamptz not null default now(),
  primary key (year, month)
);

-- 4) เงินเดือนพนักงานรวมต่อเดือน (กรอกเอง)
create table if not exists public.tax_monthly_salary (
  year int not null,
  month int not null check (month between 1 and 12),
  amount numeric not null default 0 check (amount >= 0),
  updated_at timestamptz not null default now(),
  primary key (year, month)
);

-- 5) พักรูปอัลบั้ม Telegram (บิลหลายหน้า) ระหว่างรอรูปครบ — service role เท่านั้น
create table if not exists public.tax_telegram_media_groups (
  media_group_id text primary key,
  chat_id bigint not null,
  file_ids jsonb not null default '[]'::jsonb,
  last_received_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- ต่อท้ายรูปในอัลบั้มแบบ atomic (อ่าน-แก้-เขียนจาก JS แข่งกันแล้วรูปหาย)
create or replace function public.tax_append_media_group_photo(
  p_media_group_id text,
  p_chat_id bigint,
  p_file_id text
) returns timestamptz
language sql
set search_path = public
as $$
  insert into public.tax_telegram_media_groups (media_group_id, chat_id, file_ids, last_received_at)
  values (p_media_group_id, p_chat_id, jsonb_build_array(p_file_id), now())
  on conflict (media_group_id) do update
    set file_ids = public.tax_telegram_media_groups.file_ids || jsonb_build_array(p_file_id),
        last_received_at = now()
  returning last_received_at;
$$;

revoke execute on function public.tax_append_media_group_photo(text, bigint, text) from public, anon, authenticated;
grant execute on function public.tax_append_media_group_photo(text, bigint, text) to service_role;

-- RLS
alter table public.tax_transactions enable row level security;
alter table public.tax_settings enable row level security;
alter table public.tax_monthly_income enable row level security;
alter table public.tax_monthly_salary enable row level security;
alter table public.tax_telegram_media_groups enable row level security;

-- คนนอก (anon) ไม่มีสิทธิ์แตะเลย
revoke all on public.tax_transactions, public.tax_settings, public.tax_monthly_income,
  public.tax_monthly_salary, public.tax_telegram_media_groups from anon;
-- ตารางพักอัลบั้มใช้แค่บอท
revoke all on public.tax_telegram_media_groups from authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['tax_transactions', 'tax_settings', 'tax_monthly_income', 'tax_monthly_salary'] loop
    execute format('drop policy if exists "admin only" on public.%I', t);
    execute format(
      'create policy "admin only" on public.%I for all to authenticated '
      || 'using (public.is_admin()) with check (public.is_admin())', t);
  end loop;

  foreach t in array array['tax_transactions', 'tax_settings', 'tax_monthly_income', 'tax_monthly_salary', 'tax_telegram_media_groups'] loop
    execute format('drop policy if exists "active staff only" on public.%I', t);
    execute format(
      'create policy "active staff only" on public.%I as restrictive for all to authenticated '
      || 'using (public.is_active_staff()) with check (public.is_active_staff())', t);
  end loop;
end $$;

-- รูปเอกสาร: private — บิลมีชื่อซัพพลายเออร์ ยอด เลขภาษี ลิงก์ public รั่วแล้วเปิดได้ตลอด
-- หน้าเว็บสร้าง signed URL อายุสั้นตอนแสดงแทน
insert into storage.buckets (id, name, public, file_size_limit)
values ('tax-receipts', 'tax-receipts', false, 10485760)
on conflict (id) do update set public = false;
