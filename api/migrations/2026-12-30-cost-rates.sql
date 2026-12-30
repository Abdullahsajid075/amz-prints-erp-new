-- Phase 1 of product costing: cost rates and purchase prices.
-- Take a backup first (Settings > System). Safe to run again: it only adds, and never
-- changes or removes a table, column or row that is already there.
begin;

do $$
begin
  if to_regclass('public.products') is null or to_regclass('public.settings') is null then
    raise exception 'This is not the ERP database: the products or settings table is missing. Nothing was changed.';
  end if;
end
$$;

-- Paper and other material, by the sheet that goes in the machine.
create table if not exists public.cost_materials (
  id text primary key,
  name text not null check (btrim(name) <> ''),
  gsm numeric(8,2) check (gsm > 0),
  sheet_size text not null check (btrim(sheet_size) <> ''),
  sheet_price numeric(14,4) not null check (sheet_price > 0),
  stock_product_id text not null default '',
  active boolean not null default true,
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index if not exists cost_materials_once_idx
  on public.cost_materials (lower(name), coalesce(gsm, 0), lower(sheet_size));

create table if not exists public.cost_printing_rates (
  id text primary key,
  machine text not null check (btrim(machine) <> ''),
  sheet_size text not null check (btrim(sheet_size) <> ''),
  color_mode text not null check (btrim(color_mode) <> ''),
  rate_per_side numeric(14,4) not null check (rate_per_side > 0),
  setup_charge numeric(14,4) not null default 0 check (setup_charge >= 0),
  active boolean not null default true,
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index if not exists cost_printing_rates_once_idx
  on public.cost_printing_rates (lower(machine), lower(sheet_size), lower(color_mode));

create table if not exists public.cost_finishing_rates (
  id text primary key,
  name text not null check (btrim(name) <> ''),
  charged_per text not null check (charged_per in ('order', 'sheet', 'piece')),
  rate numeric(14,4) not null check (rate > 0),
  active boolean not null default true,
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index if not exists cost_finishing_rates_once_idx
  on public.cost_finishing_rates (lower(name), charged_per);

-- id is the product's id. An empty price means it was removed on purpose.
create table if not exists public.product_purchase_prices (
  id text primary key,
  price numeric(14,4) check (price >= 0),
  updated_by text not null default '',
  updated_at timestamptz not null default now()
);

-- Copies the purchase prices saved so far. The old list in settings stays as it is.
insert into public.product_purchase_prices (id, price, updated_by, updated_at)
select entry.key, round((entry.value #>> '{}')::numeric, 4), 'copied from settings', coalesce(s.updated_at, now())
from (select value, updated_at from public.settings where key = 'product_costs' and jsonb_typeof(value) = 'object') s
cross join lateral jsonb_each(s.value) as entry
where jsonb_typeof(entry.value) = 'number' and (entry.value #>> '{}')::numeric > 0
on conflict (id) do nothing;

-- Only the ERP server may read these tables. It decides who sees a cost.
do $$
declare
  t text;
  r text;
begin
  foreach t in array array['cost_materials', 'cost_printing_rates', 'cost_finishing_rates', 'product_purchase_prices'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public', t);
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on public.%I from %I', t, r);
      end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant select, insert, update on public.%I to service_role', t);
    end if;
  end loop;
end
$$;

notify pgrst, 'reload schema';
commit;

-- What you should see: the number of purchase prices copied.
select count(*) as purchase_prices_copied from public.product_purchase_prices;
