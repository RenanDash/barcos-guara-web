ALTER TABLE public.manager_trip_cancellations
  DROP CONSTRAINT IF EXISTS manager_trip_cancellations_reopened_delay_hours_check;

ALTER TABLE public.manager_trip_cancellations
  ADD CONSTRAINT manager_trip_cancellations_reopened_delay_hours_check
  CHECK (
    reopened_delay_hours IS NULL
    OR reopened_delay_hours BETWEEN 1 AND 6
  );

CREATE OR REPLACE FUNCTION public.reopen_manager_trip_departure(
  p_client_slug text,
  p_cancellation_id uuid,
  p_delay_hours integer,
  p_manager_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_cancellation public.manager_trip_cancellations%rowtype;
  v_config jsonb;
  v_special jsonb;
  v_new_trip jsonb;
  v_new_trip_id text;
  v_new_departure_at timestamp;
  v_new_travel_date date;
  v_new_departure time;
  v_now timestamp := now() at time zone 'America/Sao_Paulo';
  v_capacity_text text;
begin
  if coalesce(p_client_slug, '') = ''
    or p_cancellation_id is null
    or p_delay_hours is null
    or p_delay_hours not between 1 and 6
    or p_manager_id is null
    or not exists (
      select 1
      from public.manager_profiles profile
      where profile.user_id = p_manager_id
        and profile.client_slug = p_client_slug
    )
  then
    raise exception using errcode = '42501', message = 'Acesso não autorizado para reabrir esta viagem.';
  end if;

  perform 1
  from public.schedules
  where client_slug = p_client_slug
  for update;

  select * into v_cancellation
  from public.manager_trip_cancellations
  where id = p_cancellation_id
    and client_slug = p_client_slug
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'A viagem cancelada não foi encontrada.';
  end if;

  if v_cancellation.reopened_trip_id is not null then
    return jsonb_build_object(
      'alreadyReopened', true,
      'tripId', v_cancellation.reopened_trip_id,
      'travelDate', v_cancellation.reopened_travel_date,
      'departure', to_char(v_cancellation.reopened_departure, 'HH24:MI'),
      'delayHours', v_cancellation.reopened_delay_hours,
      'route', v_cancellation.route
    );
  end if;

  select config into v_config
  from public.schedules
  where client_slug = p_client_slug;

  if v_config is null or jsonb_typeof(v_config) <> 'object' then
    raise exception using errcode = 'P0002', message = 'O cadastro de viagens não está disponível.';
  end if;

  v_capacity_text := coalesce(v_cancellation.trip_snapshot->>'capacity', '');
  if coalesce(v_cancellation.trip_snapshot->>'route', '') = ''
    or coalesce(v_cancellation.trip_snapshot->>'price', '') = ''
    or coalesce(v_cancellation.trip_snapshot->>'boatName', '') = ''
    or v_capacity_text !~ '^[1-9][0-9]{0,3}$'
  then
    raise exception using errcode = '22023',
      message = 'Não há dados suficientes da viagem original para reabri-la.';
  end if;
  if v_capacity_text::integer > 1000 then
    raise exception using errcode = '22023',
      message = 'A capacidade da viagem original não é válida para reabertura.';
  end if;

  v_new_departure_at := v_cancellation.travel_date
    + v_cancellation.departure
    + make_interval(hours => p_delay_hours);
  if v_new_departure_at <= v_now then
    raise exception using errcode = '22023',
      message = 'O novo horário já passou. Não é possível reabrir esta viagem.';
  end if;
  v_new_travel_date := v_new_departure_at::date;
  v_new_departure := v_new_departure_at::time;
  v_new_trip_id := replace(gen_random_uuid()::text, '-', '');

  v_new_trip := (
    v_cancellation.trip_snapshot - 'id' - 'date' - 'daysOfWeek'
  ) || jsonb_build_object(
    'id', v_new_trip_id,
    'date', v_new_travel_date::text,
    'departure', to_char(v_new_departure, 'HH24:MI')
  );

  v_special := coalesce(v_config->'special', '[]'::jsonb);
  if jsonb_typeof(v_special) <> 'array' then
    raise exception using errcode = '22023', message = 'O cadastro de datas especiais está inválido.';
  end if;
  v_config := jsonb_set(
    v_config,
    '{special}',
    v_special || jsonb_build_array(v_new_trip),
    true
  );

  update public.schedules
  set config = v_config,
      updated_at = now()
  where client_slug = p_client_slug;

  update public.manager_trip_cancellations
  set reopened_trip_id = v_new_trip_id,
      reopened_travel_date = v_new_travel_date,
      reopened_departure = v_new_departure,
      reopened_delay_hours = p_delay_hours,
      reopened_by = p_manager_id,
      reopened_at = now()
  where id = p_cancellation_id
  returning * into v_cancellation;

  return jsonb_build_object(
    'alreadyReopened', false,
    'tripId', v_cancellation.reopened_trip_id,
    'travelDate', v_cancellation.reopened_travel_date,
    'departure', to_char(v_cancellation.reopened_departure, 'HH24:MI'),
    'delayHours', v_cancellation.reopened_delay_hours,
    'route', v_cancellation.route
  );
end;
$function$;;
