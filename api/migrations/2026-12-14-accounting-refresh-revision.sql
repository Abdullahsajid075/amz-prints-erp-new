begin;

create or replace function public.erp_bump_accounting_revision()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  update public.erp_order_revision set revision = revision + 1 where singleton;
  return null;
end;
$$;
revoke all on function public.erp_bump_accounting_revision() from public;

do $$
declare
  name text;
begin
  foreach name in array array['invoices', 'payments', 'expenses', 'purchases', 'customers', 'tasks', 'internal_tasks'] loop
    if to_regclass(format('public.%I', name)) is not null then
      execute format('drop trigger if exists erp_accounting_revision on public.%I', name);
      execute format('create trigger erp_accounting_revision after insert or update or delete on public.%I for each statement execute function public.erp_bump_accounting_revision()', name);
    end if;
  end loop;
end;
$$;

commit;
