import { getSupabase, formatSupabaseError } from './supabase';

function throwInvokeError(error) {
  const message = formatSupabaseError(error);
  throw new Error(message);
}

async function getFunctionErrorMessage(error, functionName) {
  if (
    error?.name === 'FunctionsFetchError'
    || error?.message?.toLowerCase().includes('failed to send a request to the edge function')
  ) {
    return `Não foi possível acessar a função ${functionName}. Confirme se ela está implantada no mesmo projeto Supabase configurado no site e se a implantação inclui as configurações CORS atuais.`;
  }

  const response = await getFunctionErrorPayload(error);
  if (response?.code === 'NOT_FOUND') {
    return `A função ${functionName} não foi encontrada no projeto Supabase configurado.`;
  }
  return response?.error ?? response?.message ?? formatSupabaseError(error);
}

async function getFunctionErrorPayload(error) {
  return error.context instanceof Response
    ? await error.context.clone().json().catch(() => null)
    : null;
}

async function invokeFunction(name) {
  try {
    const { data, error } = await getSupabase().functions.invoke(name);
    if (error) throw new Error(await getFunctionErrorMessage(error, name));
    return data;
  } catch (error) {
    throwInvokeError(error);
  }
}

export async function getMercadoPagoAccountStatus() {
  return invokeFunction('mercadopago-account-status');
}

export async function startMercadoPagoConnection() {
  try {
    const { data, error } = await getSupabase().functions.invoke('mercadopago-oauth-start');
    if (error) throw new Error(await getFunctionErrorMessage(error, 'mercadopago-oauth-start'));
    if (!data?.authorizationUrl) throw new Error('O Mercado Pago não retornou o link de autorização.');
    return data.authorizationUrl;
  } catch (error) {
    throwInvokeError(error);
  }
}

export async function createMercadoPagoPayment(clientSlug, booking, checkoutRequestId, paymentMethod) {
  try {
    const { data, error } = await getSupabase().functions.invoke('create-pix-payment', {
      body: { clientSlug, booking, checkoutRequestId, paymentMethod },
    });
    if (error) {
      const payload = await getFunctionErrorPayload(error);
      if (
        payload?.code === 'PROMOTION_QUOTE_CHANGED'
        || payload?.code === 'CANCELLATION_POLICY_CHANGED'
      ) return payload;
      throw new Error(await getFunctionErrorMessage(error, 'create-pix-payment'));
    }
    return data;
  } catch (error) {
    throwInvokeError(error);
  }
}

export async function getMercadoPagoPaymentStatus(bookingId, checkoutToken) {
  try {
    const { data, error } = await getSupabase().functions.invoke('pix-payment-status', {
      body: { bookingId, checkoutToken },
    });
    if (error) throw new Error(await getFunctionErrorMessage(error, 'pix-payment-status'));
    return data;
  } catch (error) {
    throwInvokeError(error);
  }
}
