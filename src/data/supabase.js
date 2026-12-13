import { createClient } from '@supabase/supabase-js';

let client;
let customerClient;

function getSupabaseCredentials() {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error('Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no arquivo .env.');
  }

  return { url, anonKey };
}

export function getSupabase() {
  const { url, anonKey } = getSupabaseCredentials();
  if (!client) {
    const path = window.location.pathname.replace(/\/+$/, '') || '/';
    const isManagerAuthCallback = path === '/login' || path === '/gerenciamento';
    client = createClient(url, anonKey, {
      auth: { detectSessionInUrl: isManagerAuthCallback },
    });
  }

  return client;
}

export function getCustomerSupabase() {
  const { url, anonKey } = getSupabaseCredentials();
  if (!customerClient) {
    customerClient = createClient(url, anonKey, {
      auth: {
        storageKey: `customer-auth-${new URL(url).hostname}`,
        detectSessionInUrl: true,
      },
    });
  }

  return customerClient;
}

export function formatSupabaseError(error) {
  const message = error?.message ?? '';
  const normalizedMessage = message.toLowerCase();
  if (
    normalizedMessage.includes('failed to fetch')
    || normalizedMessage.includes('fetch failed')
    || normalizedMessage.includes('network request failed')
    || normalizedMessage.includes('networkerror')
  ) {
    return 'Não foi possível conectar ao Supabase. Verifique sua internet, a configuração da URL e se o projeto do Supabase está ativo.';
  }
  if (error?.code === 'PGRST116') return 'Registro não encontrado.';
  if (error?.code === '23505') return 'Já existe um registro com esses dados.';
  if (error?.code === '42501') return 'Sua conta não tem permissão para esta operação.';
  return message || 'Não foi possível concluir a operação no Supabase.';
}
