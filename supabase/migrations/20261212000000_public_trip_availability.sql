create or replace function public.get_public_trip_availability(
  p_client_slug text,
  p_travel_date date
)
returns table (
  trip_id text,
  trip_kind text,
  remaining_passengers integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_schedule jsonb;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if coalesce(p_client_slug, '') = ''
    or length(p_client_slug) > 80
    or p_travel_date is null
    or p_travel_date < v_today
    or p_travel_date > v_today + 10
  then
    raise exception using errcode = '22023', message = 'Consulta de disponibilidade inválida.';
  end if;

  select config into v_schedule
  from public.schedules
  where client_slug = p_client_slug;

  if not found or jsonb_typeof(v_schedule) <> 'object' then
    raise exception using errcode = 'P0002', message = 'Horários não encontrados.';
  end if;

  return query
  with trips as (
    select
      trip->>'id' as trip_id,
      'weekly'::text as trip_kind,
      (trip->>'capacity')::integer as capacity
    from jsonb_array_elements(coalesce(v_schedule->'weekly', '[]'::jsonb)) as weekly(trip)
    where coalesce(trip->'daysOfWeek', '[]'::jsonb)
      @> jsonb_build_array(extract(dow from p_travel_date)::integer)

    union all

    select
      trip->>'id' as trip_id,
      'tour'::text as trip_kind,
      (trip->>'capacity')::integer as capacity
    from jsonb_array_elements(coalesce(v_schedule->'tours', '[]'::jsonb)) as tours(trip)
    where coalesce(trip->'daysOfWeek', '[]'::jsonb)
      @> jsonb_build_array(extract(dow from p_travel_date)::integer)

    union all

    select
      trip->>'id' as trip_id,
      'special'::text as trip_kind,
      (trip->>'capacity')::integer as capacity
    from jsonb_array_elements(coalesce(v_schedule->'special', '[]'::jsonb)) as special(trip)
    where trip->>'date' = p_travel_date::text
  ),
  booked as (
    select
      bookings.trip_id,
      bookings.trip_kind,
      sum(bookings.passengers)::integer as passengers
    from public.bookings as bookings
    where bookings.client_slug = p_client_slug
      and bookings.travel_date = p_travel_date
      and (
        bookings.payment_status in ('not_required', 'paid')
        or (
          bookings.payment_status = 'pending'
          and bookings.payment_expires_at > now()
        )
      )
    group by bookings.trip_id, bookings.trip_kind
  )
  select
    trips.trip_id,
    trips.trip_kind,
    greatest(trips.capacity - coalesce(booked.passengers, 0), 0)::integer
  from trips
  left join booked
    on booked.trip_id = trips.trip_id
    and booked.trip_kind = trips.trip_kind
  where trips.trip_id is not null;
end;
$$;

revoke all on function public.get_public_trip_availability(text, date) from public;
grant execute on function public.get_public_trip_availability(text, date) to anon, authenticated;

notify pgrst, 'reload schema';
