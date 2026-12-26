-- Atomic allocation of confirmed student payments to issued invoices.
-- Invoked only by the service-role Edge Function after explicit Super Admin authorization.
begin;

create or replace function public.cmis_allocate_payment(
  p_payment_id uuid,
  p_invoice_id uuid,
  p_amount numeric,
  p_actor_id uuid
) returns jsonb
language plpgsql
set search_path = public, pg_temp
as $allocate$
declare
  v_payment public.cmis_finance_payments%rowtype;
  v_invoice public.cmis_student_invoices%rowtype;
  v_payment_allocated numeric(14,2);
  v_invoice_allocated numeric(14,2);
  v_payment_remaining numeric(14,2);
  v_invoice_remaining numeric(14,2);
  v_invoice_status text;
  v_allocation_id uuid;
begin
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount,2) then
    raise exception using errcode='22023', message='Allocation amount must be a positive amount with at most two decimal places.';
  end if;

  select * into v_payment
  from public.cmis_finance_payments
  where id=p_payment_id
  for update;
  if not found then raise exception using errcode='P0002', message='Payment record not found.'; end if;
  if v_payment.status <> 'CONFIRMED' then
    raise exception using errcode='22023', message='Only confirmed payments can be allocated.';
  end if;

  select * into v_invoice
  from public.cmis_student_invoices
  where id=p_invoice_id
  for update;
  if not found then raise exception using errcode='P0002', message='Invoice record not found.'; end if;
  if v_invoice.student_id <> v_payment.student_id then
    raise exception using errcode='22023', message='Payment and invoice must belong to the same student.';
  end if;
  if v_invoice.status not in ('ISSUED','PARTIALLY_PAID') then
    raise exception using errcode='22023', message='Only issued or partially paid invoices can receive allocations.';
  end if;

  select coalesce(sum(amount),0) into v_payment_allocated
  from public.cmis_payment_allocations where payment_id=p_payment_id;
  select coalesce(sum(amount),0) into v_invoice_allocated
  from public.cmis_payment_allocations where invoice_id=p_invoice_id;

  v_payment_remaining := round(v_payment.amount-v_payment_allocated,2);
  v_invoice_remaining := round(v_invoice.total_due-v_invoice_allocated,2);
  if p_amount > v_payment_remaining then
    raise exception using errcode='22023', message='Allocation exceeds the unallocated balance of this payment.';
  end if;
  if p_amount > v_invoice_remaining then
    raise exception using errcode='22023', message='Allocation exceeds the outstanding invoice balance.';
  end if;
  insert into public.cmis_payment_allocations(payment_id,invoice_id,amount)
  values(p_payment_id,p_invoice_id,p_amount)
  on conflict (payment_id,invoice_id)
  do update set amount=public.cmis_payment_allocations.amount+excluded.amount
  returning id into v_allocation_id;

  v_invoice_allocated := round(v_invoice_allocated+p_amount,2);
  v_invoice_status := case
    when v_invoice_allocated >= v_invoice.total_due then 'PAID'
    when v_invoice_allocated > 0 then 'PARTIALLY_PAID'
    else 'ISSUED'
  end;
  update public.cmis_student_invoices
  set status=v_invoice_status
  where id=p_invoice_id;

  insert into public.cbt_audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values(p_actor_id,'cmis_payment_allocated','payment_allocation',v_allocation_id,
    jsonb_build_object('payment_id',p_payment_id,'invoice_id',p_invoice_id,'amount',p_amount,'invoice_status',v_invoice_status));

  return jsonb_build_object(
    'allocation_id',v_allocation_id,
    'payment_id',p_payment_id,
    'invoice_id',p_invoice_id,
    'allocated_amount',p_amount,
    'payment_remaining',round(v_payment_remaining-p_amount,2),
    'invoice_balance',round(v_invoice.total_due-v_invoice_allocated,2),
    'invoice_status',v_invoice_status
  );
end;
$allocate$;

create or replace function public.cmis_reverse_payment(
  p_payment_id uuid,
  p_actor_id uuid,
  p_notes text default null
) returns jsonb
language plpgsql
set search_path = public, pg_temp
as $reverse$
declare
  v_payment public.cmis_finance_payments%rowtype;
  v_allocated_count integer;
begin
  select * into v_payment
  from public.cmis_finance_payments
  where id=p_payment_id
  for update;
  if not found then raise exception using errcode='P0002', message='Payment record not found.'; end if;
  if v_payment.status <> 'CONFIRMED' then
    raise exception using errcode='22023', message='Only confirmed payments can be reversed.';
  end if;

  select count(*) into v_allocated_count
  from public.cmis_payment_allocations
  where payment_id=p_payment_id;
  if v_allocated_count > 0 then
    raise exception using errcode='22023', message='This payment has invoice allocations. Reconcile those allocations through an approved finance reversal workflow before reversing the payment.';
  end if;

  update public.cmis_finance_payments
  set status='REVERSED',notes=coalesce(left(p_notes,1000),notes)
  where id=p_payment_id;

  insert into public.cbt_audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values(p_actor_id,'cmis_payment_reversed','finance_payment',p_payment_id,
    jsonb_build_object('previous_status','CONFIRMED','status','REVERSED','amount',v_payment.amount,'payment_reference',v_payment.payment_reference,'notes',coalesce(p_notes,'')));

  return jsonb_build_object('payment_id',p_payment_id,'status','REVERSED','payment_reference',v_payment.payment_reference);
end;
$reverse$;

revoke all on function public.cmis_allocate_payment(uuid,uuid,numeric,uuid) from public, anon, authenticated;
grant execute on function public.cmis_allocate_payment(uuid,uuid,numeric,uuid) to service_role;
revoke all on function public.cmis_reverse_payment(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.cmis_reverse_payment(uuid,uuid,text) to service_role;

comment on function public.cmis_allocate_payment(uuid,uuid,numeric,uuid) is
'Atomically allocates a confirmed payment to an invoice for the same student, preventing over-allocation under concurrent requests. Execute only through the Super Admin Edge Function.';

commit;
