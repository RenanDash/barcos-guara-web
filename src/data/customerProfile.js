import { formatBrazilianPhone, normalizeEmail } from './inputMasks.js';

const STORAGE_KEY = 'barcosGuaraCustomerProfile:v1';

const emptyProfile = {
  nome: '',
  telefone: '',
  email: '',
};

export function readCustomerProfile(storage) {
  try {
    const storedProfile = (storage ?? globalThis.localStorage).getItem(STORAGE_KEY);
    if (!storedProfile) {
      return { profile: { ...emptyProfile }, error: '' };
    }

    const parsedProfile = JSON.parse(storedProfile);
    if (!parsedProfile || typeof parsedProfile !== 'object' || Array.isArray(parsedProfile)) {
      throw new Error('Invalid customer profile.');
    }

    return {
      profile: {
        nome: typeof parsedProfile.nome === 'string' ? parsedProfile.nome : '',
        telefone: typeof parsedProfile.telefone === 'string'
          ? formatBrazilianPhone(parsedProfile.telefone)
          : '',
        email: typeof parsedProfile.email === 'string'
          ? normalizeEmail(parsedProfile.email)
          : '',
      },
      error: '',
    };
  } catch {
    return {
      profile: { ...emptyProfile },
      error: 'Não foi possível carregar os dados salvos neste navegador.',
    };
  }
}

export function saveCustomerProfile(profile, storage) {
  try {
    (storage ?? globalThis.localStorage).setItem(STORAGE_KEY, JSON.stringify({
      nome: String(profile.nome ?? '').trim(),
      telefone: formatBrazilianPhone(profile.telefone),
      email: normalizeEmail(profile.email),
    }));
    return '';
  } catch {
    return 'Não foi possível salvar os dados neste navegador. Você ainda pode continuar com a reserva.';
  }
}
