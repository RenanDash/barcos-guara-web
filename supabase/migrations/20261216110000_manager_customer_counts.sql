create or replace function public.get_manager_customer_counts(
  p_client_slug text,
  p_start_date date,
  p_end_date date
)
returns table (
  new_customers bigint,
  returning_customers bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_manager_id uuid := auth.uid();
  v_start_at timestamptz;
  v_end_at timestamptz;
begin
  if v_manager_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  if coalesce(btrim(p_client_slug), '') = ''
    or p_start_date is null
    or p_end_date is null
    or p_start_date > p_end_date
  then
    raise exception 'INVALID_CUSTOMER_COUNT_RANGE' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.manager_profiles as profile
    where profile.user_id = v_manager_id
      and profile.client_slug = p_client_slug
  ) or not public.master_company_is_active(p_client_slug) then
    raise exception 'MANAGER_CLIENT_ACCESS_DENIED' using errcode = '42501';
  end if;

  v_start_at := p_start_date::timestamp at time zone 'America/Sao_Paulo';
  v_end_at := (p_end_date + 1)::timestamp at time zone 'America/Sao_Paulo';

  return query
  with customer_payments as (
    select
      lower(btrim(booking.customer_email)) as customer_key,
      min(booking.payment_confirmed_at) as first_payment_at,
      bool_or(
        booking.payment_confirmed_at >= v_start_at
        and booking.payment_confirmed_at < v_end_at
      ) as paid_in_period,
      bool_or(booking.payment_confirmed_at < v_start_at) as paid_before_period
    from public.bookings as booking
    where booking.client_slug = p_client_slug
      and booking.payment_status = 'paid'
      and booking.payment_confirmed_at is not null
      and nullif(btrim(booking.customer_email), '') is not null
    group by lower(btrim(booking.customer_email))
  )
  select
    count(*) filter (
      where customer_payments.first_payment_at >= v_start_at
        and customer_payments.first_payment_at < v_end_at
    ),
    count(*) filter (
      where customer_payments.paid_before_period
        and customer_payments.paid_in_period
    )
  from customer_payments;
end;
$function$;

revoke all on function public.get_manager_customer_counts(text, date, date)
  from public, anon;
grant execute on function public.get_manager_customer_counts(text, date, date)
  to authenticated;
