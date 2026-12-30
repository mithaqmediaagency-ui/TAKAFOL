-- تحديثات أمان وتشغيل قبل الاستخدام الفعلي.
-- شغّل هذا الملف مرة واحدة من Supabase > SQL Editor.
-- يسمح فقط للحسابين التاليين بالوصول إلى بيانات المستفيدين وسجل العمليات.

-- 1) افحص التكرار قبل إنشاء الفهرس الفريد (الرقم القومي + نوع البطاقة).
-- إذا ظهر أي صف هنا، عالج التكرار أولًا ولا تحذف بيانات عشوائيًا.
select national_id, card_type, count(*) as duplicate_count
from public.beneficiaries
group by national_id, card_type
having count(*) > 1;

do $$
begin
  if exists (select 1 from public.beneficiaries group by national_id, card_type having count(*) > 1) then
    raise exception 'يوجد تكرار لنفس الرقم القومي ونوع البطاقة. عالج التكرارات أولًا ثم أعد تشغيل التحديث.';
  end if;
end $$;

-- 2) حذف قيد الرقم القومي المنفرد القديم إن وجد؛ لأن الشخص قد يحمل تكافل وكرامة.
do $$
declare c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.beneficiaries'::regclass
      and contype = 'u'
      and (select array_agg(a.attname order by a.attname)
           from unnest(conkey) as k(attnum)
           join pg_attribute a on a.attrelid = conrelid and a.attnum = k.attnum)
          = array['national_id']::name[]
  loop
    execute format('alter table public.beneficiaries drop constraint %I', c.conname);
  end loop;
end $$;
create unique index if not exists beneficiaries_national_id_card_type_uidx
  on public.beneficiaries (national_id, card_type);

-- 3) سجل عمليات بدون أسماء موظفين.
create table if not exists public.operation_log (
  id uuid primary key default gen_random_uuid(),
  beneficiary_id uuid references public.beneficiaries(id) on delete set null,
  operation_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists operation_log_created_at_idx on public.operation_log (created_at desc);
create index if not exists operation_log_beneficiary_id_idx on public.operation_log (beneficiary_id);

-- 4) تحديث updated_at تلقائيًا.
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;
drop trigger if exists beneficiaries_set_updated_at on public.beneficiaries;
create trigger beneficiaries_set_updated_at
before update on public.beneficiaries
for each row execute function public.set_updated_at();

-- 5) تقييد الوصول للحسابين الإداريين المعتمدين فقط.
-- نحذف السياسات القديمة على هذين الجدولين حتى لا تبقى سياسة عامة أوسع.
do $$
declare p record;
begin
  for p in select policyname, tablename from pg_policies
           where schemaname='public' and tablename in ('beneficiaries','operation_log')
  loop
    execute format('drop policy if exists %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;
alter table public.beneficiaries enable row level security;
alter table public.operation_log enable row level security;

create policy beneficiaries_admin_select on public.beneficiaries
for select to authenticated
using (auth.uid() in (
  '684193e6-c927-41ce-9536-ccc73587accd'::uuid,
  '4486c487-93c3-4df1-a67f-8da37b69f3fb'::uuid
));
create policy beneficiaries_admin_insert on public.beneficiaries
for insert to authenticated
with check (auth.uid() in (
  '684193e6-c927-41ce-9536-ccc73587accd'::uuid,
  '4486c487-93c3-4df1-a67f-8da37b69f3fb'::uuid
));
create policy beneficiaries_admin_update on public.beneficiaries
for update to authenticated
using (auth.uid() in (
  '684193e6-c927-41ce-9536-ccc73587accd'::uuid,
  '4486c487-93c3-4df1-a67f-8da37b69f3fb'::uuid
))
with check (auth.uid() in (
  '684193e6-c927-41ce-9536-ccc73587accd'::uuid,
  '4486c487-93c3-4df1-a67f-8da37b69f3fb'::uuid
));
create policy operation_log_admin_select on public.operation_log
for select to authenticated
using (auth.uid() in (
  '684193e6-c927-41ce-9536-ccc73587accd'::uuid,
  '4486c487-93c3-4df1-a67f-8da37b69f3fb'::uuid
));
create policy operation_log_admin_insert on public.operation_log
for insert to authenticated
with check (auth.uid() in (
  '684193e6-c927-41ce-9536-ccc73587accd'::uuid,
  '4486c487-93c3-4df1-a67f-8da37b69f3fb'::uuid
));

grant usage on schema public to authenticated;
grant select, insert, update on public.beneficiaries to authenticated;
grant select, insert on public.operation_log to authenticated;
