create table if not exists public.company_assets (
  id text primary key,
  name text not null,
  category text not null,
  quantity integer not null check (quantity > 0),
  purchase_date date,
  purchase_cost numeric(14,2) not null check (purchase_cost >= 0),
  supplier text not null default '',
  slip_name text not null default '',
  slip_data text not null default '',
  created_at timestamptz not null default now()
);
alter table public.company_assets enable row level security;
revoke all on public.company_assets from public;
grant select, insert on public.company_assets to service_role;
notify pgrst, 'reload schema';
