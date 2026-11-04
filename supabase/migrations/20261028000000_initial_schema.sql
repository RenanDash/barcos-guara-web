create table public.clients (
  slug varchar(80) primary key,
  data jsonb not null
);

create table public.companies (
  client_slug varchar(80) primary key references public.clients (slug) on delete cascade,
  data jsonb not null
);

create table public.manager_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  client_slug varchar(80) not null unique references public.clients (slug) on delete cascade
);

create table public.schedules (
  client_slug varchar(80) primary key references public.clients (slug) on delete cascade,
  config jsonb not null,
  updated_at timestamptz not null default now()
);

create table public.boats (
  id varchar(80) primary key,
  client_slug varchar(80) not null references public.clients (slug) on delete cascade,
  name varchar(180) not null,
  capacity integer not null check (capacity between 1 and 1000),
  created_at timestamptz not null default now(),
  unique (client_slug, name)
);

create table public.bookings (
  id varchar(80) primary key,
  client_slug varchar(80) not null references public.clients (slug) on delete cascade,
  trip_id varchar(80) not null,
  trip_kind varchar(20) not null check (trip_kind in ('weekly', 'tour', 'special')),
  travel_date date not null,
  route varchar(360) not null,
  departure time not null,
  price text not null,
  customer_name varchar(180) not null,
  customer_phone varchar(80) not null,
  passengers integer not null check (passengers > 0),
  notes text not null default '',
  created_at timestamptz not null default now()
);

create index bookings_client_trip_date
  on public.bookings (client_slug, travel_date, trip_id);

create table public.expenses (
  id varchar(80) primary key,
  client_slug varchar(80) not null references public.clients (slug) on delete cascade,
  expense_date date not null,
  category varchar(50) not null,
  description varchar(500) not null,
  amount numeric(12, 2) not null check (amount >= 0),
  recurring boolean not null default false,
  created_at timestamptz not null default now()
);

create index expenses_client_date
  on public.expenses (client_slug, expense_date);

create or replace function public.is_manager_for(p_client_slug text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.manager_profiles
    where user_id = (select auth.uid())
      and client_slug = p_client_slug
  );
$$;

revoke all on function public.is_manager_for(text) from public, anon;
grant execute on function public.is_manager_for(text) to authenticated;

alter table public.clients enable row level security;
alter table public.companies enable row level security;
alter table public.manager_profiles enable row level security;
alter table public.schedules enable row level security;
alter table public.boats enable row level security;
alter table public.bookings enable row level security;
alter table public.expenses enable row level security;

create policy "Public can read clients"
  on public.clients for select to anon, authenticated using (true);

create policy "Managers can read their profile"
  on public.manager_profiles for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Public can read companies"
  on public.companies for select to anon, authenticated using (true);

create policy "Public can read schedules"
  on public.schedules for select to anon, authenticated using (true);

create policy "Managers can read their boats"
  on public.boats for select to authenticated
  using (public.is_manager_for(client_slug));
create policy "Managers can add their boats"
  on public.boats for insert to authenticated
  with check (public.is_manager_for(client_slug));
create policy "Managers can update their boats"
  on public.boats for update to authenticated
  using (public.is_manager_for(client_slug))
  with check (public.is_manager_for(client_slug));
create policy "Managers can delete their boats"
  on public.boats for delete to authenticated
  using (public.is_manager_for(client_slug));

create policy "Managers can read their bookings"
  on public.bookings for select to authenticated
  using (public.is_manager_for(client_slug));
create policy "Managers can import their bookings"
  on public.bookings for insert to authenticated
  with check (public.is_manager_for(client_slug));

create policy "Managers can read their expenses"
  on public.expenses for select to authenticated
  using (public.is_manager_for(client_slug));
create policy "Managers can add their expenses"
  on public.expenses for insert to authenticated
  with check (public.is_manager_for(client_slug));
create policy "Managers can update their expenses"
  on public.expenses for update to authenticated
  using (public.is_manager_for(client_slug))
  with check (public.is_manager_for(client_slug));
create policy "Managers can delete their expenses"
  on public.expenses for delete to authenticated
  using (public.is_manager_for(client_slug));

grant select on public.clients, public.companies, public.schedules to anon, authenticated;
grant select on public.manager_profiles to authenticated;
grant select, insert, update, delete on public.boats, public.expenses to authenticated;
grant select, insert on public.bookings to authenticated;
grant usage on schema public to anon, authenticated, service_role;
grant all on public.clients, public.companies, public.manager_profiles,
  public.schedules, public.boats, public.bookings, public.expenses to service_role;

create or replace function public.save_manager_schedule(p_client_slug text, p_config jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip jsonb;
begin
  if not public.is_manager_for(p_client_slug) then
    raise exception using errcode = '42501', message = 'Acesso não autorizado.';
  end if;
  if jsonb_typeof(p_config) <> 'object'
    or jsonb_typeof(p_config->'weekly') <> 'array'
    or jsonb_typeof(p_config->'tours') <> 'array'
    or jsonb_typeof(p_config->'special') <> 'array'
  then
    raise exception using errcode = '22023', message = 'Configuração de horários inválida.';
  end if;

  for v_trip in
    select trip
    from jsonb_array_elements(
      (p_config->'weekly') || (p_config->'tours') || (p_config->'special')
    ) as trips(trip)
  loop
    if v_trip->>'boatId' is not null and not exists (
      select 1
      from public.boats
      where id = v_trip->>'boatId'
        and client_slug = p_client_slug
        and name = v_trip->>'boatName'
        and capacity = (v_trip->>'capacity')::integer
    ) then
      raise exception using errcode = '22023',
        message = 'A embarcação de um ou mais horários não corresponde ao cadastro.';
    end if;
  end loop;

  insert into public.schedules (client_slug, config)
  values (p_client_slug, p_config)
  on conflict (client_slug) do update
  set config = excluded.config, updated_at = now();
end;
$$;

revoke all on function public.save_manager_schedule(text, jsonb) from public, anon;
grant execute on function public.save_manager_schedule(text, jsonb) to authenticated;

create or replace function public.create_booking(p_client_slug text, p_booking jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_schedule jsonb;
  v_trip jsonb;
  v_kind text;
  v_date date;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_passengers integer;
  v_capacity integer;
  v_booked integer;
  v_id text;
  v_created_at timestamptz;
begin
  if jsonb_typeof(p_booking) <> 'object'
    or coalesce(p_booking->>'kind', '') not in ('weekly', 'tour', 'special')
    or coalesce(p_booking->>'tripId', '') = ''
    or coalesce(p_booking->>'date', '') !~ '^\d{4}-\d{2}-\d{2}$'
    or coalesce(p_booking->>'nome', '') = ''
    or length(p_booking->>'nome') > 180
    or coalesce(p_booking->>'telefone', '') = ''
    or length(p_booking->>'telefone') > 80
    or coalesce(p_booking->>'route', '') = ''
    or length(p_booking->>'route') > 360
    or coalesce(p_booking->>'departure', '') !~ '^\d{2}:\d{2}$'
    or coalesce(p_booking->>'price', '') = ''
    or length(p_booking->>'price') > 80
    or coalesce(p_booking->>'observacao', '') <> ''
       and jsonb_typeof(p_booking->'observacao') <> 'string'
    or length(coalesce(p_booking->>'observacao', '')) > 5000
    or coalesce(p_booking->>'passageiros', '') !~ '^[1-9]\d*$'
  then
    raise exception using errcode = '22023', message = 'Dados da reserva inválidos.';
  end if;

  v_date := (p_booking->>'date')::date;
  v_passengers := (p_booking->>'passageiros')::integer;
  if v_date < v_today or v_date > v_today + 10 then
    raise exception using errcode = '22023', message = 'A data está fora do período permitido.';
  end if;

  v_kind := case p_booking->>'kind'
    when 'tour' then 'tours'
    else p_booking->>'kind'
  end;

  select config into v_schedule
  from public.schedules
  where client_slug = p_client_slug
  for update;

  if v_schedule is null then
    raise exception using errcode = 'P0002', message = 'Horários não encontrados.';
  end if;

  select trip into v_trip
  from jsonb_array_elements(coalesce(v_schedule->v_kind, '[]'::jsonb)) as trips(trip)
  where trip->>'id' = p_booking->>'tripId'
    and (
      (p_booking->>'kind' = 'special' and trip->>'date' = p_booking->>'date')
      or (
        p_booking->>'kind' <> 'special'
        and coalesce(trip->'daysOfWeek', '[]'::jsonb) @> jsonb_build_array(extract(dow from v_date)::integer)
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
  if v_capacity > 1000 then
    raise exception using errcode = '22023', message = 'A capacidade da viagem está inválida.';
  end if;
  if v_passengers > v_capacity then
    raise exception using errcode = '22023', message = 'A quantidade de passageiros excede a capacidade da embarcação.';
  end if;

  select coalesce(sum(passengers), 0)::integer into v_booked
  from public.bookings
  where client_slug = p_client_slug
    and trip_id = p_booking->>'tripId'
    and trip_kind = p_booking->>'kind'
    and travel_date = v_date;

  if v_booked + v_passengers > v_capacity then
    raise exception using errcode = 'P0001', message = 'Não há capacidade suficiente nesta viagem para essa reserva.';
  end if;

  v_id := replace(gen_random_uuid()::text, '-', '');
  v_created_at := now();
  insert into public.bookings (
    id, client_slug, trip_id, trip_kind, travel_date, route, departure, price,
    customer_name, customer_phone, passengers, notes, created_at
  ) values (
    v_id, p_client_slug, p_booking->>'tripId', p_booking->>'kind', v_date,
    p_booking->>'route', (p_booking->>'departure')::time, p_booking->>'price',
    p_booking->>'nome', p_booking->>'telefone', v_passengers,
    coalesce(p_booking->>'observacao', ''), v_created_at
  );

  return jsonb_build_object('id', v_id, 'createdAt', v_created_at);
end;
$$;

revoke all on function public.create_booking(text, jsonb) from public;
grant execute on function public.create_booking(text, jsonb) to anon, authenticated;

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

  delete from public.expenses where client_slug = p_client_slug;

  insert into public.expenses (
    id, client_slug, expense_date, category, description, amount, recurring
  )
  select
    item->>'id',
    p_client_slug,
    (item->>'date')::date,
    item->>'category',
    item->>'description',
    (item->>'amount')::numeric,
    coalesce((item->>'recurring')::boolean, false)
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

revoke all on function public.save_manager_expenses(text, jsonb) from public, anon;
grant execute on function public.save_manager_expenses(text, jsonb) to authenticated;
