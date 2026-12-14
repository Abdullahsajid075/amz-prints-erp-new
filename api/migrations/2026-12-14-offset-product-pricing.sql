begin;
alter table public.products add column if not exists offset_pricing jsonb;
notify pgrst, 'reload schema';
commit;
