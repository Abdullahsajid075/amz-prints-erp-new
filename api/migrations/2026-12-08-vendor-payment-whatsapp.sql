begin;

alter table public.payments add column if not exists vendor_whatsapp jsonb;

create or replace function public.erp_pay_purchase_bill(
  p_purchase_id text, p_payment_id text, p_amount numeric,
  p_date text, p_method text, p_notes text
) returns jsonb
language plpgsql set search_path = pg_catalog, public
as $$
declare
  purchase public.purchases%rowtype;
  vendor public.vendors%rowtype;
  receipt public.payments%rowtype;
  reference text;
  paid_after numeric;
begin
  select * into purchase from public.purchases where id = p_purchase_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Purchase not found.';
  end if;
  reference := coalesce(nullif(purchase.purchase_no, ''), purchase.id);

  select * into receipt from public.payments where id = p_payment_id;
  if found then
    if receipt.category <> 'Vendor Payment' or receipt.ref_id is distinct from reference
      or receipt.amount is distinct from p_amount or receipt.customer_id is distinct from coalesce(purchase.vendor_id, '')
      or receipt.date is distinct from p_date or receipt.method is distinct from p_method
      or receipt.notes is distinct from coalesce(nullif(p_notes, ''), 'PO ' || reference) then
      raise exception using errcode = 'PT409', message = 'That payment reference was already used.';
    end if;
    return jsonb_build_object('purchase', to_jsonb(purchase), 'payment', to_jsonb(receipt));
  end if;

  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception using errcode = '22023', message = 'Enter a valid payment amount.';
  end if;
  if coalesce(purchase.status, '') ~* 'cancel|void|revers|fully[[:space:]]*paid|^paid$'
    or p_amount > round(coalesce(purchase.total, 0) - coalesce(purchase.paid_amount, 0), 2) then
    raise exception using errcode = 'PT409', message = 'The payment exceeds the current purchase balance.';
  end if;
  if coalesce(btrim(purchase.vendor_id), '') <> '' then
    select * into vendor from public.vendors where id = purchase.vendor_id;
  elsif coalesce(btrim(purchase.vendor_name), '') <> '' then
    select v.* into vendor from public.vendors v
    where lower(btrim(v.name)) = lower(btrim(purchase.vendor_name))
      and not exists (select 1 from public.vendors other
        where other.id <> v.id and lower(btrim(other.name)) = lower(btrim(v.name)));
  end if;

  paid_after := least(purchase.total, coalesce(purchase.paid_amount, 0) + p_amount);
  update public.purchases set paid_amount = paid_after
    where id = purchase.id returning * into purchase;
  insert into public.payments (
    id, date, type, category, ref_id, customer_id, customer_name, party_phone,
    amount, method, notes, balance_due, total_amount
  ) values (
    p_payment_id, p_date, 'outflow', 'Vendor Payment', reference,
    coalesce(purchase.vendor_id, ''), coalesce(vendor.name, purchase.vendor_name, ''), coalesce(vendor.phone, ''),
    p_amount, p_method, coalesce(nullif(p_notes, ''), 'PO ' || reference),
    greatest(0, purchase.total - paid_after), purchase.total
  ) returning * into receipt;
  return jsonb_build_object('purchase', to_jsonb(purchase), 'payment', to_jsonb(receipt));
end;
$$;

revoke all on function public.erp_pay_purchase_bill(text, text, numeric, text, text, text) from public;
do $$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    revoke execute on function public.erp_pay_purchase_bill(text, text, numeric, text, text, text) from anon, authenticated;
    grant execute on function public.erp_pay_purchase_bill(text, text, numeric, text, text, text) to service_role;
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
