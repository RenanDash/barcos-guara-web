create sequence if not exists public.bookings_booking_number_seq
  as bigint
  start with 1
  increment by 1
  minvalue 1
  no maxvalue
  no cycle;

alter table public.bookings
  add column if not exists booking_number bigint;

alter table public.bookings
  alter column booking_number
  set default nextval('public.bookings_booking_number_seq'::regclass);

alter sequence public.bookings_booking_number_seq
  owned by public.bookings.booking_number;

create unique index if not exists bookings_booking_number_key
  on public.bookings (booking_number);
