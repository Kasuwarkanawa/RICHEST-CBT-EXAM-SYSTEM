-- CMIS Finance: audited allocation reversals and net balance accounting.
alter table public.cmis_payment_allocations
  add column if not exists reversed_amount numeric(14,2) not null default 0,
  add column if not exists reversed_at timestamptz,
  add column if not exists reversed_by uuid,
  add column if not exists reversal_reason text;

alter table public.cmis_payment_allocations
  drop constraint if exists cmis_payment_allocations_reversed_amount_check;
alter table public.cmis_payment_allocations
  add constraint cmis_payment_allocations_reversed_amount_check
  check (reversed_amount >= 0 and reversed_amount <= amount);

create or replace function public.cmis_allocate_payment(
  p_payment_id uuid,
  p_invoice_id uuid,
  p_amount numeric,
  p_actor_id uuid
) returns jsonb
language plpgsql
set search_path to 'public','pg_temp'
as $function$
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
  if p_payment_id is null or p_invoice_id is null or p_actor_id is null
     or p_amount is null or p_amount <= 0 or p_amount <> round(p_amount,2) then
    raise exception using errcode='22023', message='Allocation amount must be a positive amount with at most two decimal places.';
  end if;
  select * into v_payment from public.cmis_finance_payments where id=p_payment_id for update;
  if not found then raise exception using errcode='P0002', message='Payment record not found.'; end if;
  if v_payment.status <> 'CONFIRMED' then
    raise exception using errcode='22023', message='Only confirmed payments can be allocated.';
  end if;
  select * into v_invoice from public.cmis_student_invoices where id=p_invoice_id for update;
  if not found then raise exception using errcode='P0002', message='Invoice record not found.'; end if;
  if v_invoice.student_id <> v_payment.student_id then
    raise exception using errcode='22023', message='Payment and invoice must belong to the same student.';
  end if;
  if v_invoice.status not in ('ISSUED','PARTIALLY_PAID') then
    raise exception using errcode='22023', message='Only issued or partially paid invoices can receive allocations.';
  end if;
  select coalesce(sum(amount-reversed_amount),0) into v_payment_allocated
    from public.cmis_payment_allocations where payment_id=p_payment_id;
  select coalesce(sum(amount-reversed_amount),0) into v_invoice_allocated
    from public.cmis_payment_allocations where invoice_id=p_invoice_id;
  v_payment_remaining:=round(v_payment.amount-v_payment_allocated,2);
  v_invoice_remaining:=round(v_invoice.total_due-v_invoice_allocated,2);
  if p_amount>v_payment_remaining then
    raise exception using errcode='22023',message='Allocation exceeds the unallocated balance of this payment.';
  end if;
  if p_amount>v_invoice_remaining then
    raise exception using errcode='22023',message='Allocation exceeds the outstanding invoice balance.';
  end if;
  insert into public.cmis_payment_allocations(payment_id,invoice_id,amount)
    values(p_payment_id,p_invoice_id,p_amount)
    on conflict(payment_id,invoice_id)
    do update set amount=public.cmis_payment_allocations.amount+excluded.amount
    returning id into v_allocation_id;
  v_invoice_allocated:=round(v_invoice_allocated+p_amount,2);
  v_invoice_status:=case when v_invoice_allocated>=v_invoice.total_due then 'PAID'
    when v_invoice_allocated>0 then 'PARTIALLY_PAID' else 'ISSUED' end;
  update public.cmis_student_invoices set status=v_invoice_status where id=p_invoice_id;
  insert into public.cbt_audit_logs(actor_id,action,entity_type,entity_id,metadata)
    values(p_actor_id,'cmis_payment_allocated','payment_allocation',v_allocation_id,
      jsonb_build_object('payment_id',p_payment_id,'invoice_id',p_invoice_id,'amount',p_amount,'invoice_status',v_invoice_status));
  return jsonb_build_object('allocation_id',v_allocation_id,'payment_id',p_payment_id,
    'invoice_id',p_invoice_id,'allocated_amount',p_amount,
    'payment_remaining',round(v_payment_remaining-p_amount,2),
    'invoice_balance',round(v_invoice.total_due-v_invoice_allocated,2),'invoice_status',v_invoice_status);
end;
$function$;

create or replace function public.cmis_reverse_payment(
  p_payment_id uuid,
  p_actor_id uuid,
  p_notes text default null
) returns jsonb
language plpgsql
set search_path to 'public','pg_temp'
as $function$
declare
  v_payment public.cmis_finance_payments%rowtype;
  v_invoice_id uuid;
  v_allocated_count integer;
  v_invoice_count integer:=0;
  v_allocation_count integer:=0;
  v_invoice public.cmis_student_invoices%rowtype;
  v_net_allocated numeric(14,2);
  v_invoice_ids uuid[]:='{}'::uuid[];
begin
  if p_payment_id is null or p_actor_id is null or length(trim(coalesce(p_notes,'')))<5 then
    raise exception using errcode='22023',message='A reversal reason of at least 5 characters is required.';
  end if;
  select * into v_payment from public.cmis_finance_payments where id=p_payment_id for update;
  if not found then raise exception using errcode='P0002',message='Payment record not found.'; end if;
  if v_payment.status<>'CONFIRMED' then
    raise exception using errcode='22023',message='Only confirmed payments can be reversed.';
  end if;

  perform 1
    from public.cmis_student_invoices i
    join public.cmis_payment_allocations a on a.invoice_id=i.id
    where a.payment_id=p_payment_id
    order by i.id
    for update of i;

  update public.cmis_payment_allocations
    set reversed_amount=amount,reversed_at=now(),reversed_by=p_actor_id,reversal_reason=left(trim(p_notes),1000)
    where payment_id=p_payment_id and reversed_amount<amount;
  get diagnostics v_allocation_count=row_count;

  for v_invoice_id in
    select distinct invoice_id from public.cmis_payment_allocations where payment_id=p_payment_id order by invoice_id
  loop
    select * into v_invoice from public.cmis_student_invoices where id=v_invoice_id;
    select coalesce(sum(amount-reversed_amount),0) into v_net_allocated
      from public.cmis_payment_allocations where invoice_id=v_invoice_id;
    if v_invoice.status<>'VOID' then
      update public.cmis_student_invoices
        set status=case when v_net_allocated>=total_due then 'PAID'
          when v_net_allocated>0 then 'PARTIALLY_PAID' else 'ISSUED' end
        where id=v_invoice_id;
    end if;
    v_invoice_ids:=array_append(v_invoice_ids,v_invoice_id);
    v_invoice_count:=v_invoice_count+1;
  end loop;

  update public.cmis_finance_payments
    set status='REVERSED',notes=left(trim(p_notes),1000),updated_at=now()
    where id=p_payment_id;

  insert into public.cbt_audit_logs(actor_id,action,entity_type,entity_id,metadata)
    values(p_actor_id,'cmis_payment_reversed','finance_payment',p_payment_id,
      jsonb_build_object('previous_status','CONFIRMED','status','REVERSED','amount',v_payment.amount,
        'payment_reference',v_payment.payment_reference,'reason',left(trim(p_notes),1000),
        'allocations_reversed',v_allocation_count,'invoices_recalculated',v_invoice_count,
        'invoice_ids',to_jsonb(v_invoice_ids)));
  return jsonb_build_object('payment_id',p_payment_id,'status','REVERSED',
    'payment_reference',v_payment.payment_reference,'allocations_reversed',v_allocation_count,
    'invoices_recalculated',v_invoice_count);
end;
$function$;

revoke all on function public.cmis_allocate_payment(uuid,uuid,numeric,uuid) from public,anon,authenticated;
revoke all on function public.cmis_reverse_payment(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.cmis_allocate_payment(uuid,uuid,numeric,uuid) to service_role;
grant execute on function public.cmis_reverse_payment(uuid,uuid,text) to service_role;
