create or replace function public.get_manager_cancellation_summary(p_client_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_result jsonb;
begin
  if not public.is_manager_for(p_client_slug) then
    raise exception using errcode = '42501', message = 'Acesso não autorizado.';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'status', cancellation.status,
      'refundAmount', cancellation.refund_amount,
      'actualRefundAmount', cancellation.actual_refund_amount,
      'createdAt', cancellation.created_at
    )
    order by cancellation.created_at
  ), '[]'::jsonb)
  into v_result
  from public.booking_cancellations as cancellation
  where cancellation.client_slug = p_client_slug;

  return v_result;
end;
$function$;

revoke all on function public.get_manager_cancellation_summary(text)
  from public, anon;
grant execute on function public.get_manager_cancellation_summary(text)
  to authenticated;

notify pgrst, 'reload schema';
