export function normalizeWhatsAppNumber(value) {
  const input = typeof value === 'string' ? value.trim() : '';
  if (!input) return '';

  const digits = input.replace(/\D/g, '');
  if (input.startsWith('+')) {
    return digits.length >= 8 && digits.length <= 15 && !digits.startsWith('0')
      ? digits
      : null;
  }
  if (digits.startsWith('55') && [12, 13].includes(digits.length)) return digits;
  if ([10, 11].includes(digits.length)) return `55${digits}`;
  return null;
}

export function formatWhatsAppNumberForInput(value) {
  const number = normalizeWhatsAppNumber(value);
  if (!number) return typeof value === 'string' ? value : '';
  if (!number.startsWith('55') || ![12, 13].includes(number.length)) {
    return `+${number}`;
  }

  const localNumber = number.slice(2);
  const subscriberNumber = localNumber.slice(2);
  const splitAt = subscriberNumber.length === 9 ? 5 : 4;
  return `(${localNumber.slice(0, 2)}) ${subscriberNumber.slice(0, splitAt)}-${subscriberNumber.slice(splitAt)}`;
}

export function getWhatsAppContactUrl(value) {
  const number = normalizeWhatsAppNumber(value);
  if (!number) return '';
  const message = encodeURIComponent('Olá! Tenho uma dúvida sobre as viagens.');
  return `https://wa.me/${number}?text=${message}`;
}
