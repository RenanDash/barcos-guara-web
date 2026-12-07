alter table public.bookings
  add column if not exists payment_method text,
  add column if not exists provider_preference_id text;

update public.bookings
set payment_method = 'pix'
where payment_method is null;

alter table public.bookings
  drop constraint if exists bookings_payment_method_check;
alter table public.bookings
  add constraint bookings_payment_method_check
  check (payment_method is null or payment_method in ('pix', 'credit_card'));

create unique index if not exists bookings_provider_preference_id_unique
  on public.bookings (provider_preference_id)
  where provider_preference_id is not null;

create or replace function public.create_pending_booking_with_method(
  p_client_slug text,
  p_booking jsonb,
  p_booking_id text,
  p_checkout_token text,
  p_expires_at timestamptz,
  p_payment_method text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_payment_method text;
  v_provider_preference_id text;
begin
  if p_payment_method is null or p_payment_method not in ('pix', 'credit_card') then
    raise exception using errcode = '22023', message = 'Forma de pagamento inválida.';
  end if;

  v_result := public.create_pending_booking(
    p_client_slug,
    p_booking,
    p_booking_id,
    p_checkout_token,
    p_expires_at
  );

  update public.bookings
  set payment_method = p_payment_method
  where id = p_booking_id
    and payment_method is null;

  select payment_method, provider_preference_id
  into v_payment_method, v_provider_preference_id
  from public.bookings
  where id = p_booking_id;

  if v_payment_method is distinct from p_payment_method then
    raise exception using errcode = '23505', message = 'Esta reserva já está usando outra forma de pagamento.';
  end if;

  return v_result || jsonb_build_object(
    'paymentMethod', v_payment_method,
    'providerPreferenceId', v_provider_preference_id
  );
end;
$$;

revoke all on function public.create_pending_booking_with_method(text, jsonb, text, text, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.create_pending_booking_with_method(text, jsonb, text, text, timestamptz, text)
  to service_role;
