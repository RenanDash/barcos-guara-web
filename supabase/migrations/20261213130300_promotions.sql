create table public.promotions (
  id uuid primary key default gen_random_uuid(),
  client_slug varchar(80) not null references public.clients (slug) on delete cascade,
  code varchar(6) not null check (code ~ '^[A-Z]{4}[0-9]{2}$'),
  discount_type text not null check (discount_type in ('percentage', 'fixed')),
  discount_value numeric(12, 2) not null,
  validity_days integer,
  expires_at timestamptz,
  max_uses integer,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_slug, code),
  check (
    (discount_type = 'percentage' and discount_value > 0 and discount_value <= 100)
    or (discount_type = 'fixed' and discount_value > 0 and discount_value <= 100000)
  ),
  check (validity_days is null or validity_days between 1 and 3650),
  check (max_uses is null or max_uses between 1 and 1000000)
);

alter table public.promotions enable row level security;
revoke all on public.promotions from public, anon, authenticated;
grant all on public.promotions to service_role;

alter table public.bookings
  add column promotion_id uuid references public.promotions (id) on delete set null,
  add column promotion_code_snapshot varchar(6),
  add column promotion_subtotal numeric(12, 2),
  add column promotion_discount numeric(12, 2) not null default 0,
  add constraint bookings_promotion_code_snapshot_check
    check (
      promotion_code_snapshot is null
      or promotion_code_snapshot ~ '^[A-Z]{4}[0-9]{2}$'
    ),
  add constraint bookings_promotion_amounts_check
    check (
      promotion_discount >= 0
      and (
        promotion_subtotal is null
        or (
          promotion_subtotal >= 0
          and promotion_discount <= promotion_subtotal
        )
      )
    );

create index bookings_promotion_usage
  on public.bookings (promotion_id, payment_status, payment_expires_at)
  where promotion_id is not null;

create or replace function public.get_manager_promotions(p_client_slug text)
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

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', promotion.id,
        'code', promotion.code,
        'discountType', promotion.discount_type,
        'discountValue', promotion.discount_value,
        'validityDays', promotion.validity_days,
        'expiresAt', promotion.expires_at,
        'maxUses', promotion.max_uses,
        'isActive', promotion.is_active,
        'usedCount', (
          select count(*)::integer
          from public.bookings booking
          where booking.promotion_id = promotion.id
            and (
              booking.payment_status in ('paid', 'not_required')
              or (
                booking.payment_status = 'pending'
                and booking.payment_expires_at > now()
              )
            )
        ),
        'createdAt', promotion.created_at,
        'updatedAt', promotion.updated_at
      )
      order by promotion.created_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from public.promotions promotion
  where promotion.client_slug = p_client_slug;

  return v_result;
end;
$$;

revoke all on function public.get_manager_promotions(text) from public, anon;
grant execute on function public.get_manager_promotions(text) to authenticated;

create or replace function public.save_manager_promotion(
  p_client_slug text,
  p_promotion_id uuid,
  p_code text,
  p_discount_type text,
  p_discount_value numeric,
  p_validity_days integer,
  p_max_uses integer,
  p_is_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_promotion public.promotions%rowtype;
  v_expires_at timestamptz;
begin
  if not public.is_manager_for(p_client_slug) then
    raise exception using errcode = '42501', message = 'Acesso não autorizado.';
  end if;

  if v_code !~ '^[A-Z]{4}[0-9]{2}$' then
    raise exception using errcode = '22023', message = 'O código deve ter 4 letras seguidas de 2 números.';
  end if;

  if p_discount_type is null
    or p_discount_type not in ('percentage', 'fixed')
    or p_discount_value is null
    or (p_discount_type = 'percentage' and (p_discount_value <= 0 or p_discount_value > 100))
    or (p_discount_type = 'fixed' and (p_discount_value <= 0 or p_discount_value > 100000))
  then
    raise exception using errcode = '22023', message = 'O tipo ou valor do desconto é inválido.';
  end if;

  if p_validity_days is not null and p_validity_days not between 1 and 3650 then
    raise exception using errcode = '22023', message = 'A validade deve estar entre 1 e 3650 dias.';
  end if;

  if p_max_uses is not null and p_max_uses not between 1 and 1000000 then
    raise exception using errcode = '22023', message = 'O limite de usos deve estar entre 1 e 1000000.';
  end if;

  if p_is_active is null then
    raise exception using errcode = '22023', message = 'O estado da promoção é inválido.';
  end if;

  if p_promotion_id is null then
    v_expires_at := case
      when p_validity_days is null then null
      else now() + make_interval(days => p_validity_days)
    end;

    insert into public.promotions (
      client_slug, code, discount_type, discount_value,
      validity_days, expires_at, max_uses, is_active
    ) values (
      p_client_slug, v_code, p_discount_type, p_discount_value,
      p_validity_days, v_expires_at, p_max_uses, p_is_active
    )
    returning * into v_promotion;
  else
    select * into v_promotion
    from public.promotions
    where id = p_promotion_id
      and client_slug = p_client_slug
    for update;

    if not found then
      raise exception using errcode = 'P0002', message = 'A promoção não foi encontrada.';
    end if;

    if p_validity_days is distinct from v_promotion.validity_days then
      v_expires_at := case
        when p_validity_days is null then null
        else now() + make_interval(days => p_validity_days)
      end;
    else
      v_expires_at := v_promotion.expires_at;
    end if;

    update public.promotions
    set code = v_code,
        discount_type = p_discount_type,
        discount_value = p_discount_value,
        validity_days = p_validity_days,
        expires_at = v_expires_at,
        max_uses = p_max_uses,
        is_active = p_is_active,
        updated_at = now()
    where id = p_promotion_id
    returning * into v_promotion;
  end if;

  return jsonb_build_object(
    'id', v_promotion.id,
    'code', v_promotion.code,
    'discountType', v_promotion.discount_type,
    'discountValue', v_promotion.discount_value,
    'validityDays', v_promotion.validity_days,
    'expiresAt', v_promotion.expires_at,
    'maxUses', v_promotion.max_uses,
    'isActive', v_promotion.is_active,
    'createdAt', v_promotion.created_at,
    'updatedAt', v_promotion.updated_at
  );
exception
  when unique_violation then
    raise exception using errcode = '23505', message = 'Já existe uma promoção com esse código nesta empresa.';
end;
$$;

revoke all on function public.save_manager_promotion(text, uuid, text, text, numeric, integer, integer, boolean)
  from public, anon;
grant execute on function public.save_manager_promotion(text, uuid, text, text, numeric, integer, integer, boolean)
  to authenticated;

create or replace function public.preview_promotion(
  p_client_slug text,
  p_code text,
  p_subtotal numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_promotion public.promotions%rowtype;
  v_used_count integer;
  v_discount numeric(12, 2);
begin
  if p_subtotal is null or p_subtotal <= 0 or p_subtotal > 100000 then
    raise exception using errcode = '22023', message = 'O subtotal da reserva é inválido.';
  end if;

  if v_code !~ '^[A-Z]{4}[0-9]{2}$' then
    return jsonb_build_object('valid', false, 'error', 'O código deve ter 4 letras seguidas de 2 números.');
  end if;

  select * into v_promotion
  from public.promotions
  where client_slug = p_client_slug
    and code = v_code;

  if not found or not v_promotion.is_active then
    return jsonb_build_object('valid', false, 'error', 'Cupom inválido ou inativo.');
  end if;

  if v_promotion.expires_at is not null and v_promotion.expires_at <= now() then
    return jsonb_build_object('valid', false, 'error', 'A validade deste cupom terminou.');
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
      return jsonb_build_object('valid', false, 'error', 'Este cupom atingiu o limite de usos.');
    end if;
  end if;

  v_discount := case v_promotion.discount_type
    when 'percentage' then round(p_subtotal * v_promotion.discount_value / 100, 2)
    else least(v_promotion.discount_value, p_subtotal)
  end;

  return jsonb_build_object(
    'valid', true,
    'code', v_promotion.code,
    'discountType', v_promotion.discount_type,
    'discountValue', v_promotion.discount_value,
    'discountAmount', v_discount,
    'subtotal', p_subtotal,
    'total', p_subtotal - v_discount
  );
end;
$$;

revoke all on function public.preview_promotion(text, text, numeric) from public;
grant execute on function public.preview_promotion(text, text, numeric) to anon, authenticated;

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
  if v_result->>'status' = 'promotion_changed' then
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
