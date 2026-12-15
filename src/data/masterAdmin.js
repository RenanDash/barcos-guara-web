import { getSupabase, formatSupabaseError } from './supabase';

export async function masterAdminRequest(action, payload = {}) {
  const { data, error } = await getSupabase().functions.invoke('master-admin', {
    body: { action, payload },
  });
  if (error) {
    let responseMessage = '';
    if (error.context instanceof Response) {
      try {
        const response = await error.context.clone().json();
        responseMessage = response.message ?? '';
      } catch {
        responseMessage = '';
      }
    }
    throw new Error(responseMessage || formatSupabaseError(error));
  }
  return data;
}

export async function getMasterAuthorization() {
  const { data, error } = await getSupabase().auth.getSession();
  if (error) throw new Error(formatSupabaseError(error));
  if (!data.session) return { isMaster: false, mfaRequired: false };
  const result = await masterAdminRequest('authorize');
  return {
    isMaster: result.isMaster === true,
    mfaRequired: result.mfaRequired === true,
  };
}
