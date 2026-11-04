update public.bookings
set customer_email = lower(btrim(customer_email))
where customer_email <> '';

create index if not exists bookings_customer_email
  on public.bookings (customer_email, travel_date desc)
  where customer_email <> '';

create or replace function public.is_verified_customer_email(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users
    where id = (select auth.uid())
      and email_confirmed_at is not null
      and lower(email) = lower(p_email)
  );
$$;

revoke all on function public.is_verified_customer_email(text) from public, anon;
grant execute on function public.is_verified_customer_email(text) to authenticated;

create policy "Customers can read bookings for their verified email"
  on public.bookings for select to authenticated
  using (public.is_verified_customer_email(customer_email));
