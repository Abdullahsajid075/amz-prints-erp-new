begin;

alter table public.payments add column if not exists vendor_allocations jsonb;

create or replace function public.erp_vendor_payable_orders(p_vendor_id text)
returns table (id text, number text, date text, "dueCents" bigint)
language sql stable set search_path = pg_catalog, public
as $$
  select p.id, coalesce(nullif(p.purchase_no, ''), p.id), p.date,
         round((coalesce(p.total, 0) - coalesce(p.paid_amount, 0)) * 100)::bigint
  from public.purchases p
  join public.vendors v on v.id = p_vendor_id
  where (
    p.vendor_id = v.id
    or (
      coalesce(btrim(p.vendor_id), '') = ''
      and btrim(v.name) <> ''
      and lower(btrim(p.vendor_name)) = lower(btrim(v.name))
      and not exists (
        select 1 from public.vendors other
        where other.id <> v.id and lower(btrim(other.name)) = lower(btrim(v.name))
      )
    )
  )
    and coalesce(p.status, '') !~* 'cancel|void|revers|fully[[:space:]]*paid|^paid$'
    and round((coalesce(p.total, 0) - coalesce(p.paid_amount, 0)) * 100) > 0
  order by coalesce(substring(p.date from '^[0-9]{4}-[0-9]{2}-[0-9]{2}'), '9999-12-31'), p.created_at, p.id;
$$;

create or replace function public.erp_vendor_payables(p_vendor_id text)
returns jsonb
language sql stable set search_path = pg_catalog, public
as $$
  select coalesce(jsonb_agg(to_jsonb(q) - 'ordinality' order by q.ordinality), '[]'::jsonb)
  from public.erp_vendor_payable_orders(p_vendor_id) with ordinality q;
$$;

create or replace function public.erp_vendor_payable_totals()
returns jsonb
language sql stable set search_path = pg_catalog, public
as $$
  select coalesce(jsonb_object_agg(v.id, totals.amount), '{}'::jsonb)
  from public.vendors v
  cross join lateral (
    select coalesce(sum(d."dueCents"), 0) / 100.0 as amount
    from public.erp_vendor_payable_orders(v.id) d
  ) totals;
$$;

create or replace function public.erp_record_vendor_payment(
  p_vendor_id text, p_request_id uuid, p_amount_cents bigint,
  p_date date, p_method text, p_notes text, p_allocations jsonb
) returns jsonb
language plpgsql set search_path = pg_catalog, public
as $$
declare
  vendor public.vendors%rowtype;
  receipt public.payments%rowtype;
  receipt_id text := 'vpay_' || p_request_id::text;
  pool jsonb;
  planned jsonb := '[]'::jsonb;
  picked_ids text[] := '{}';
  picked record;
  entry jsonb;
  available bigint;
  remaining bigint := p_amount_cents;
  applied bigint;
begin
  if p_request_id is null or p_amount_cents is null
    or p_amount_cents <= 0 or p_amount_cents > 9007199254740991
    or p_date is null or coalesce(btrim(p_method), '') = ''
    or jsonb_typeof(p_allocations) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Enter a valid payment amount, date and method.';
  end if;

  -- Serialize vendor account payments and lock the purchases before reading their balances.
  select * into vendor from public.vendors where id = p_vendor_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Vendor not found.';
  end if;

  select * into receipt from public.payments where id = receipt_id;
  if found then
    if receipt.customer_id is distinct from p_vendor_id
      or receipt.amount is distinct from p_amount_cents / 100.0
      or receipt.date is distinct from p_date::text
      or receipt.method is distinct from p_method
      or receipt.notes is distinct from coalesce(p_notes, '')
      or receipt.vendor_allocations is distinct from p_allocations then
      raise exception using errcode = 'PT409', message = 'That payment reference was already used.';
    end if;
    return to_jsonb(receipt);
  end if;

  perform p.id from public.purchases p
    join public.erp_vendor_payable_orders(p_vendor_id) due on due.id = p.id
    order by p.id for update of p;

  pool := public.erp_vendor_payables(p_vendor_id);
  select coalesce(sum((item->>'dueCents')::bigint), 0) into available
  from jsonb_array_elements(pool) item;

  if p_amount_cents > available then
    raise exception using errcode = 'PT409', message = 'The payment exceeds the current vendor balance. Review the pending orders.';
  end if;

  -- Clear an exact match first. Otherwise take the oldest item, with at most one partial allocation.
  while remaining > 0 loop
    select item.value->>'id' as id, item.value->>'number' as number,
           (item.value->>'dueCents')::bigint as due_cents
      into strict picked
    from jsonb_array_elements(pool) with ordinality item(value, position)
    where not ((item.value->>'id') = any(picked_ids))
    order by ((item.value->>'dueCents')::bigint = remaining) desc, item.position
    limit 1;

    applied := least(remaining, picked.due_cents);
    planned := planned || jsonb_build_array(jsonb_build_object(
      'id', picked.id, 'number', picked.number, 'amountCents', applied, 'beforeCents', picked.due_cents
    ));
    picked_ids := array_append(picked_ids, picked.id);
    remaining := remaining - applied;
  end loop;

  if planned is distinct from p_allocations then
    raise exception using errcode = 'PT409', message = 'Purchase balances have changed. Review the updated allocation.';
  end if;

  for entry in select value from jsonb_array_elements(planned) loop
    update public.purchases
    set paid_amount = case when entry->>'amountCents' = entry->>'beforeCents' then total
                           else coalesce(paid_amount, 0) + (entry->>'amountCents')::numeric / 100 end
    where id = entry->>'id'
      and round((coalesce(total, 0) - coalesce(paid_amount, 0)) * 100) = (entry->>'beforeCents')::bigint;
    if not found then
      raise exception using errcode = 'PT409', message = 'Purchase balances have changed. Review the updated allocation.';
    end if;
  end loop;

  insert into public.payments (
    id, date, type, category, ref_id, customer_id, customer_name, party_phone,
    amount, method, notes, balance_due, total_amount, vendor_allocations
  ) values (
    receipt_id, p_date::text, 'outflow', 'Vendor Payment', receipt_id, vendor.id, vendor.name, vendor.phone,
    p_amount_cents / 100.0, p_method, coalesce(p_notes, ''), (available - p_amount_cents) / 100.0,
    available / 100.0, planned
  ) returning * into receipt;

  return to_jsonb(receipt);
end;
$$;

revoke all on function public.erp_vendor_payable_orders(text) from public;
revoke all on function public.erp_vendor_payables(text) from public;
revoke all on function public.erp_vendor_payable_totals() from public;
revoke all on function public.erp_record_vendor_payment(text, uuid, bigint, date, text, text, jsonb) from public;
do $$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    revoke execute on function public.erp_vendor_payable_orders(text) from anon, authenticated;
    revoke execute on function public.erp_vendor_payables(text) from anon, authenticated;
    revoke execute on function public.erp_vendor_payable_totals() from anon, authenticated;
    revoke execute on function public.erp_record_vendor_payment(text, uuid, bigint, date, text, text, jsonb) from anon, authenticated;
    grant execute on function public.erp_vendor_payable_orders(text) to service_role;
    grant execute on function public.erp_vendor_payables(text) to service_role;
    grant execute on function public.erp_vendor_payable_totals() to service_role;
    grant execute on function public.erp_record_vendor_payment(text, uuid, bigint, date, text, text, jsonb) to service_role;
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
