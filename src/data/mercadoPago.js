import { getSupabase } from './supabase';

async function invokeFunction(name) {
  const { data, error } = await getSupabase().functions.invoke(name);
  if (error) {
    const response = error.context instanceof Response ? await error.context.clone().json().catch(() => null) : null;
    throw new Error(response?.error ?? error.message);
  }
  return data;
}

export async function getMercadoPagoAccountStatus() {
  return invokeFunction('mercadopago-account-status');
}

export async function startMercadoPagoConnection() {
  const { data, error } = await getSupabase().functions.invoke('mercadopago-oauth-start');
  if (error) {
    const response = error.context instanceof Response ? await error.context.clone().json().catch(() => null) : null;
    throw new Error(response?.error ?? error.message);
  }
  if (!data?.authorizationUrl) throw new Error('O Mercado Pago não retornou o link de autorização.');
  return data.authorizationUrl;
}

export async function createPixPayment(clientSlug, booking, checkoutRequestId) {
  const { data, error } = await getSupabase().functions.invoke('create-pix-payment', {
    body: { clientSlug, booking, checkoutRequestId },
  });
  if (error) {
    const response = error.context instanceof Response ? await error.context.clone().json().catch(() => null) : null;
    throw new Error(response?.error ?? error.message);
  }
  return data;
}

export async function getPixPaymentStatus(bookingId, checkoutToken) {
  const { data, error } = await getSupabase().functions.invoke('pix-payment-status', {
    body: { bookingId, checkoutToken },
  });
  if (error) {
    const response = error.context instanceof Response ? await error.context.clone().json().catch(() => null) : null;
    throw new Error(response?.error ?? error.message);
  }
  return data;
}
