begin;

create or replace function public.erp_order_feed(after_revision bigint default null, revision_only boolean default false)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  current_revision bigint;
  reset_list boolean;
  changed_ids text[] := array[]::text[];
  updated_orders jsonb;
begin
  select revision into current_revision from public.erp_order_revision where singleton;
  if revision_only or after_revision = current_revision then
    return jsonb_build_object('revision', current_revision::text);
  end if;

  reset_list := after_revision is null or after_revision < 0 or after_revision > current_revision;
  if not reset_list then
    changed_ids := array(
      select order_id from public.erp_order_changes
      where revision > after_revision order by revision limit 201
    );
    reset_list := cardinality(changed_ids) > 200;
  end if;

  select coalesce(jsonb_agg(to_jsonb(picked) || jsonb_build_object(
      'invoice_id', invoice.id, 'invoice_number', invoice.invoice_no
    ) order by picked.created_at desc, picked.id), '[]'::jsonb)
  into updated_orders
  from (
    select o.* from public.orders o
    where lower(coalesce(o.doc_type, 'Order')) <> 'quotation'
      and (reset_list or o.id = any(changed_ids))
    order by o.created_at desc, o.id
    limit 1000
  ) picked
  left join lateral (
    select i.id, i.invoice_no from public.invoices i
    where lower(btrim(coalesce(i.status, ''))) not in ('cancelled', 'canceled', 'void')
      and public.erp_invoice_order_refs(i.order_id, i.order_ids) && array[nullif(btrim(picked.order_id), ''), picked.id]
    order by i.created_at nulls last, i.id limit 1
  ) invoice on true;

  return jsonb_build_object(
    'revision', current_revision::text,
    'reset', reset_list,
    'orders', updated_orders,
    'removed', case when reset_list then array[]::text[] else array(
      select id from unnest(changed_ids) as changed(id)
      where not exists (select 1 from jsonb_array_elements(updated_orders) item where item->>'id' = id)
    ) end
  );
end
$$;

notify pgrst, 'reload schema';
commit;
