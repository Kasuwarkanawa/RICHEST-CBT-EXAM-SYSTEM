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
create unique index if not exists cmis_finance_one_active_bank_account_idx
  on public.cmis_finance_bank_accounts((is_active)) where is_active = true;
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

-- Atomically confirm a student-submitted transfer and allocate it to its invoice.
create or replace function public.cmis_verify_student_payment(
  p_payment_id uuid,
  p_actor_id uuid,
  p_verification_note text default null
) returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_payment public.cmis_finance_payments%rowtype;
  v_allocation jsonb;
begin
  if p_payment_id is null or p_actor_id is null then
    raise exception using errcode='22023', message='Payment and verifier are required.';
  end if;
  select * into v_payment
    from public.cmis_finance_payments
    where id=p_payment_id
    for update;
  if not found then raise exception using errcode='P0002', message='Payment record not found.'; end if;
  if v_payment.status <> 'PENDING' then
    raise exception using errcode='22023', message='Only pending payments can be verified.';
  end if;
  if v_payment.invoice_id is null then
    raise exception using errcode='22023', message='This payment is not linked to an invoice.';
  end if;
  update public.cmis_finance_payments
    set status='CONFIRMED', confirmed_at=now(), confirmed_by=p_actor_id,
        verification_note=nullif(trim(coalesce(p_verification_note,'')),''),
        updated_at=now()
    where id=p_payment_id;
  v_allocation := public.cmis_allocate_payment(
    p_payment_id, v_payment.invoice_id, v_payment.amount, p_actor_id
  );
  insert into public.cbt_audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values(p_actor_id,'cmis_student_transfer_verified','finance_payment',p_payment_id,
    jsonb_build_object('invoice_id',v_payment.invoice_id,'amount',v_payment.amount,
      'verification_note',coalesce(p_verification_note,'')));
  return jsonb_build_object('payment_id',p_payment_id,'allocation',v_allocation);
end;
$$;
revoke all on function public.cmis_verify_student_payment(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.cmis_verify_student_payment(uuid,uuid,text) to service_role;
