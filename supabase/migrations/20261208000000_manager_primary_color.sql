create or replace function public.save_manager_primary_color(
  p_client_slug text,
  p_primary_color text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_manager_for(p_client_slug) then
    raise exception using errcode = '42501', message = 'Acesso não autorizado.';
  end if;
  if p_primary_color is null or p_primary_color !~ '^#[0-9A-Fa-f]{6}$' then
    raise exception using errcode = '22023', message = 'Cor principal inválida.';
  end if;

  update public.clients
  set data = jsonb_set(data, '{primaryColor}', to_jsonb(lower(p_primary_color)), true)
  where slug = p_client_slug;

  if not found then
    raise exception using errcode = 'P0002', message = 'Cliente não encontrado.';
  end if;
end;
$$;

revoke all on function public.save_manager_primary_color(text, text) from public, anon;
grant execute on function public.save_manager_primary_color(text, text) to authenticated;
