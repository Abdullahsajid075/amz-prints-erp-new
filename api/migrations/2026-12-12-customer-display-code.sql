begin;

create or replace function public.erp_assign_customer_code()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  name_part text;
  digits text;
  base_code text;
  candidate text;
  suffix integer := 1;
begin
  if new.id = 'cust_walkin' or nullif(btrim(new.customer_code), '') is not null then
    return new;
  end if;

  name_part := trim(both '-' from regexp_replace(upper(coalesce(new.name, '')), '[^[:alnum:]]+', '-', 'g'));
  digits := regexp_replace(coalesce(new.phone, ''), '[^0-9]', '', 'g');
  base_code := coalesce(nullif(name_part, ''), 'CUSTOMER') || '-' ||
    case when length(digits) >= 4 then right(digits, 4) else 'NO-MOBILE' end;
  candidate := base_code;

  perform pg_advisory_xact_lock(hashtext('erp_customer_code'), hashtext(base_code));
  while exists (select 1 from public.customers c where upper(c.customer_code) = candidate) loop
    suffix := suffix + 1;
    candidate := base_code || '-' || suffix;
  end loop;
  new.customer_code := candidate;
  return new;
end;
$$;

drop trigger if exists erp_customer_code_on_insert on public.customers;
create trigger erp_customer_code_on_insert
before insert on public.customers
for each row execute function public.erp_assign_customer_code();

commit;
