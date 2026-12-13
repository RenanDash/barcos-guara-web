export function normalizePromotionCode(code) {
  return typeof code === 'string' ? code.trim().toUpperCase() : '';
}

export function isValidPromotionCode(code) {
  return /^[A-Z]{4}\d{2}$/.test(normalizePromotionCode(code));
}

export function calculatePromotionDiscount(subtotal, discountType, discountValue) {
  if (
    !Number.isFinite(subtotal)
    || subtotal < 0
    || !Number.isFinite(discountValue)
    || discountValue <= 0
  ) {
    throw new Error('Os valores da promoção são inválidos.');
  }

  const subtotalCents = Math.round(subtotal * 100);
  const discountCents = Math.round(discountValue * 100);

  if (discountType === 'percentage' && discountValue <= 100) {
    return Math.min(subtotalCents, Math.round(subtotalCents * discountValue / 100)) / 100;
  }

  if (discountType === 'fixed') {
    return Math.min(subtotalCents, discountCents) / 100;
  }

  throw new Error('O tipo ou valor do desconto é inválido.');
}
