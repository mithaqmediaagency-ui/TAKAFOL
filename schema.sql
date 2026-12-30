-- شغّل هذا الملف من Supabase SQL Editor.
-- أنشئ حسابَي الدخول يدويًا من Authentication ثم اسمح لهما باستخدام التطبيق.
create extension if not exists pgcrypto;

create table if not exists public.beneficiaries (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  national_id text not null unique,
  phone text,
  address text,
  card_type text not null check (card_type in ('تكافل','كرامة')),
  area text not null check (area in ('مصر القديمة','عين الصيرة','أبو السعود')),
  status text not null default 'not_delivered' check (status in ('not_delivered','delivered')),
  delivered_at timestamptz,
  delivery_source text check (delivery_source in ('system','historical') or delivery_source is null),
  historical_delivery_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint delivery_fields_consistent check (
    (status='not_delivered' and delivered_at is null and delivery_source is null)
    or (status='delivered' and delivery_source='system' and delivered_at is not null)
    or (status='delivered' and delivery_source='historical' and delivered_at is null and historical_delivery_date is not null)
  )
);

create table if not exists public.operation_log (
  id uuid primary key default gen_random_uuid(),
  beneficiary_id uuid references public.beneficiaries(id) on delete set null,
  operation_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.beneficiaries enable row level security;
alter table public.operation_log enable row level security;

-- سياسة أولية: أي مستخدم مسجل الدخول يستطيع القراءة والتعديل.
-- بعد إنشاء الحسابين فقط، يُفضّل تقييد السياسات إلى UUID الحسابين المصرح بهما.
create policy "authenticated users can read beneficiaries"
on public.beneficiaries for select to authenticated using (true);
create policy "authenticated users can insert beneficiaries"
on public.beneficiaries for insert to authenticated with check (true);
create policy "authenticated users can update beneficiaries"
on public.beneficiaries for update to authenticated using (true) with check (true);
create policy "authenticated users can read operation log"
on public.operation_log for select to authenticated using (true);
create policy "authenticated users can insert operation log"
on public.operation_log for insert to authenticated with check (true);

-- تنبيه: هذا المخطط بداية تقنية وليس إعدادًا أمنيًا نهائيًا.
-- قيّد RLS إلى الحسابين المحددين قبل إدخال بيانات حقيقية.
