create table public.cancellation_policies (
  client_slug varchar(80) primary key references public.clients (slug) on delete cascade,
  version integer not null check (version > 0),
  refund_percentage numeric(5, 2) not null check (refund_percentage between 0 and 100),
  minimum_days integer not null check (minimum_days between 0 and 3650),
  minimum_hours integer not null check (minimum_hours between 0 and 23),
  updated_at timestamptz not null default now()
);

alter table public.cancellation_policies enable row level security;
revoke all on public.cancellation_policies from public, anon, authenticated;
grant all on public.cancellation_policies to service_role;

alter table public.bookings
  add column cancellation_policy_version integer,
  add column cancellation_refund_percentage numeric(5, 2),
  add column cancellation_minimum_days integer,
  add column cancellation_minimum_hours integer;

alter table public.bookings
  add constraint bookings_cancellation_policy_snapshot_check
  check (
    (cancellation_policy_version is null or cancellation_policy_version >= 0)
    and (cancellation_refund_percentage is null or cancellation_refund_percentage between 0 and 100)
    and (cancellation_minimum_days is null or cancellation_minimum_days between 0 and 3650)
    and (cancellation_minimum_hours is null or cancellation_minimum_hours between 0 and 23)
  );

create table public.booking_cancellations (
  id uuid primary key,
  booking_id varchar(80) not null references public.bookings (id) on delete restrict,
  client_slug varchar(80) not null references public.clients (slug) on delete cascade,
  requested_by uuid references auth.users (id) on delete set null,
  passenger_count integer not null check (passenger_count > 0),
  seat_numbers integer[] not null,
  policy_version integer not null check (policy_version >= 0),
  refund_percentage numeric(5, 2) not null check (refund_percentage between 0 and 100),
  refund_amount numeric(12, 2) check (refund_amount is null or refund_amount >= 0),
  actual_refund_amount numeric(12, 2) check (actual_refund_amount is null or actual_refund_amount >= 0),
  payment_mode text not null check (payment_mode in ('automatic', 'manual', 'review', 'none')),
  status text not null check (status in (
    'refund_pending',
    'manual_refund_pending',
    'review_required',
    'refunded_partial',
    'refunded_full',
    'cancelled_no_refund',
    'refund_failed'
  )),
  provider_refund_id text,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  check (cardinality(seat_numbers) = passenger_count)
);

create index booking_cancellations_booking_created
  on public.booking_cancellations (booking_id, created_at desc);
create index booking_cancellations_manager_queue
  on public.booking_cancellations (client_slug, status, created_at)
  where status in ('manual_refund_pending', 'review_required', 'refund_failed');
create unique index booking_cancellations_provider_refund_unique
  on public.booking_cancellations (provider_refund_id)
  where provider_refund_id is not null;
create unique index booking_cancellations_one_pending_per_booking
  on public.booking_cancellations (booking_id)
  where status in ('refund_pending', 'manual_refund_pending', 'review_required', 'refund_failed');

alter table public.booking_cancellations enable row level security;
revoke all on public.booking_cancellations from public, anon, authenticated;
grant select on public.booking_cancellations to authenticated;
grant all on public.booking_cancellations to service_role;

create policy "Customers can read their cancellation requests"
  on public.booking_cancellations for select to authenticated
  using (
    exists (
      select 1
      from public.bookings booking
      where booking.id = booking_cancellations.booking_id
        and lower(booking.customer_email) = lower(coalesce(auth.jwt()->>'email', ''))
    )
  );

create policy "Managers can read their cancellation requests"
  on public.booking_cancellations for select to authenticated
  using (public.is_manager_for(client_slug));

create or replace function public.snapshot_booking_cancellation_policy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_policy public.cancellation_policies%rowtype;
begin
  if new.cancellation_policy_version is not null then
    return new;
  end if;

  select * into v_policy
  from public.cancellation_policies
  where client_slug = new.client_slug;

  if found then
    new.cancellation_policy_version := v_policy.version;
    new.cancellation_refund_percentage := v_policy.refund_percentage;
    new.cancellation_minimum_days := v_policy.minimum_days;
    new.cancellation_minimum_hours := v_policy.minimum_hours;
  else
    new.cancellation_policy_version := 0;
    new.cancellation_refund_percentage := 0;
    new.cancellation_minimum_days := 0;
    new.cancellation_minimum_hours := 0;
  end if;

  return new;
end;
$$;

revoke all on function public.snapshot_booking_cancellation_policy() from public, anon, authenticated;

create trigger bookings_snapshot_cancellation_policy_before_insert
  before insert on public.bookings
  for each row execute function public.snapshot_booking_cancellation_policy();

create or replace function public.get_public_cancellation_policy(p_client_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'configured', policy.client_slug is not null,
    'version', coalesce(policy.version, 0),
    'refundPercentage', coalesce(policy.refund_percentage, 0),
    'minimumDays', coalesce(policy.minimum_days, 0),
    'minimumHours', coalesce(policy.minimum_hours, 0)
  )
  from (select p_client_slug as client_slug) requested
  left join public.cancellation_policies policy
    on policy.client_slug = requested.client_slug;
$$;

revoke all on function public.get_public_cancellation_policy(text) from public;
grant execute on function public.get_public_cancellation_policy(text) to anon, authenticated;

create or replace function public.get_manager_cancellation_policy(p_client_slug text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_policy public.cancellation_policies%rowtype;
begin
  if not public.is_manager_for(p_client_slug) then
    raise exception using errcode = '42501', message = 'Acesso não autorizado.';
  end if;

  select * into v_policy
  from public.cancellation_policies
  where client_slug = p_client_slug;

  return jsonb_build_object(
    'configured', found,
    'version', coalesce(v_policy.version, 0),
    'refundPercentage', coalesce(v_policy.refund_percentage, 0),
    'minimumDays', coalesce(v_policy.minimum_days, 0),
    'minimumHours', coalesce(v_policy.minimum_hours, 0),
    'updatedAt', v_policy.updated_at
  );
end;
$$;

revoke all on function public.get_manager_cancellation_policy(text) from public, anon;
grant execute on function public.get_manager_cancellation_policy(text) to authenticated;

create or replace function public.save_manager_cancellation_policy(
  p_client_slug text,
  p_refund_percentage numeric,
  p_minimum_days integer,
  p_minimum_hours integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_policy public.cancellation_policies%rowtype;
begin
  if not public.is_manager_for(p_client_slug) then
    raise exception using errcode = '42501', message = 'Acesso não autorizado.';
  end if;

  if p_refund_percentage is null
    or p_refund_percentage < 0
    or p_refund_percentage > 100
    or p_minimum_days is null
    or p_minimum_days not between 0 and 3650
    or p_minimum_hours is null
    or p_minimum_hours not between 0 and 23
  then
    raise exception using errcode = '22023', message = 'Informe um percentual e um prazo válidos.';
  end if;

  perform 1
  from public.schedules
  where client_slug = p_client_slug
  for update;

  insert into public.cancellation_policies (
    client_slug, version, refund_percentage, minimum_days, minimum_hours, updated_at
  ) values (
    p_client_slug, 1, p_refund_percentage, p_minimum_days, p_minimum_hours, now()
  )
  on conflict (client_slug) do update
  set version = public.cancellation_policies.version + 1,
      refund_percentage = excluded.refund_percentage,
      minimum_days = excluded.minimum_days,
      minimum_hours = excluded.minimum_hours,
      updated_at = now()
  returning * into v_policy;

  return jsonb_build_object(
    'configured', true,
    'version', v_policy.version,
    'refundPercentage', v_policy.refund_percentage,
    'minimumDays', v_policy.minimum_days,
    'minimumHours', v_policy.minimum_hours,
    'updatedAt', v_policy.updated_at
  );
end;
$$;

revoke all on function public.save_manager_cancellation_policy(text, numeric, integer, integer)
  from public, anon;
grant execute on function public.save_manager_cancellation_policy(text, numeric, integer, integer)
  to authenticated;

create or replace function public.calculate_booking_cancellation_quote(
  p_booking_id text,
  p_passenger_count integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings%rowtype;
  v_active_passengers integer;
  v_original_passengers integer;
  v_selected_passengers integer[];
  v_selected_seats integer[];
  v_pending_request public.booking_cancellations%rowtype;
  v_boarding_at timestamptz;
  v_refund_deadline timestamptz;
  v_policy_percentage numeric(5, 2);
  v_effective_percentage numeric(5, 2);
  v_paid_cents bigint;
  v_allocated_cents bigint;
  v_refunded_amount numeric(12, 2);
  v_available_refund numeric(12, 2);
  v_refund_amount numeric(12, 2);
  v_requires_review boolean := false;
begin
  if p_passenger_count is null or p_passenger_count < 1 then
    raise exception using errcode = '22023', message = 'Selecione uma quantidade válida de passagens.';
  end if;

  select * into v_booking
  from public.bookings
  where id = p_booking_id;

  if not found then
    raise exception using errcode = 'P0002', message = 'A reserva não foi encontrada.';
  end if;

  select * into v_pending_request
  from public.booking_cancellations
  where booking_id = v_booking.id
    and status in ('refund_pending', 'manual_refund_pending', 'review_required', 'refund_failed')
  order by created_at
  limit 1;

  select count(*)::integer into v_active_passengers
  from public.booking_seats
  where booking_id = v_booking.id
    and released_at is null;

  select count(*)::integer into v_original_passengers
  from public.booking_seats
  where booking_id = v_booking.id;

  select
    array_agg(selected.passenger_number order by selected.passenger_number),
    array_agg(selected.seat_number order by selected.passenger_number)
  into v_selected_passengers, v_selected_seats
  from (
    select passenger_number, seat_number
    from public.booking_seats
    where booking_id = v_booking.id
      and released_at is null
    order by passenger_number
    limit p_passenger_count
  ) selected;

  v_policy_percentage := coalesce(v_booking.cancellation_refund_percentage, 0);
  v_boarding_at := (v_booking.travel_date + v_booking.departure)
    at time zone 'America/Sao_Paulo';
  v_refund_deadline := v_boarding_at - make_interval(
    days => coalesce(v_booking.cancellation_minimum_days, 0),
    hours => coalesce(v_booking.cancellation_minimum_hours, 0)
  );
  v_effective_percentage := case
    when now() <= v_refund_deadline then v_policy_percentage
    else 0
  end;
  v_refund_amount := 0;

  if v_effective_percentage > 0
    and v_booking.payment_status = 'paid'
  then
    if v_booking.payment_amount is null
      or v_booking.payment_amount <= 0
      or v_original_passengers = 0
    then
      v_refund_amount := null;
      v_requires_review := true;
    else
      v_paid_cents := round(v_booking.payment_amount * 100)::bigint;
      select coalesce(sum(
        (v_paid_cents / v_original_passengers)
        + case
          when passenger_number <= (v_paid_cents % v_original_passengers) then 1
          else 0
        end
      ), 0)::bigint
      into v_allocated_cents
      from unnest(v_selected_passengers) as selected(passenger_number);

      select coalesce(sum(actual_refund_amount), 0)::numeric(12, 2)
      into v_refunded_amount
      from public.booking_cancellations
      where booking_id = v_booking.id
        and status in ('refunded_partial', 'refunded_full')
        and actual_refund_amount is not null;

      v_available_refund := greatest(v_booking.payment_amount - v_refunded_amount, 0);
      v_refund_amount := least(
        round(v_allocated_cents::numeric * v_effective_percentage / 10000, 2),
        v_available_refund
      );
    end if;
  end if;

  return jsonb_build_object(
    'bookingId', v_booking.id,
    'clientSlug', v_booking.client_slug,
    'travelDate', v_booking.travel_date,
    'departure', v_booking.departure,
    'paymentStatus', v_booking.payment_status,
    'activePassengers', v_active_passengers,
    'selectedPassengerCount', coalesce(cardinality(v_selected_seats), 0),
    'seatNumbers', coalesce(to_jsonb(v_selected_seats), '[]'::jsonb),
    'canCancel', (
      v_booking.payment_status in ('paid', 'not_required')
      and now() <= v_boarding_at
      and v_active_passengers >= p_passenger_count
      and cardinality(v_selected_seats) = p_passenger_count
      and v_pending_request.id is null
    ),
    'reason', case
      when v_pending_request.id is not null then 'Já existe uma solicitação de cancelamento em andamento.'
      when v_booking.payment_status not in ('paid', 'not_required') then 'Somente reservas confirmadas podem ser canceladas.'
      when now() > v_boarding_at then 'O horário de embarque já passou.'
      when v_active_passengers = 0 then 'Todas as passagens desta reserva já foram canceladas.'
      when v_active_passengers < p_passenger_count then 'A quantidade selecionada excede as passagens ainda ativas.'
      else null
    end,
    'policyVersion', coalesce(v_booking.cancellation_policy_version, 0),
    'policyRefundPercentage', v_policy_percentage,
    'refundPercentage', v_effective_percentage,
    'refundDeadline', v_refund_deadline,
    'refundAmount', v_refund_amount,
    'requiresManualReview', v_requires_review,
    'pendingRequestId', v_pending_request.id,
    'pendingRequestStatus', v_pending_request.status
  );
end;
$$;

revoke all on function public.calculate_booking_cancellation_quote(text, integer)
  from public, anon, authenticated;

create or replace function public.preview_booking_cancellation(
  p_booking_id text,
  p_passenger_count integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_email text;
begin
  select customer_email into v_customer_email
  from public.bookings
  where id = p_booking_id;

  if not found
    or auth.uid() is null
    or lower(v_customer_email) <> lower(coalesce(auth.jwt()->>'email', ''))
  then
    raise exception using errcode = '42501', message = 'A reserva não pertence à conta autenticada.';
  end if;

  return public.calculate_booking_cancellation_quote(p_booking_id, p_passenger_count);
end;
$$;

revoke all on function public.preview_booking_cancellation(text, integer) from public, anon;
grant execute on function public.preview_booking_cancellation(text, integer) to authenticated;

create or replace function public.request_booking_cancellation(
  p_request_id uuid,
  p_booking_id text,
  p_passenger_count integer,
  p_customer_email text,
  p_requested_by uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings%rowtype;
  v_request public.booking_cancellations%rowtype;
  v_quote jsonb;
  v_seat_numbers integer[];
  v_refund_amount numeric(12, 2);
  v_payment_mode text;
  v_status text;
  v_released integer;
begin
  if p_request_id is null or coalesce(p_booking_id, '') = ''
    or p_passenger_count is null or p_passenger_count < 1
    or coalesce(p_customer_email, '') = ''
  then
    raise exception using errcode = '22023', message = 'Dados do cancelamento inválidos.';
  end if;

  select * into v_booking
  from public.bookings
  where id = p_booking_id;

  if not found or lower(v_booking.customer_email) <> lower(p_customer_email) then
    raise exception using errcode = '42501', message = 'A reserva não pertence à conta autenticada.';
  end if;

  perform 1
  from public.schedules
  where client_slug = v_booking.client_slug
  for update;

  select * into v_booking
  from public.bookings
  where id = p_booking_id
  for update;

  select * into v_request
  from public.booking_cancellations
  where id = p_request_id;

  if found then
    if v_request.booking_id <> p_booking_id then
      raise exception using errcode = '23505', message = 'Esta solicitação já foi usada em outra reserva.';
    end if;

    return jsonb_build_object(
      'id', v_request.id,
      'status', v_request.status,
      'passengerCount', v_request.passenger_count,
      'seatNumbers', to_jsonb(v_request.seat_numbers),
      'refundAmount', v_request.refund_amount,
      'actualRefundAmount', v_request.actual_refund_amount,
      'paymentMode', v_request.payment_mode,
      'failureReason', v_request.failure_reason
    );
  end if;

  select * into v_request
  from public.booking_cancellations
  where booking_id = p_booking_id
    and status in ('refund_pending', 'manual_refund_pending', 'review_required', 'refund_failed')
  order by created_at
  limit 1
  for update;

  if found then
    return jsonb_build_object(
      'id', v_request.id,
      'status', v_request.status,
      'passengerCount', v_request.passenger_count,
      'seatNumbers', to_jsonb(v_request.seat_numbers),
      'refundAmount', v_request.refund_amount,
      'actualRefundAmount', v_request.actual_refund_amount,
      'paymentMode', v_request.payment_mode,
      'failureReason', v_request.failure_reason
    );
  end if;

  v_quote := public.calculate_booking_cancellation_quote(p_booking_id, p_passenger_count);
  if not coalesce((v_quote->>'canCancel')::boolean, false) then
    raise exception using errcode = 'P0001', message = coalesce(
      v_quote->>'reason',
      'Não foi possível cancelar estas passagens.'
    );
  end if;

  v_seat_numbers := array(
    select value::integer
    from jsonb_array_elements_text(v_quote->'seatNumbers') as seats(value)
  );
  v_refund_amount := nullif(v_quote->>'refundAmount', '')::numeric;

  if v_refund_amount is null then
    v_payment_mode := 'review';
    v_status := 'review_required';
  elsif v_refund_amount = 0 then
    v_payment_mode := 'none';
    v_status := 'cancelled_no_refund';
  elsif v_booking.payment_method in ('pix', 'credit_card')
    and v_booking.provider_payment_id is not null
  then
    v_payment_mode := 'automatic';
    v_status := 'refund_pending';
  else
    v_payment_mode := 'manual';
    v_status := 'manual_refund_pending';
  end if;

  insert into public.booking_cancellations (
    id, booking_id, client_slug, requested_by, passenger_count, seat_numbers,
    policy_version, refund_percentage, refund_amount, payment_mode, status,
    failure_reason, completed_at
  ) values (
    p_request_id, v_booking.id, v_booking.client_slug, p_requested_by,
    p_passenger_count, v_seat_numbers,
    coalesce(v_booking.cancellation_policy_version, 0),
    coalesce((v_quote->>'refundPercentage')::numeric, 0),
    v_refund_amount, v_payment_mode, v_status,
    case
      when v_status = 'review_required' then 'O valor pago não pôde ser confirmado; é necessária análise do gerente.'
      else null
    end,
    case when v_status = 'cancelled_no_refund' then now() else null end
  )
  returning * into v_request;

  if v_status = 'cancelled_no_refund' then
    update public.booking_seats
    set released_at = now()
    where booking_id = v_booking.id
      and seat_number = any(v_seat_numbers)
      and released_at is null;
    get diagnostics v_released = row_count;

    if v_released <> p_passenger_count then
      raise exception using errcode = '40001', message = 'Não foi possível liberar todas as passagens selecionadas.';
    end if;
  end if;

  return jsonb_build_object(
    'id', v_request.id,
    'status', v_request.status,
    'passengerCount', v_request.passenger_count,
    'seatNumbers', to_jsonb(v_request.seat_numbers),
    'refundAmount', v_request.refund_amount,
    'actualRefundAmount', v_request.actual_refund_amount,
    'paymentMode', v_request.payment_mode,
    'failureReason', v_request.failure_reason
  );
end;
$$;

revoke all on function public.request_booking_cancellation(uuid, text, integer, text, uuid)
  from public, anon, authenticated;
grant execute on function public.request_booking_cancellation(uuid, text, integer, text, uuid)
  to service_role;

create or replace function public.settle_booking_cancellation_refund(
  p_cancellation_id uuid,
  p_provider_refund_id text,
  p_provider_status text,
  p_actual_amount numeric,
  p_failure_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.booking_cancellations%rowtype;
  v_booking public.bookings%rowtype;
  v_total_refunded numeric(12, 2);
  v_next_status text;
  v_released integer;
begin
  select * into v_request
  from public.booking_cancellations
  where id = p_cancellation_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'A solicitação de cancelamento não foi encontrada.';
  end if;

  perform 1
  from public.schedules
  where client_slug = v_request.client_slug
  for update;

  select * into v_booking
  from public.bookings
  where id = v_request.booking_id
  for update;

  select * into v_request
  from public.booking_cancellations
  where id = p_cancellation_id
  for update;

  if v_request.status in ('refunded_partial', 'refunded_full', 'cancelled_no_refund', 'refund_failed') then
    return jsonb_build_object('id', v_request.id, 'status', v_request.status);
  end if;

  if v_request.status not in ('refund_pending', 'review_required')
    or p_provider_status not in ('approved', 'pending', 'rejected', 'review_required')
  then
    raise exception using errcode = '22023', message = 'Estado do reembolso inválido.';
  end if;

  if p_provider_status = 'pending' then
    update public.booking_cancellations
    set provider_refund_id = coalesce(p_provider_refund_id, provider_refund_id),
        updated_at = now()
    where id = p_cancellation_id
    returning * into v_request;

    return jsonb_build_object('id', v_request.id, 'status', v_request.status);
  end if;

  if p_provider_status = 'rejected' then
    update public.booking_cancellations
    set status = 'refund_failed',
        provider_refund_id = coalesce(p_provider_refund_id, provider_refund_id),
        failure_reason = coalesce(p_failure_reason, 'O Mercado Pago recusou o reembolso.'),
        updated_at = now(),
        completed_at = now()
    where id = p_cancellation_id
    returning * into v_request;

    return jsonb_build_object('id', v_request.id, 'status', v_request.status);
  end if;

  if p_provider_status = 'review_required'
    or p_actual_amount is null
    or p_actual_amount <= 0
    or v_request.refund_amount is null
    or round(p_actual_amount, 2) is distinct from v_request.refund_amount
  then
    update public.booking_cancellations
    set status = 'review_required',
        provider_refund_id = coalesce(p_provider_refund_id, provider_refund_id),
        actual_refund_amount = p_actual_amount,
        failure_reason = coalesce(p_failure_reason, 'O reembolso precisa de conferência manual.'),
        updated_at = now()
    where id = p_cancellation_id
    returning * into v_request;

    return jsonb_build_object('id', v_request.id, 'status', v_request.status);
  end if;

  select coalesce(sum(actual_refund_amount), 0)::numeric(12, 2)
  into v_total_refunded
  from public.booking_cancellations
  where booking_id = v_booking.id
    and id <> p_cancellation_id
    and status in ('refunded_partial', 'refunded_full')
    and actual_refund_amount is not null;

  if v_booking.payment_amount is not null
    and v_total_refunded + p_actual_amount > v_booking.payment_amount
  then
    update public.booking_cancellations
    set status = 'review_required',
        provider_refund_id = coalesce(p_provider_refund_id, provider_refund_id),
        actual_refund_amount = p_actual_amount,
        failure_reason = 'O valor informado pelo provedor excede o saldo reembolsável; revisão necessária.',
        updated_at = now()
    where id = p_cancellation_id
    returning * into v_request;

    return jsonb_build_object('id', v_request.id, 'status', v_request.status);
  end if;

  v_next_status := case
    when v_booking.payment_amount is not null
      and v_total_refunded + p_actual_amount >= v_booking.payment_amount
      then 'refunded_full'
    else 'refunded_partial'
  end;

  update public.booking_cancellations
  set status = v_next_status,
      provider_refund_id = coalesce(p_provider_refund_id, provider_refund_id),
      actual_refund_amount = round(p_actual_amount, 2),
      failure_reason = null,
      updated_at = now(),
      completed_at = now()
  where id = p_cancellation_id
  returning * into v_request;

  update public.booking_seats
  set released_at = coalesce(released_at, now())
  where booking_id = v_booking.id
    and seat_number = any(v_request.seat_numbers);

  get diagnostics v_released = row_count;
  if v_released <> v_request.passenger_count then
    raise exception using errcode = '40001', message = 'As passagens do pedido de reembolso não foram encontradas.';
  end if;

  return jsonb_build_object('id', v_request.id, 'status', v_request.status);
end;
$$;

revoke all on function public.settle_booking_cancellation_refund(uuid, text, text, numeric, text)
  from public, anon, authenticated;
grant execute on function public.settle_booking_cancellation_refund(uuid, text, text, numeric, text)
  to service_role;

create or replace function public.get_manager_cancellation_requests(p_client_slug text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not public.is_manager_for(p_client_slug) then
    raise exception using errcode = '42501', message = 'Acesso não autorizado.';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', cancellation.id,
      'bookingId', cancellation.booking_id,
      'passengerCount', cancellation.passenger_count,
      'seatNumbers', cancellation.seat_numbers,
      'refundPercentage', cancellation.refund_percentage,
      'refundAmount', cancellation.refund_amount,
      'actualRefundAmount', cancellation.actual_refund_amount,
      'paymentMode', cancellation.payment_mode,
      'status', cancellation.status,
      'failureReason', cancellation.failure_reason,
      'createdAt', cancellation.created_at,
      'customerName', booking.customer_name,
      'customerEmail', booking.customer_email,
      'route', booking.route,
      'travelDate', booking.travel_date,
      'departure', booking.departure,
      'bookingNumber', booking.booking_number
    )
    order by cancellation.created_at
  ), '[]'::jsonb)
  into v_result
  from public.booking_cancellations cancellation
  join public.bookings booking on booking.id = cancellation.booking_id
  where cancellation.client_slug = p_client_slug
    and cancellation.status in ('manual_refund_pending', 'review_required', 'refund_failed');

  return v_result;
end;
$$;

revoke all on function public.get_manager_cancellation_requests(text) from public, anon;
grant execute on function public.get_manager_cancellation_requests(text) to authenticated;

create or replace function public.confirm_manager_cancellation_refund(
  p_client_slug text,
  p_cancellation_id uuid,
  p_actual_amount numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.booking_cancellations%rowtype;
  v_booking public.bookings%rowtype;
  v_total_refunded numeric(12, 2);
  v_remaining numeric(12, 2);
  v_status text;
  v_released integer;
begin
  if not public.is_manager_for(p_client_slug) then
    raise exception using errcode = '42501', message = 'Acesso não autorizado.';
  end if;

  select * into v_request
  from public.booking_cancellations
  where id = p_cancellation_id
    and client_slug = p_client_slug;
  if not found then
    raise exception using errcode = 'P0002', message = 'A solicitação de cancelamento não foi encontrada.';
  end if;

  perform 1
  from public.schedules
  where client_slug = p_client_slug
  for update;

  select * into v_booking
  from public.bookings
  where id = v_request.booking_id
  for update;

  select * into v_request
  from public.booking_cancellations
  where id = p_cancellation_id
  for update;

  if v_request.status not in ('manual_refund_pending', 'review_required', 'refund_failed') then
    raise exception using errcode = '22023', message = 'Esta solicitação não aguarda confirmação manual.';
  end if;

  if p_actual_amount is null or p_actual_amount < 0 or p_actual_amount > 100000 then
    raise exception using errcode = '22023', message = 'Informe um valor efetivamente devolvido válido.';
  end if;

  select coalesce(sum(actual_refund_amount), 0)::numeric(12, 2)
  into v_total_refunded
  from public.booking_cancellations
  where booking_id = v_booking.id
    and id <> p_cancellation_id
    and status in ('refunded_partial', 'refunded_full')
    and actual_refund_amount is not null;

  v_remaining := case
    when v_booking.payment_amount is null then 100000
    else greatest(v_booking.payment_amount - v_total_refunded, 0)
  end;

  if p_actual_amount > v_remaining then
    raise exception using errcode = '22023', message = 'O valor informado excede o saldo ainda não devolvido.';
  end if;

  v_status := case
    when p_actual_amount = 0 then 'cancelled_no_refund'
    when v_booking.payment_amount is not null
      and v_total_refunded + p_actual_amount >= v_booking.payment_amount
      then 'refunded_full'
    else 'refunded_partial'
  end;

  update public.booking_cancellations
  set status = v_status,
      actual_refund_amount = round(p_actual_amount, 2),
      failure_reason = null,
      updated_at = now(),
      completed_at = now()
  where id = p_cancellation_id
  returning * into v_request;

  update public.booking_seats
  set released_at = coalesce(released_at, now())
  where booking_id = v_booking.id
    and seat_number = any(v_request.seat_numbers);

  get diagnostics v_released = row_count;
  if v_released <> v_request.passenger_count then
    raise exception using errcode = '40001', message = 'As passagens desta solicitação não foram encontradas.';
  end if;

  return jsonb_build_object(
    'id', v_request.id,
    'status', v_request.status,
    'actualRefundAmount', v_request.actual_refund_amount
  );
end;
$$;

revoke all on function public.confirm_manager_cancellation_refund(text, uuid, numeric)
  from public, anon;
grant execute on function public.confirm_manager_cancellation_refund(text, uuid, numeric)
  to authenticated;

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
      seats.trip_id,
      seats.trip_kind,
      count(*)::integer as passengers
    from public.booking_seats seats
    join public.bookings booking on booking.id = seats.booking_id
    where seats.client_slug = p_client_slug
      and seats.travel_date = p_travel_date
      and seats.released_at is null
      and (
        booking.payment_status in ('not_required', 'paid')
        or (
          booking.payment_status = 'pending'
          and booking.payment_expires_at > now()
        )
      )
    group by seats.trip_id, seats.trip_kind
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
  v_subtotal numeric(12, 2);
  v_discount numeric(12, 2) := 0;
  v_total numeric(12, 2);
  v_expected_subtotal numeric(12, 2);
  v_expected_discount numeric(12, 2);
  v_expected_total numeric(12, 2);
  v_quote_is_valid boolean;
  v_promotion_code text;
  v_promotion public.promotions%rowtype;
  v_used_count integer;
  v_payment_status text;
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
    or p_booking ? 'promotionCode'
       and jsonb_typeof(p_booking->'promotionCode') not in ('string', 'null')
    or coalesce(p_booking_id, '') = ''
    or coalesce(p_checkout_token, '') = ''
    or p_expires_at <= now()
    or p_expires_at > now() + interval '16 minutes'
  then
    raise exception using errcode = '22023', message = 'Dados da reserva inválidos.';
  end if;

  v_promotion_code := nullif(upper(btrim(coalesce(p_booking->>'promotionCode', ''))), '');
  if v_promotion_code is not null and v_promotion_code !~ '^[A-Z]{4}[0-9]{2}$' then
    raise exception using errcode = '22023', message = 'O código deve ter 4 letras seguidas de 2 números.';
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
      or v_existing.promotion_code_snapshot is distinct from v_promotion_code
    then
      raise exception using errcode = '23505', message = 'Esta tentativa de pagamento já foi utilizada.';
    end if;

    return jsonb_build_object(
      'id', v_existing.id,
      'amount', v_existing.payment_amount,
      'status', v_existing.payment_status,
      'expiresAt', v_existing.payment_expires_at,
      'providerPaymentId', v_existing.provider_payment_id,
      'checkoutToken', v_existing.checkout_token,
      'promotionCode', v_existing.promotion_code_snapshot,
      'promotionSubtotal', v_existing.promotion_subtotal,
      'promotionDiscount', v_existing.promotion_discount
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

  select count(*)::integer into v_booked
  from public.booking_seats seats
  join public.bookings booking on booking.id = seats.booking_id
  where seats.client_slug = p_client_slug
    and seats.trip_id = p_booking->>'tripId'
    and seats.trip_kind = v_trip_kind
    and seats.travel_date = v_date
    and seats.released_at is null
    and (
      booking.payment_status in ('not_required', 'paid')
      or (
        booking.payment_status = 'pending'
        and booking.payment_expires_at > now()
      )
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

  v_subtotal := round(v_amount_text::numeric * v_passengers, 2);
  if v_subtotal <= 0 or v_subtotal > 100000 then
    raise exception using errcode = '22023', message = 'O total da reserva está fora do limite permitido.';
  end if;

  if v_promotion_code is not null then
    select * into v_promotion
    from public.promotions
    where client_slug = p_client_slug
      and code = v_promotion_code
    for update;

    if not found or not v_promotion.is_active then
      raise exception using errcode = '22023', message = 'Cupom inválido ou inativo.';
    end if;

    if v_promotion.expires_at is not null and v_promotion.expires_at <= now() then
      raise exception using errcode = '22023', message = 'A validade deste cupom terminou.';
    end if;

    if v_promotion.max_uses is not null then
      select count(*)::integer into v_used_count
      from public.bookings
      where promotion_id = v_promotion.id
        and (
          payment_status in ('paid', 'not_required')
          or (
            payment_status = 'pending'
            and payment_expires_at > now()
          )
        );

      if v_used_count >= v_promotion.max_uses then
        raise exception using errcode = 'P0001', message = 'Este cupom atingiu o limite de usos.';
      end if;
    end if;

    v_discount := case v_promotion.discount_type
      when 'percentage' then round(v_subtotal * v_promotion.discount_value / 100, 2)
      else least(v_promotion.discount_value, v_subtotal)
    end;
  end if;

  v_total := v_subtotal - v_discount;
  if v_total < 0 or v_total > 100000 then
    raise exception using errcode = '22023', message = 'O total da reserva está fora do limite permitido.';
  end if;

  if v_promotion_code is not null then
    v_quote_is_valid := coalesce(
      jsonb_typeof(p_booking->'promotionQuote') = 'object'
      and coalesce(p_booking->'promotionQuote'->>'subtotal', '') ~ '^[0-9]{1,6}(\.[0-9]{1,2})?$'
      and coalesce(p_booking->'promotionQuote'->>'discount', '') ~ '^[0-9]{1,6}(\.[0-9]{1,2})?$'
      and coalesce(p_booking->'promotionQuote'->>'total', '') ~ '^[0-9]{1,6}(\.[0-9]{1,2})?$',
      false
    );

    if not v_quote_is_valid then
      return jsonb_build_object(
        'status', 'promotion_changed',
        'amount', v_total,
        'promotionCode', v_promotion_code,
        'promotionSubtotal', v_subtotal,
        'promotionDiscount', v_discount,
        'promotionDiscountType', v_promotion.discount_type,
        'promotionDiscountValue', v_promotion.discount_value
      );
    end if;

    v_expected_subtotal := (p_booking->'promotionQuote'->>'subtotal')::numeric;
    v_expected_discount := (p_booking->'promotionQuote'->>'discount')::numeric;
    v_expected_total := (p_booking->'promotionQuote'->>'total')::numeric;

    if v_expected_subtotal is distinct from v_subtotal
      or v_expected_discount is distinct from v_discount
      or v_expected_total is distinct from v_total
    then
      return jsonb_build_object(
        'status', 'promotion_changed',
        'amount', v_total,
        'promotionCode', v_promotion_code,
        'promotionSubtotal', v_subtotal,
        'promotionDiscount', v_discount,
        'promotionDiscountType', v_promotion.discount_type,
        'promotionDiscountValue', v_promotion.discount_value
      );
    end if;
  end if;

  v_payment_status := case when v_total = 0 then 'not_required' else 'pending' end;

  insert into public.bookings (
    id, client_slug, trip_id, trip_kind, travel_date, route, departure, price,
    customer_name, customer_phone, customer_email, passengers, notes,
    payment_status, payment_amount, payment_expires_at, checkout_token,
    promotion_id, promotion_code_snapshot, promotion_subtotal, promotion_discount
  ) values (
    p_booking_id, p_client_slug, p_booking->>'tripId', v_trip_kind, v_date,
    p_booking->>'route', (p_booking->>'departure')::time, p_booking->>'price',
    p_booking->>'nome', p_booking->>'telefone', lower(btrim(p_booking->>'email')),
    v_passengers, coalesce(p_booking->>'observacao', ''),
    v_payment_status, v_total,
    case when v_payment_status = 'pending' then p_expires_at else null end,
    case when v_payment_status = 'pending' then p_checkout_token else null end,
    v_promotion.id, v_promotion_code, v_subtotal, v_discount
  );

  return jsonb_build_object(
    'id', p_booking_id,
    'amount', v_total,
    'status', v_payment_status,
    'expiresAt', case when v_payment_status = 'pending' then p_expires_at else null end,
    'providerPaymentId', null,
    'checkoutToken', case when v_payment_status = 'pending' then p_checkout_token else null end,
    'promotionCode', v_promotion_code,
    'promotionSubtotal', v_subtotal,
    'promotionDiscount', v_discount
  );
end;
$$;

revoke all on function public.create_pending_booking(text, jsonb, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.create_pending_booking(text, jsonb, text, text, timestamptz)
  to service_role;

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
  v_expected_method text;
  v_provider_preference_id text;
  v_current_policy public.cancellation_policies%rowtype;
  v_expected_policy_version text;
begin
  if p_payment_method is null or p_payment_method not in ('pix', 'credit_card') then
    raise exception using errcode = '22023', message = 'Forma de pagamento inválida.';
  end if;

  perform 1
  from public.schedules
  where client_slug = p_client_slug
  for update;

  select * into v_current_policy
  from public.cancellation_policies
  where client_slug = p_client_slug
  for update;
  if not found then
    v_current_policy.version := 0;
    v_current_policy.refund_percentage := 0;
    v_current_policy.minimum_days := 0;
    v_current_policy.minimum_hours := 0;
  end if;

  v_expected_policy_version := coalesce(p_booking->>'cancellationPolicyVersion', '');
  if v_expected_policy_version !~ '^(0|[1-9][0-9]{0,9})$'
    or v_expected_policy_version <> v_current_policy.version::text
  then
    return jsonb_build_object(
      'status', 'cancellation_policy_changed',
      'cancellationPolicyVersion', v_current_policy.version,
      'refundPercentage', v_current_policy.refund_percentage,
      'minimumDays', v_current_policy.minimum_days,
      'minimumHours', v_current_policy.minimum_hours
    );
  end if;

  v_result := public.create_pending_booking(
    p_client_slug,
    p_booking,
    p_booking_id,
    p_checkout_token,
    p_expires_at
  );
  if v_result->>'status' in ('promotion_changed') then
    return v_result;
  end if;

  v_expected_method := case
    when v_result->>'status' = 'not_required' then null
    else p_payment_method
  end;

  update public.bookings
  set payment_method = v_expected_method
  where id = p_booking_id
    and payment_method is null;

  select payment_method, provider_preference_id
  into v_payment_method, v_provider_preference_id
  from public.bookings
  where id = p_booking_id;

  if v_payment_method is distinct from v_expected_method then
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

notify pgrst, 'reload schema';

