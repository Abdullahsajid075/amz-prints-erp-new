create unique index if not exists orders_short_tracking_unique
on public.orders (upper(tracking_number))
where tracking_number ~* '^[0-9]{2}[A-Z]{3}$';
