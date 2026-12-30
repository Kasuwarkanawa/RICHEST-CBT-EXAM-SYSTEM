-- Student bank-transfer submission, private evidence storage and auditable bank details.
create table if not exists public.cmis_finance_bank_accounts (
  id uuid primary key default gen_random_uuid(),
  bank_name text not null check (length(trim(bank_name)) between 2 and 100),
  account_name text not null check (length(trim(account_name)) between 2 and 160),
  account_number text not null check (account_number ~ '^[0-9]{10}$'),
  bank_code text,
  is_active boolean not null default true,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cmis_finance_bank_accounts_active_idx
  on public.cmis_finance_bank_accounts(is_active, created_at desc);
alter table public.cmis_finance_bank_accounts enable row level security;
revoke all on public.cmis_finance_bank_accounts from anon, authenticated;
grant all on public.cmis_finance_bank_accounts to service_role;

alter table public.cmis_finance_payments
  add column if not exists invoice_id uuid references public.cmis_student_invoices(id) on update cascade on delete restrict,
  add column if not exists receipt_file_name text,
  add column if not exists receipt_mime_type text,
  add column if not exists rejection_reason text,
  add column if not exists verification_note text;

create index if not exists cmis_finance_payments_invoice_idx
  on public.cmis_finance_payments(invoice_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cmis-payment-evidence', 'cmis-payment-evidence', false, 5242880,
        array['application/pdf','image/jpeg','image/png'])
on conflict (id) do update
set public = false, file_size_limit = 5242880,
    allowed_mime_types = excluded.allowed_mime_types;
