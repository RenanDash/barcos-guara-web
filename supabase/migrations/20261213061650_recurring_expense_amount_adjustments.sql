alter table public.expenses
  add column amount_adjustments jsonb not null default '[]'::jsonb
  check (jsonb_typeof(amount_adjustments) = 'array');

create or replace function public.save_manager_expenses(p_client_slug text, p_expenses jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_manager_for(p_client_slug) then
    raise exception using errcode = '42501', message = 'Acesso não autorizado.';
  end if;
  if jsonb_typeof(p_expenses) <> 'array' then
    raise exception using errcode = '22023', message = 'A lista de gastos é inválida.';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_expenses) as expenses(item)
    where jsonb_typeof(coalesce(item->'amountAdjustments', '[]'::jsonb)) <> 'array'
  ) then
    raise exception using errcode = '22023', message = 'Os reajustes de gastos são inválidos.';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_expenses) as expenses(item)
    cross join lateral jsonb_array_elements(
      coalesce(item->'amountAdjustments', '[]'::jsonb)
    ) as adjustments(value)
    where coalesce(item->>'recurring', 'false') <> 'true'
      or jsonb_typeof(adjustments.value) <> 'object'
      or coalesce(adjustments.value->>'effectiveDate', '') !~ '^\d{4}-\d{2}-\d{2}$'
      or substring(adjustments.value->>'effectiveDate' from 9 for 2) <> '01'
      or coalesce(adjustments.value->>'amount', '') !~ '^\d+(\.\d{1,2})?$'
  ) then
    raise exception using errcode = '22023', message = 'Os reajustes de gastos são inválidos.';
  end if;

  delete from public.expenses where client_slug = p_client_slug;

  insert into public.expenses (
    id, client_slug, expense_date, category, description, amount, recurring, amount_adjustments
  )
  select
    item->>'id',
    p_client_slug,
    (item->>'date')::date,
    item->>'category',
    item->>'description',
    (item->>'amount')::numeric,
    coalesce((item->>'recurring')::boolean, false),
    coalesce(item->'amountAdjustments', '[]'::jsonb)
  from jsonb_array_elements(p_expenses) as expenses(item)
  where coalesce(item->>'id', '') <> ''
    and coalesce(item->>'category', '') <> ''
    and coalesce(item->>'description', '') <> ''
    and coalesce(item->>'date', '') ~ '^\d{4}-\d{2}-\d{2}$'
    and coalesce(item->>'amount', '') ~ '^\d+(\.\d{1,2})?$';

  if jsonb_array_length(p_expenses) <> (
    select count(*) from public.expenses where client_slug = p_client_slug
  ) then
    raise exception using errcode = '22023', message = 'Um ou mais gastos têm dados inválidos.';
  end if;
end;
$$;

create or replace function public.schedule_expense_amount_adjustment(
  p_client_slug text,
  p_expense_id text,
  p_effective_date date,
  p_amount numeric
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_next_month_start date;
begin
  if not public.is_manager_for(p_client_slug) then
    raise exception using errcode = '42501', message = 'Acesso não autorizado.';
  end if;

  v_next_month_start := (
    date_trunc('month', v_today) + interval '1 month'
  )::date;

  if p_effective_date is distinct from v_next_month_start
    or p_amount is null
    or p_amount <= 0
    or p_amount > 9999999999.99
    or p_amount <> round(p_amount, 2)
  then
    raise exception using errcode = '22023', message = 'O reajuste para o próximo mês é inválido.';
  end if;

  update public.expenses as expense
  set amount_adjustments = (
    select coalesce(jsonb_agg(adjustment.value), '[]'::jsonb)
    from jsonb_array_elements(expense.amount_adjustments) as adjustment(value)
    where adjustment.value->>'effectiveDate' <> p_effective_date::text
  ) || jsonb_build_array(jsonb_build_object(
    'effectiveDate', p_effective_date::text,
    'amount', p_amount
  ))
  where expense.client_slug = p_client_slug
    and expense.id = p_expense_id
    and expense.recurring;

  if not found then
    raise exception using errcode = '22023', message = 'O gasto recorrente não foi encontrado.';
  end if;
end;
$$;

revoke all on function public.schedule_expense_amount_adjustment(text, text, date, numeric)
  from public, anon;
grant execute on function public.schedule_expense_amount_adjustment(text, text, date, numeric)
  to authenticated;

notify pgrst, 'reload schema';
