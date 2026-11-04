import { createClient } from '@supabase/supabase-js';

let client;

export function getSupabase() {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error('Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no arquivo .env.');
  }

  if (!client) {
    client = createClient(url, anonKey);
  }

  return client;
}

export function formatSupabaseError(error) {
  if (error.code === 'PGRST116') return 'Registro não encontrado.';
  if (error.code === '23505') return 'Já existe um registro com esses dados.';
  if (error.code === '42501') return 'Sua conta não tem permissão para esta operação.';
  return error.message || 'Não foi possível concluir a operação no Supabase.';
}
