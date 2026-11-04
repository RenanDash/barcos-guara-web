create table if not exists public.mercadopago_connections (
  client_slug varchar(80) primary key references public.clients (slug) on delete cascade,
  mp_user_id text not null,
  access_token text not null,
  refresh_token text not null,
  token_expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);

alter table public.mercadopago_connections enable row level security;
revoke all on public.mercadopago_connections from public, anon, authenticated;
grant all on public.mercadopago_connections to service_role;

create table if not exists public.mercadopago_oauth_states (
  state text primary key,
  client_slug varchar(80) not null references public.clients (slug) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  code_verifier text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.mercadopago_oauth_states enable row level security;
revoke all on public.mercadopago_oauth_states from public, anon, authenticated;
grant all on public.mercadopago_oauth_states to service_role;

alter table public.bookings
  add column if not exists customer_email text not null default '',
  add column if not exists payment_status text not null default 'not_required',
  add column if not exists payment_amount numeric(12, 2),
  add column if not exists payment_expires_at timestamptz,
  add column if not exists provider_payment_id text,
  add column if not exists checkout_token text;

alter table public.bookings
  drop constraint if exists bookings_payment_status_check;
alter table public.bookings
  add constraint bookings_payment_status_check
  check (payment_status in (
    'not_required', 'pending', 'paid', 'failed', 'expired', 'refunded', 'refund_pending'
  ));

create unique index if not exists bookings_provider_payment_id_unique
  on public.bookings (provider_payment_id)
  where provider_payment_id is not null;
create unique index if not exists bookings_checkout_token_unique
  on public.bookings (checkout_token)
  where checkout_token is not null;
create index if not exists bookings_pending_expiration
  on public.bookings (payment_expires_at)
  where payment_status = 'pending';

create or replace function public.create_pending_booking(
  p_client_slug text,
  p_booking jsonb,
  p_booking_id text,
  p_checkout_token text,
  p_expires_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_schedule jsonb;
  v_trip jsonb;
  v_trip_kind text;
  v_schedule_key text;
  v_date date;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_passengers integer;
  v_capacity integer;
  v_booked integer;
  v_price text;
  v_amount_text text;
  v_total numeric(12, 2);
  v_existing public.bookings%rowtype;
begin
  if jsonb_typeof(p_booking) <> 'object'
    or coalesce(p_booking->>'kind', '') not in ('weekly', 'tour', 'special')
    or coalesce(p_booking->>'tripId', '') = ''
    or coalesce(p_booking->>'date', '') !~ '^\d{4}-\d{2}-\d{2}$'
    or coalesce(p_booking->>'nome', '') = ''
    or length(p_booking->>'nome') > 180
    or coalesce(p_booking->>'telefone', '') = ''
    or length(p_booking->>'telefone') > 80
    or coalesce(p_booking->>'email', '') !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or length(p_booking->>'email') > 254
    or coalesce(p_booking->>'passageiros', '') !~ '^[1-9]\d{0,3}$'
    or coalesce(p_booking->>'observacao', '') <> ''
       and jsonb_typeof(p_booking->'observacao') <> 'string'
    or length(coalesce(p_booking->>'observacao', '')) > 5000
    or coalesce(p_booking_id, '') = ''
    or coalesce(p_checkout_token, '') = ''
    or p_expires_at <= now()
    or p_expires_at > now() + interval '16 minutes'
  then
    raise exception using errcode = '22023', message = 'Dados da reserva inválidos.';
  end if;

  update public.bookings
  set payment_status = 'expired'
  where client_slug = p_client_slug
    and payment_status = 'pending'
    and payment_expires_at <= now();

  select * into v_existing
  from public.bookings
  where id = p_booking_id;

  if found then
    if v_existing.client_slug <> p_client_slug
      or v_existing.trip_id <> p_booking->>'tripId'
      or v_existing.trip_kind <> p_booking->>'kind'
      or v_existing.travel_date <> (p_booking->>'date')::date
      or lower(v_existing.customer_email) <> lower(p_booking->>'email')
      or v_existing.customer_phone <> p_booking->>'telefone'
      or v_existing.passengers <> (p_booking->>'passageiros')::integer
    then
      raise exception using errcode = '23505', message = 'Esta tentativa de pagamento já foi utilizada.';
    end if;

    return jsonb_build_object(
      'id', v_existing.id,
      'amount', v_existing.payment_amount,
      'status', v_existing.payment_status,
      'expiresAt', v_existing.payment_expires_at,
      'providerPaymentId', v_existing.provider_payment_id,
      'checkoutToken', v_existing.checkout_token
    );
  end if;

  v_date := (p_booking->>'date')::date;
  v_passengers := (p_booking->>'passageiros')::integer;
  if v_date < v_today or v_date > v_today + 10 then
    raise exception using errcode = '22023', message = 'A data está fora do período permitido.';
  end if;

  v_trip_kind := p_booking->>'kind';
  v_schedule_key := case v_trip_kind
    when 'tour' then 'tours'
    else v_trip_kind
  end;

  select config into v_schedule
  from public.schedules
  where client_slug = p_client_slug
  for update;

  if v_schedule is null then
    raise exception using errcode = 'P0002', message = 'Horários não encontrados.';
  end if;

  select trip into v_trip
  from jsonb_array_elements(coalesce(v_schedule->v_schedule_key, '[]'::jsonb)) as trips(trip)
  where trip->>'id' = p_booking->>'tripId'
    and (
      (v_trip_kind = 'special' and trip->>'date' = p_booking->>'date')
      or (
        v_trip_kind <> 'special'
        and coalesce(trip->'daysOfWeek', '[]'::jsonb)
          @> jsonb_build_array(extract(dow from v_date)::integer)
      )
    )
  limit 1;

  if v_trip is null
    or v_trip->>'route' is distinct from p_booking->>'route'
    or v_trip->>'departure' is distinct from p_booking->>'departure'
    or v_trip->>'price' is distinct from p_booking->>'price'
  then
    raise exception using errcode = '22023', message = 'A viagem selecionada não está disponível nesta data.';
  end if;

  if coalesce(v_trip->>'capacity', '') !~ '^[1-9]\d{0,3}$' then
    raise exception using errcode = '22023', message = 'A capacidade da viagem está inválida.';
  end if;
  v_capacity := (v_trip->>'capacity')::integer;
  if v_capacity > 1000 or v_passengers > v_capacity then
    raise exception using errcode = '22023', message = 'A quantidade de passageiros excede a capacidade da embarcação.';
  end if;

  select coalesce(sum(passengers), 0)::integer into v_booked
  from public.bookings
  where client_slug = p_client_slug
    and trip_id = p_booking->>'tripId'
    and trip_kind = v_trip_kind
    and travel_date = v_date
    and (
      payment_status in ('not_required', 'paid')
      or (payment_status = 'pending' and payment_expires_at > now())
    );

  if v_booked + v_passengers > v_capacity then
    raise exception using errcode = 'P0001', message = 'Não há vagas suficientes nesta viagem.';
  end if;

  v_price := coalesce(v_trip->>'price', '');
  v_amount_text := replace(
    replace(regexp_replace(v_price, '[^0-9,.-]', '', 'g'), '.', ''),
    ',',
    '.'
  );
  if v_amount_text !~ '^[0-9]+(\.[0-9]{1,2})?$' then
    raise exception using errcode = '22023', message = 'O valor da viagem está inválido.';
  end if;

  v_total := round(v_amount_text::numeric * v_passengers, 2);
  if v_total <= 0 or v_total > 100000 then
    raise exception using errcode = '22023', message = 'O total da reserva está fora do limite permitido.';
  end if;

  insert into public.bookings (
    id, client_slug, trip_id, trip_kind, travel_date, route, departure, price,
    customer_name, customer_phone, customer_email, passengers, notes,
    payment_status, payment_amount, payment_expires_at, checkout_token
  ) values (
    p_booking_id, p_client_slug, p_booking->>'tripId', v_trip_kind, v_date,
    p_booking->>'route', (p_booking->>'departure')::time, p_booking->>'price',
    p_booking->>'nome', p_booking->>'telefone', lower(btrim(p_booking->>'email')),
    v_passengers, coalesce(p_booking->>'observacao', ''),
    'pending', v_total, p_expires_at, p_checkout_token
  );

  return jsonb_build_object(
    'id', p_booking_id,
    'amount', v_total,
    'status', 'pending',
    'expiresAt', p_expires_at,
    'providerPaymentId', null,
    'checkoutToken', p_checkout_token
  );
end;
$$;

revoke all on function public.create_pending_booking(text, jsonb, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.create_pending_booking(text, jsonb, text, text, timestamptz)
  to service_role;

create or replace function public.settle_pix_payment(
  p_booking_id text,
  p_provider_payment_id text,
  p_status text,
  p_amount numeric,
  p_external_reference text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings%rowtype;
  v_capacity integer;
  v_booked integer;
begin
  select * into v_booking
  from public.bookings
  where id = p_booking_id
  for update;

  if not found
    or v_booking.provider_payment_id is distinct from p_provider_payment_id
    or p_external_reference is distinct from p_booking_id
    or v_booking.payment_amount is distinct from p_amount
  then
    return false;
  end if;

  if p_status in ('refunded', 'charged_back') then
    update public.bookings
    set payment_status = 'refunded'
    where id = p_booking_id;
    return true;
  end if;

  if v_booking.payment_status = 'paid' then
    return true;
  end if;

  if p_status in ('rejected', 'cancelled') then
    update public.bookings
    set payment_status = 'failed'
    where id = p_booking_id;
    return true;
  end if;

  if p_status <> 'approved' then
    return true;
  end if;

  if v_booking.payment_status <> 'pending'
    or v_booking.payment_expires_at <= now()
  then
    return false;
  end if;

  perform 1
  from public.schedules
  where client_slug = v_booking.client_slug
  for update;

  select coalesce((trip->>'capacity')::integer, 0) into v_capacity
  from public.schedules s
  cross join lateral jsonb_array_elements(
    coalesce(s.config->case when v_booking.trip_kind = 'tour' then 'tours' else v_booking.trip_kind end, '[]'::jsonb)
  ) as trips(trip)
  where s.client_slug = v_booking.client_slug
    and trip->>'id' = v_booking.trip_id
  limit 1;

  select coalesce(sum(passengers), 0)::integer into v_booked
  from public.bookings
  where client_slug = v_booking.client_slug
    and trip_id = v_booking.trip_id
    and trip_kind = v_booking.trip_kind
    and travel_date = v_booking.travel_date
    and id <> p_booking_id
    and (
      payment_status in ('not_required', 'paid')
      or (payment_status = 'pending' and payment_expires_at > now())
    );

  if v_capacity < 1 or v_booked + v_booking.passengers > v_capacity then
    return false;
  end if;

  update public.bookings
  set payment_status = 'paid'
  where id = p_booking_id;
  return true;
end;
$$;

revoke all on function public.settle_pix_payment(text, text, text, numeric, text)
  from public, anon, authenticated;
grant execute on function public.settle_pix_payment(text, text, text, numeric, text)
  to service_role;
