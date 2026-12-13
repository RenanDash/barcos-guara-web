import { getSupabase, formatSupabaseError } from './supabase';

function throwOnError(error) {
  if (error) throw new Error(formatSupabaseError(error));
}

export async function getManagerPromotions(clientSlug) {
  const { data, error } = await getSupabase().rpc('get_manager_promotions', {
    p_client_slug: clientSlug,
  });
  throwOnError(error);
  if (!Array.isArray(data)) {
    throw new Error('O banco retornou uma lista de promoções inválida.');
  }
  return data;
}

export async function saveManagerPromotion(clientSlug, promotion) {
  const { data, error } = await getSupabase().rpc('save_manager_promotion', {
    p_client_slug: clientSlug,
    p_promotion_id: promotion.id ?? null,
    p_code: promotion.code,
    p_discount_type: promotion.discountType,
    p_discount_value: promotion.discountValue,
    p_validity_days: promotion.validityDays,
    p_max_uses: promotion.maxUses,
    p_is_active: promotion.isActive,
  });
  throwOnError(error);
  if (!data?.id) throw new Error('O banco não confirmou o salvamento da promoção.');
  return data;
}

export async function previewPromotion(clientSlug, code, subtotal) {
  const { data, error } = await getSupabase().rpc('preview_promotion', {
    p_client_slug: clientSlug,
    p_code: code,
    p_subtotal: subtotal,
  });
  throwOnError(error);
  if (typeof data?.valid !== 'boolean') {
    throw new Error('O banco retornou uma resposta de promoção inválida.');
  }
  if (!data.valid) {
    throw new Error(data.error || 'Não foi possível aplicar este cupom.');
  }
  return data;
}
