create or replace function public.set_booking_payment_confirmed_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.payment_status = 'paid' then
    if tg_op = 'INSERT' then
      new.payment_confirmed_at := coalesce(new.payment_confirmed_at, now());
    elsif old.payment_status is distinct from 'paid' then
      new.payment_confirmed_at := now();
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.set_booking_payment_confirmed_at() from public, anon, authenticated;

create trigger bookings_set_payment_confirmed_at
  before insert or update of payment_status on public.bookings
  for each row execute function public.set_booking_payment_confirmed_at();

create index if not exists bookings_paid_client_confirmed_at
  on public.bookings (client_slug, payment_confirmed_at)
  where payment_status = 'paid';
