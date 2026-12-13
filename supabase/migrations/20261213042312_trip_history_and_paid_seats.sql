alter table public.bookings
  add column if not exists capacity_snapshot integer,
  add column if not exists payment_type text,
  add column if not exists payment_confirmed_by uuid references auth.users (id) on delete set null,
  add column if not exists payment_confirmed_at timestamptz;

alter table public.bookings
  add constraint bookings_capacity_snapshot_check
  check (capacity_snapshot is null or capacity_snapshot between 1 and 1000);

alter table public.bookings
  add constraint bookings_payment_type_check
  check (payment_type is null or payment_type in (
    'pix', 'credit_card', 'debit_card', 'cash', 'other', 'card_unknown'
  ));

drop policy if exists "Managers can import their bookings" on public.bookings;
create policy "Managers can import unpaid bookings"
  on public.bookings for insert to authenticated
  with check (
    public.is_manager_for(client_slug)
    and payment_status = 'not_required'
    and payment_type is null
    and payment_confirmed_by is null
  );

update public.bookings b
set payment_type = case
  when b.payment_method = 'pix' then 'pix'
  when b.payment_method = 'credit_card' then 'card_unknown'
  else null
end
where b.payment_status = 'paid'
  and b.payment_type is null;

update public.bookings b
set capacity_snapshot = (
  select case
    when coalesce(trips.trip->>'capacity', '') ~ '^[1-9][0-9]{0,3}$'
      then case
        when (trips.trip->>'capacity')::integer <= 1000
          then (trips.trip->>'capacity')::integer
        else null
      end
    else null
  end
  from public.schedules s
  cross join lateral jsonb_array_elements(
    coalesce(
      s.config->case when b.trip_kind = 'tour' then 'tours' else b.trip_kind end,
      '[]'::jsonb
    )
  ) as trips(trip)
  where s.client_slug = b.client_slug
    and trips.trip->>'id' = b.trip_id
    and (
      (b.trip_kind = 'special' and trips.trip->>'date' = b.travel_date::text)
      or (
        b.trip_kind <> 'special'
        and coalesce(trips.trip->'daysOfWeek', '[]'::jsonb)
          @> jsonb_build_array(extract(dow from b.travel_date)::integer)
      )
    )
  limit 1
)
where b.capacity_snapshot is null;

create index bookings_paid_client_travel_date
  on public.bookings (client_slug, travel_date)
  where payment_status = 'paid';

create table public.booking_seats (
  booking_id varchar(80) not null references public.bookings (id) on delete cascade,
  client_slug varchar(80) not null references public.clients (slug) on delete cascade,
  trip_id varchar(80) not null,
  trip_kind varchar(20) not null check (trip_kind in ('weekly', 'tour', 'special')),
  travel_date date not null,
  passenger_number integer not null check (passenger_number > 0),
  seat_number integer not null check (seat_number > 0),
  released_at timestamptz,
  primary key (booking_id, passenger_number)
);

create unique index booking_seats_active_trip_seat_unique
  on public.booking_seats (client_slug, trip_id, trip_kind, travel_date, seat_number)
  where released_at is null;

create index booking_seats_client_trip_date
  on public.booking_seats (client_slug, travel_date, trip_id);

alter table public.booking_seats enable row level security;
revoke all on public.booking_seats from public, anon, authenticated;
grant select on public.booking_seats to authenticated;

create policy "Managers can read their booking seats"
  on public.booking_seats for select to authenticated
  using (public.is_manager_for(client_slug));

with active_bookings as (
  select b.*
  from public.bookings b
  where b.payment_status in ('not_required', 'paid')
    or (b.payment_status = 'pending' and b.payment_expires_at > now())
),
expanded_passengers as (
  select
    b.id as booking_id,
    b.client_slug,
    b.trip_id,
    b.trip_kind,
    b.travel_date,
    passenger.passenger_number,
    row_number() over (
      partition by b.client_slug, b.trip_id, b.trip_kind, b.travel_date
      order by b.created_at, b.id, passenger.passenger_number
    )::integer as seat_number
  from active_bookings b
  cross join lateral generate_series(1, b.passengers) as passenger(passenger_number)
)
insert into public.booking_seats (
  booking_id, client_slug, trip_id, trip_kind, travel_date, passenger_number, seat_number
)
select
  booking_id, client_slug, trip_id, trip_kind, travel_date, passenger_number, seat_number
from expanded_passengers;

create or replace function public.snapshot_booking_capacity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_schedule jsonb;
  v_schedule_key text;
  v_trip jsonb;
  v_capacity integer;
begin
  if new.capacity_snapshot is not null then
    return new;
  end if;

  v_schedule_key := case new.trip_kind
    when 'tour' then 'tours'
    else new.trip_kind
  end;

  select config into v_schedule
  from public.schedules
  where client_slug = new.client_slug
  for update;

  if v_schedule is null then
    return new;
  end if;

  select trip into v_trip
  from jsonb_array_elements(coalesce(v_schedule->v_schedule_key, '[]'::jsonb)) as trips(trip)
  where trip->>'id' = new.trip_id
    and (
      (new.trip_kind = 'special' and trip->>'date' = new.travel_date::text)
      or (
        new.trip_kind <> 'special'
        and coalesce(trip->'daysOfWeek', '[]'::jsonb)
          @> jsonb_build_array(extract(dow from new.travel_date)::integer)
      )
    )
  limit 1;

  if coalesce(v_trip->>'capacity', '') ~ '^[1-9][0-9]{0,3}$' then
    v_capacity := (v_trip->>'capacity')::integer;
    if v_capacity <= 1000 then
      new.capacity_snapshot := v_capacity;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.snapshot_booking_capacity() from public, anon, authenticated;

create trigger bookings_snapshot_capacity_before_insert
  before insert on public.bookings
  for each row execute function public.snapshot_booking_capacity();

create or replace function public.allocate_booking_seats()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seat_limit integer;
  v_seats integer[];
begin
  if not (
    new.payment_status in ('not_required', 'paid')
    or (new.payment_status = 'pending' and new.payment_expires_at > now())
  ) then
    return new;
  end if;

  perform 1
  from public.schedules
  where client_slug = new.client_slug
  for update;

  update public.booking_seats seats
  set released_at = now()
  from public.bookings bookings
  where seats.booking_id = bookings.id
    and seats.client_slug = new.client_slug
    and seats.trip_id = new.trip_id
    and seats.trip_kind = new.trip_kind
    and seats.travel_date = new.travel_date
    and seats.released_at is null
    and bookings.payment_status = 'pending'
    and bookings.payment_expires_at <= now();

  v_seat_limit := coalesce(new.capacity_snapshot, 1000);

  select array_agg(available.seat_number order by available.seat_number)
  into v_seats
  from (
    select candidates.seat_number
    from generate_series(1, v_seat_limit) as candidates(seat_number)
    where not exists (
      select 1
      from public.booking_seats seats
      where seats.client_slug = new.client_slug
        and seats.trip_id = new.trip_id
        and seats.trip_kind = new.trip_kind
        and seats.travel_date = new.travel_date
        and seats.seat_number = candidates.seat_number
        and seats.released_at is null
    )
    order by candidates.seat_number
    limit new.passengers
  ) as available;

  if coalesce(cardinality(v_seats), 0) <> new.passengers then
    raise exception using errcode = 'P0001', message = 'Não há lugares disponíveis nesta viagem.';
  end if;

  insert into public.booking_seats (
    booking_id, client_slug, trip_id, trip_kind, travel_date, passenger_number, seat_number
  )
  select
    new.id,
    new.client_slug,
    new.trip_id,
    new.trip_kind,
    new.travel_date,
    assigned.passenger_number::integer,
    assigned.seat_number
  from unnest(v_seats) with ordinality as assigned(seat_number, passenger_number);

  return new;
end;
$$;

revoke all on function public.allocate_booking_seats() from public, anon, authenticated;

create trigger bookings_allocate_seats_after_insert
  after insert on public.bookings
  for each row execute function public.allocate_booking_seats();

create or replace function public.release_booking_seats()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (
    new.payment_status in ('not_required', 'paid')
    or (new.payment_status = 'pending' and new.payment_expires_at > now())
  ) then
    update public.booking_seats
    set released_at = coalesce(released_at, now())
    where booking_id = new.id
      and released_at is null;
  end if;

  return new;
end;
$$;

revoke all on function public.release_booking_seats() from public, anon, authenticated;

create trigger bookings_release_seats_after_update
  after update of payment_status, payment_expires_at on public.bookings
  for each row execute function public.release_booking_seats();

drop function if exists public.settle_pix_payment(text, text, text, numeric, text);

create or replace function public.settle_pix_payment(
  p_booking_id text,
  p_provider_payment_id text,
  p_status text,
  p_amount numeric,
  p_external_reference text,
  p_payment_type text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings%rowtype;
  v_assigned integer;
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

  if p_status is distinct from 'approved' then
    return true;
  end if;

  if v_booking.payment_status <> 'pending'
    or v_booking.payment_expires_at is null
    or v_booking.payment_expires_at <= now()
    or p_payment_type is null
    or p_payment_type not in ('pix', 'credit_card', 'debit_card')
    or (v_booking.payment_method = 'pix' and p_payment_type <> 'pix')
    or (
      v_booking.payment_method = 'credit_card'
      and p_payment_type not in ('credit_card', 'debit_card')
    )
  then
    return false;
  end if;

  perform 1
  from public.schedules
  where client_slug = v_booking.client_slug
  for update;

  select count(*)::integer into v_assigned
  from public.booking_seats
  where booking_id = v_booking.id
    and released_at is null;

  if v_assigned <> v_booking.passengers then
    return false;
  end if;

  update public.bookings
  set payment_status = 'paid',
      payment_type = p_payment_type
  where id = p_booking_id;
  return true;
end;
$$;

revoke all on function public.settle_pix_payment(text, text, text, numeric, text, text)
  from public, anon, authenticated;
grant execute on function public.settle_pix_payment(text, text, text, numeric, text, text)
  to service_role;

create or replace function public.record_manager_paid_seat(
  p_client_slug text,
  p_trip_id text,
  p_trip_kind text,
  p_travel_date date,
  p_seat_number integer,
  p_customer_name text,
  p_payment_type text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_schedule jsonb;
  v_schedule_key text;
  v_trip jsonb;
  v_existing public.bookings%rowtype;
  v_capacity integer;
  v_price text;
  v_amount_text text;
  v_payment_amount numeric(12, 2);
  v_booking_id text;
  v_created_at timestamptz := now();
begin
  if not public.is_manager_for(p_client_slug) then
    raise exception using errcode = '42501', message = 'Sua conta não pode confirmar pagamentos deste cliente.';
  end if;

  if coalesce(p_trip_id, '') = ''
    or p_trip_kind is null
    or p_trip_kind not in ('weekly', 'tour', 'special')
    or p_travel_date is null
    or p_seat_number is null
    or p_seat_number < 1
    or length(coalesce(p_customer_name, '')) > 180
    or (
      p_payment_type is not null
      and p_payment_type not in ('pix', 'credit_card', 'debit_card', 'cash', 'other')
    )
  then
    raise exception using errcode = '22023', message = 'Dados do pagamento manual inválidos.';
  end if;

  perform pg_advisory_xact_lock(
    hashtext(concat_ws('|', p_client_slug, p_trip_id, p_trip_kind, p_travel_date::text))
  );

  select config into v_schedule
  from public.schedules
  where client_slug = p_client_slug
  for update;

  v_schedule_key := case p_trip_kind
    when 'tour' then 'tours'
    else p_trip_kind
  end;

  if p_travel_date < (now() at time zone 'America/Sao_Paulo')::date
    and not exists (
      select 1
      from public.bookings
      where client_slug = p_client_slug
        and trip_id = p_trip_id
        and trip_kind = p_trip_kind
        and travel_date = p_travel_date
    )
  then
    raise exception using errcode = 'P0002', message = 'Não há histórico registrado para confirmar uma passagem nesta data.';
  end if;

  if v_schedule is not null then
    select trip into v_trip
    from jsonb_array_elements(coalesce(v_schedule->v_schedule_key, '[]'::jsonb)) as trips(trip)
    where trip->>'id' = p_trip_id
      and (
        (p_trip_kind = 'special' and trip->>'date' = p_travel_date::text)
        or (
          p_trip_kind <> 'special'
          and coalesce(trip->'daysOfWeek', '[]'::jsonb)
            @> jsonb_build_array(extract(dow from p_travel_date)::integer)
        )
      )
    limit 1;
  end if;

  if p_travel_date < (now() at time zone 'America/Sao_Paulo')::date
    and v_trip is not null
    and exists (
      select 1
      from public.bookings
      where client_slug = p_client_slug
        and trip_id = p_trip_id
        and trip_kind = p_trip_kind
        and travel_date = p_travel_date
    )
  then
    v_trip := null;
  end if;

  if v_trip is not null then
    if coalesce(v_trip->>'capacity', '') !~ '^[1-9][0-9]{0,3}$' then
      raise exception using errcode = '22023', message = 'A capacidade da viagem está inválida.';
    end if;
    v_capacity := (v_trip->>'capacity')::integer;
    if v_capacity > 1000 then
      raise exception using errcode = '22023', message = 'A capacidade da viagem está inválida.';
    end if;
    v_price := coalesce(v_trip->>'price', '');
  else
    select * into v_existing
    from public.bookings
    where client_slug = p_client_slug
      and trip_id = p_trip_id
      and trip_kind = p_trip_kind
      and travel_date = p_travel_date
    order by created_at, id
    limit 1;

    if not found then
      raise exception using errcode = 'P0002', message = 'A viagem não está mais cadastrada e não há histórico para validá-la.';
    end if;

    v_capacity := v_existing.capacity_snapshot;
    v_price := v_existing.price;
    if v_capacity is null then
      select max(seat_number) into v_capacity
      from public.booking_seats
      where client_slug = p_client_slug
        and trip_id = p_trip_id
        and trip_kind = p_trip_kind
        and travel_date = p_travel_date;
    end if;
  end if;

  if v_capacity is null or v_capacity < 1 or p_seat_number > v_capacity then
    raise exception using errcode = '22023', message = 'A capacidade histórica desta viagem não permite confirmar esse lugar.';
  end if;

  if p_trip_kind = 'special' and v_trip is not null
    and v_trip->>'route' is null
  then
    raise exception using errcode = '22023', message = 'A viagem está sem rota cadastrada.';
  end if;

  update public.bookings
  set payment_status = 'expired'
  where client_slug = p_client_slug
    and trip_id = p_trip_id
    and trip_kind = p_trip_kind
    and travel_date = p_travel_date
    and payment_status = 'pending'
    and payment_expires_at <= now();

  if exists (
    select 1
    from public.booking_seats
    where client_slug = p_client_slug
      and trip_id = p_trip_id
      and trip_kind = p_trip_kind
      and travel_date = p_travel_date
      and seat_number = p_seat_number
      and released_at is null
  ) then
    raise exception using errcode = 'P0001', message = 'Esse lugar já foi ocupado. Atualize a viagem e tente outro.';
  end if;

  if v_trip is not null then
    if coalesce(v_trip->>'route', '') = ''
      or coalesce(v_trip->>'departure', '') !~ '^\d{2}:\d{2}(:\d{2})?$'
    then
      raise exception using errcode = '22023', message = 'A viagem está sem rota ou horário válido.';
    end if;

    v_existing.route := v_trip->>'route';
    v_existing.departure := (v_trip->>'departure')::time;
    v_existing.price := coalesce(v_price, '');
    v_existing.trip_id := p_trip_id;
    v_existing.trip_kind := p_trip_kind;
    v_existing.travel_date := p_travel_date;
  end if;

  v_amount_text := replace(
    replace(regexp_replace(coalesce(v_price, ''), '[^0-9,.-]', '', 'g'), '.', ''),
    ',',
    '.'
  );
  if v_amount_text ~ '^[0-9]+(\.[0-9]{1,2})?$' then
    if v_amount_text::numeric > 0 and v_amount_text::numeric <= 100000 then
      v_payment_amount := round(v_amount_text::numeric, 2);
    end if;
  end if;

  v_booking_id := replace(gen_random_uuid()::text, '-', '');

  insert into public.bookings (
    id, client_slug, trip_id, trip_kind, travel_date, route, departure, price,
    customer_name, customer_phone, customer_email, passengers, notes,
    payment_status, payment_amount, payment_method, payment_type, capacity_snapshot,
    payment_confirmed_by, payment_confirmed_at, created_at
  ) values (
    v_booking_id, p_client_slug, p_trip_id, p_trip_kind, p_travel_date,
    v_existing.route, v_existing.departure, coalesce(v_price, ''),
    coalesce(nullif(btrim(p_customer_name), ''), ''), '', '', 1, '',
    'paid', v_payment_amount, null, p_payment_type, v_capacity,
    auth.uid(), v_created_at, v_created_at
  );

  update public.booking_seats
  set seat_number = p_seat_number
  where booking_id = v_booking_id
    and passenger_number = 1;

  return jsonb_build_object(
    'id', v_booking_id,
    'seatNumber', p_seat_number,
    'createdAt', v_created_at,
    'paymentAmount', v_payment_amount
  );
end;
$$;

revoke all on function public.record_manager_paid_seat(text, text, text, date, integer, text, text)
  from public, anon;
grant execute on function public.record_manager_paid_seat(text, text, text, date, integer, text, text)
  to authenticated;

notify pgrst, 'reload schema';
