-- RICHEST CMIS Finance foundation.
-- Creates empty finance registers only. No fee amounts, invoices or payments are seeded.
begin;

create table if not exists public.cmis_fee_schedules (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  academic_session_id uuid not null references public.academic_sessions(id) on update cascade on delete restrict,
  programme_id uuid references public.programs(id) on update cascade on delete restrict,
  level text,
  currency text not null default 'NGN' check (currency = 'NGN'),
  status text not null default 'DRAFT' check (status in ('DRAFT','ACTIVE','INACTIVE')),
  effective_from date,
  effective_to date,
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (effective_from is null or effective_to is null or effective_to >= effective_from),
  check (level is null or level in ('100L','200L','300L'))
);

create table if not exists public.cmis_fee_schedule_items (
  id uuid primary key default gen_random_uuid(),
  fee_schedule_id uuid not null references public.cmis_fee_schedules(id) on update cascade on delete restrict,
  item_code text not null,
  item_name text not null,
  amount numeric(14,2) not null check (amount > 0),
  is_mandatory boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (fee_schedule_id,item_code)
);

create table if not exists public.cmis_student_invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  student_id uuid not null references public.cbt_candidates(id) on update cascade on delete restrict,
  academic_session_id uuid not null references public.academic_sessions(id) on update cascade on delete restrict,
  fee_schedule_id uuid references public.cmis_fee_schedules(id) on update cascade on delete restrict,
  currency text not null default 'NGN' check (currency = 'NGN'),
  subtotal numeric(14,2) not null default 0 check (subtotal >= 0),
  discount_total numeric(14,2) not null default 0 check (discount_total >= 0),
  total_due numeric(14,2) not null default 0 check (total_due >= 0),
  status text not null default 'DRAFT' check (status in ('DRAFT','ISSUED','PARTIALLY_PAID','PAID','VOID')),
  issued_at timestamptz,
  due_date date,
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (discount_total <= subtotal),
  check (total_due = subtotal - discount_total)
);

create table if not exists public.cmis_student_invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.cmis_student_invoices(id) on update cascade on delete restrict,
  fee_schedule_item_id uuid references public.cmis_fee_schedule_items(id) on update cascade on delete restrict,
  item_code text not null,
  item_name text not null,
  quantity numeric(10,2) not null default 1 check (quantity > 0),
  unit_amount numeric(14,2) not null check (unit_amount >= 0),
  line_total numeric(14,2) not null check (line_total >= 0),
  created_at timestamptz not null default now(),
  check (line_total = round(quantity * unit_amount,2))
);

create table if not exists public.cmis_finance_payments (
  id uuid primary key default gen_random_uuid(),
  payment_reference text not null unique,
  student_id uuid not null references public.cbt_candidates(id) on update cascade on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  payment_method text not null check (payment_method in ('BANK_TRANSFER','CASH','POS','ONLINE')),
  status text not null default 'PENDING' check (status in ('PENDING','CONFIRMED','REJECTED','REVERSED')),
  paid_at timestamptz,
  confirmed_at timestamptz,
  confirmed_by uuid,
  external_reference text,
  evidence_path text,
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cmis_payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.cmis_finance_payments(id) on update cascade on delete restrict,
  invoice_id uuid not null references public.cmis_student_invoices(id) on update cascade on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  unique (payment_id,invoice_id)
);

create index if not exists cmis_fee_schedules_session_status_idx on public.cmis_fee_schedules(academic_session_id,status);
create index if not exists cmis_fee_schedules_programme_level_idx on public.cmis_fee_schedules(programme_id,level);
create index if not exists cmis_fee_items_schedule_idx on public.cmis_fee_schedule_items(fee_schedule_id,sort_order);
create index if not exists cmis_invoices_student_session_idx on public.cmis_student_invoices(student_id,academic_session_id,status);
create index if not exists cmis_invoice_items_invoice_idx on public.cmis_student_invoice_items(invoice_id);
create index if not exists cmis_payments_student_status_idx on public.cmis_finance_payments(student_id,status,created_at desc);
create index if not exists cmis_allocations_invoice_idx on public.cmis_payment_allocations(invoice_id);

drop trigger if exists cmis_fee_schedules_updated_at on public.cmis_fee_schedules;
create trigger cmis_fee_schedules_updated_at before update on public.cmis_fee_schedules for each row execute function public.set_updated_at();
drop trigger if exists cmis_fee_items_updated_at on public.cmis_fee_schedule_items;
create trigger cmis_fee_items_updated_at before update on public.cmis_fee_schedule_items for each row execute function public.set_updated_at();
drop trigger if exists cmis_invoices_updated_at on public.cmis_student_invoices;
create trigger cmis_invoices_updated_at before update on public.cmis_student_invoices for each row execute function public.set_updated_at();
drop trigger if exists cmis_payments_updated_at on public.cmis_finance_payments;
create trigger cmis_payments_updated_at before update on public.cmis_finance_payments for each row execute function public.set_updated_at();

alter table public.cmis_fee_schedules enable row level security;
alter table public.cmis_fee_schedule_items enable row level security;
alter table public.cmis_student_invoices enable row level security;
alter table public.cmis_student_invoice_items enable row level security;
alter table public.cmis_finance_payments enable row level security;
alter table public.cmis_payment_allocations enable row level security;

revoke all on public.cmis_fee_schedules, public.cmis_fee_schedule_items,
 public.cmis_student_invoices, public.cmis_student_invoice_items,
 public.cmis_finance_payments, public.cmis_payment_allocations
from public, anon, authenticated;

grant all on public.cmis_fee_schedules, public.cmis_fee_schedule_items,
 public.cmis_student_invoices, public.cmis_student_invoice_items,
 public.cmis_finance_payments, public.cmis_payment_allocations
to service_role;

comment on table public.cmis_fee_schedules is 'CMIS fee schedule definitions; amounts are configured by authorised finance administrators, never seeded by migration.';
comment on table public.cmis_student_invoices is 'Student invoices referencing existing CBT candidate identities until normalized student enrolment is formally migrated.';
comment on table public.cmis_finance_payments is 'Payment evidence and confirmation ledger; pending submissions are not treated as confirmed revenue.';
comment on table public.cmis_payment_allocations is 'Allocations of confirmed student payments to invoices; API must enforce student ownership and allocation totals.';

commit;
