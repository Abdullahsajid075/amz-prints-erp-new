begin;

create table if not exists public.erp_order_revision (
  singleton boolean primary key default true check (singleton),
  revision bigint not null default 0
);

insert into public.erp_order_revision (singleton) values (true)
on conflict do nothing;

create table if not exists public.erp_order_changes (
  order_id text primary key,
  revision bigint not null
);

create index if not exists erp_order_changes_revision_idx
  on public.erp_order_changes (revision);

alter table public.erp_order_revision enable row level security;
alter table public.erp_order_changes enable row level security;
revoke all on public.erp_order_revision, public.erp_order_changes from public;

-- Invoice links may hold either the internal order ID or the displayed order number.
create or replace function public.erp_invoice_order_refs(link text, links jsonb)
returns text[]
language plpgsql immutable
set search_path = ''
as $$
declare
  refs text[] := array_remove(array[nullif(btrim(link), '')], null);
  raw_links text;
begin
  if jsonb_typeof(links) = 'string' then
    raw_links := links #>> '{}';
    if left(ltrim(raw_links), 1) = '[' then
      begin
        links := raw_links::jsonb;
      exception when invalid_text_representation then
        null;
      end;
    end if;
    if jsonb_typeof(links) = 'string' then
      return refs || regexp_split_to_array(btrim(raw_links), '\s*[,|]\s*');
    end if;
  end if;
  if jsonb_typeof(links) = 'array' then
    return refs || array(select btrim(value) from jsonb_array_elements_text(links));
  end if;
  return refs;
end
$$;

create index if not exists erp_invoice_order_refs_idx on public.invoices
  using gin (public.erp_invoice_order_refs(order_id, order_ids));
create index if not exists erp_orders_sync_created_idx on public.orders (created_at desc, id);

create or replace function public.erp_record_order_change()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  refs text[] := array[]::text[];
  ids text[];
  next_revision bigint;
begin
  if tg_table_name = 'orders' then
    if tg_op = 'UPDATE' and new is not distinct from old then return null; end if;
    if tg_op <> 'INSERT' then refs := array_append(refs, old.id); end if;
    if tg_op <> 'DELETE' then refs := array_append(refs, new.id); end if;
    ids := refs;
  else
    if tg_op = 'UPDATE' and
      (new.order_id, new.order_ids, new.invoice_no) is not distinct from
      (old.order_id, old.order_ids, old.invoice_no) then return null; end if;
    if tg_op <> 'INSERT' then
      refs := refs || public.erp_invoice_order_refs(old.order_id, old.order_ids);
    end if;
    if tg_op <> 'DELETE' then
      refs := refs || public.erp_invoice_order_refs(new.order_id, new.order_ids);
    end if;
    if cardinality(refs) = 0 then return null; end if;
    ids := array(select id from public.orders where id = any(refs) or order_id = any(refs));
  end if;
  if cardinality(ids) = 0 then return null; end if;

  -- A transactional counter keeps commit order, including overlapping writes.
  update public.erp_order_revision set revision = revision + 1
    where singleton returning revision into next_revision;
  insert into public.erp_order_changes (order_id, revision)
    select distinct unnest(ids), next_revision
    on conflict (order_id) do update set revision = excluded.revision;
  return null;
end
$$;

drop trigger if exists erp_order_change on public.orders;
create trigger erp_order_change after insert or update or delete on public.orders
  for each row execute function public.erp_record_order_change();

drop trigger if exists erp_invoice_order_change on public.invoices;
create trigger erp_invoice_order_change after insert or update or delete on public.invoices
  for each row execute function public.erp_record_order_change();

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
    where public.erp_invoice_order_refs(i.order_id, i.order_ids) && array[nullif(btrim(picked.order_id), ''), picked.id]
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

revoke all on function public.erp_record_order_change() from public;
revoke all on function public.erp_order_feed(bigint, boolean) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.erp_order_feed(bigint, boolean) to service_role;
  end if;
end
$$;

notify pgrst, 'reload schema';
commit;
