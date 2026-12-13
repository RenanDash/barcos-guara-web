const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

export function formatBrazilianPhone(value) {
  const rawValue = String(value ?? '');
  let digits = rawValue.replace(/\D/g, '');

  if (/^\s*\+55/.test(rawValue) && digits.length > 11) {
    digits = digits.slice(2);
  }
  digits = digits.slice(0, 11);

  if (!digits) return '';
  if (digits.length <= 2) {
    return `(${digits}${digits.length === 2 ? ')' : ''}`;
  }

  const subscriber = digits.slice(2);
  const prefixLength = digits.length === 11 ? 5 : 4;
  const prefix = subscriber.slice(0, prefixLength);
  const suffix = subscriber.slice(prefixLength);

  return `(${digits.slice(0, 2)}) ${prefix}${suffix ? `-${suffix}` : ''}`;
}

export function normalizeEmail(value) {
  return String(value ?? '').replace(/\s/g, '').toLowerCase();
}

export function isValidEmail(value) {
  const email = normalizeEmail(value);
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function parseCurrencyValue(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== 'string' || !value.trim()) return null;

  const normalizedValue = value.replace(/[^\d,.-]/g, '');
  const amountText = normalizedValue.includes(',')
    ? normalizedValue.replace(/\./g, '').replace(',', '.')
    : normalizedValue;
  if (!/\d/.test(amountText)) return null;
  const amount = Number(amountText);

  return Number.isFinite(amount) ? amount : null;
}

export function formatCurrencyValue(value) {
  const amount = parseCurrencyValue(value);
  return amount === null ? '' : currencyFormatter.format(amount);
}

export function formatCurrencyInput(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (!digits) return '';

  const amount = Number(digits) / 100;
  return Number.isFinite(amount) ? currencyFormatter.format(amount) : '';
}
