create table if not exists public.master_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid not null references auth.users (id),
  action text not null,
  target_type text not null,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists master_audit_log_created_at_idx
  on public.master_audit_log (created_at desc);
create index if not exists master_audit_log_target_idx
  on public.master_audit_log (target_type, target_id, created_at desc);

alter table public.master_audit_log enable row level security;
revoke all on public.master_audit_log from anon, authenticated;
grant select, insert on public.master_audit_log to service_role;

create or replace function public.master_company_is_active(p_client_slug text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce(
      (
        select lower(coalesce(data ->> 'situacao', 'ativa'))
          not in ('suspensa', 'suspended', 'inativa', 'inactive', 'disabled')
        from public.companies
        where client_slug = p_client_slug
      ),
      true
    )
    and coalesce(
      (
        select lower(coalesce(data ->> 'status', 'active'))
          not in ('suspended', 'inactive', 'disabled')
        from public.clients
        where slug = p_client_slug
      ),
      true
    );
$$;

revoke all on function public.master_company_is_active(text) from public;
grant execute on function public.master_company_is_active(text) to anon, authenticated, service_role;

do $$
declare
  v_table text;
  v_tenant_column text;
  v_tables text[] := array[
    'clients',
    'companies',
    'manager_profiles',
    'schedules',
    'boats',
    'bookings',
    'booking_seats',
    'expenses',
    'mercadopago_connections',
    'mercadopago_oauth_states',
    'promotions',
    'cancellation_policies',
    'manager_trip_cancellations'
  ];
begin
  foreach v_table in array v_tables loop
    v_tenant_column := case when v_table = 'clients' then 'slug' else 'client_slug' end;
    execute format(
      'drop policy if exists master_active_company_guard on public.%I',
      v_table
    );
    execute format(
      'create policy master_active_company_guard on public.%I as restrictive for all to anon, authenticated using (public.master_company_is_active(%I)) with check (public.master_company_is_active(%I))',
      v_table,
      v_tenant_column,
      v_tenant_column
    );
  end loop;
end;
$$;

create or replace function public.master_guard_active_company_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_client_slug text;
begin
  if tg_op = 'DELETE' then
    v_client_slug := coalesce(to_jsonb(old) ->> 'client_slug', to_jsonb(old) ->> 'slug');
  else
    v_client_slug := coalesce(to_jsonb(new) ->> 'client_slug', to_jsonb(new) ->> 'slug');
  end if;
  if not public.master_company_is_active(v_client_slug) then
    raise exception 'COMPANY_SUSPENDED';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

do $$
declare
  v_table text;
  v_operation text;
  v_tables text[] := array[
    'schedules',
    'boats',
    'bookings',
    'booking_seats',
    'expenses',
    'promotions',
    'cancellation_policies',
    'manager_trip_cancellations'
  ];
begin
  foreach v_table in array v_tables loop
    v_operation := case
      when v_table in ('bookings', 'booking_seats') then 'insert'
      else 'insert or update or delete'
    end;
    execute format(
      'drop trigger if exists master_active_company_write_guard on public.%I',
      v_table
    );
    execute format(
      'create trigger master_active_company_write_guard before %s on public.%I for each row execute function public.master_guard_active_company_write()',
      v_operation,
      v_table
    );
  end loop;
end;
$$;
