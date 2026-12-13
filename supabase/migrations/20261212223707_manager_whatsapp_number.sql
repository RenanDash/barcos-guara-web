create or replace function public.save_manager_whatsapp_number(
  p_client_slug text,
  p_whatsapp_number text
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
  if coalesce(p_whatsapp_number, '') <> ''
    and p_whatsapp_number !~ '^[1-9][0-9]{7,14}$'
  then
    raise exception using errcode = '22023', message = 'Número de WhatsApp inválido.';
  end if;

  update public.clients
  set data = case
    when coalesce(p_whatsapp_number, '') = '' then data - 'whatsappNumber'
    else jsonb_set(data, '{whatsappNumber}', to_jsonb(p_whatsapp_number), true)
  end
  where slug = p_client_slug;

  if not found then
    raise exception using errcode = 'P0002', message = 'Cliente não encontrado.';
  end if;
end;
$$;

revoke all on function public.save_manager_whatsapp_number(text, text) from public, anon;
grant execute on function public.save_manager_whatsapp_number(text, text) to authenticated;
