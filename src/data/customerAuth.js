import { getCustomerSupabase, formatSupabaseError } from './supabase';

function throwOnError(error) {
  if (error) throw new Error(formatSupabaseError(error));
}

function getCustomerPortalUrl(clientSlug = '', passwordReset = false) {
  const searchParams = new URLSearchParams();
  if (clientSlug) searchParams.set('client', clientSlug);
  if (passwordReset) searchParams.set('password_reset', '1');
  const query = searchParams.toString();
  return `${window.location.origin}/minhas-passagens${query ? `?${query}` : ''}`;
}

export async function signInCustomer(email, password) {
  const { data, error } = await getCustomerSupabase().auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  throwOnError(error);
  return data.user;
}

export async function signUpCustomer(email, password, name, clientSlug = '') {
  const { data, error } = await getCustomerSupabase().auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      data: { full_name: name.trim() },
      emailRedirectTo: getCustomerPortalUrl(clientSlug),
    },
  });
  throwOnError(error);
  return data;
}

export async function signInCustomerWithGoogle(clientSlug = '', redirectTo = '') {
  const { error } = await getCustomerSupabase().auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: redirectTo || getCustomerPortalUrl(clientSlug) },
  });
  if (!error) return;

  const message = formatSupabaseError(error);
  if (/unsupported provider|provider is not enabled/i.test(message)) {
    throw new Error(
      'O login com Google ainda não está habilitado no Supabase. Ative o provedor Google em Authentication → Sign In / Providers e configure as credenciais OAuth.',
    );
  }
  throw new Error(message);
}

export async function requestPasswordReset(email, clientSlug = '') {
  const { error } = await getCustomerSupabase().auth.resetPasswordForEmail(
    email.trim().toLowerCase(),
    { redirectTo: getCustomerPortalUrl(clientSlug, true) },
  );
  throwOnError(error);
}

export async function updateCustomerPassword(password) {
  const { data, error } = await getCustomerSupabase().auth.updateUser({ password });
  throwOnError(error);
  return data.user;
}

export async function getVerifiedCustomerBookings(clientSlug = '') {
  const { data: { user }, error: userError } = await getCustomerSupabase().auth.getUser();
  throwOnError(userError);
  if (!user?.email || !user.email_confirmed_at) {
    throw new Error('Confirme seu e-mail para consultar as passagens.');
  }

  let bookingsQuery = getCustomerSupabase()
    .from('bookings')
    .select('id, booking_number, client_slug, travel_date, route, departure, passengers, payment_status, payment_method, payment_amount, promotion_code_snapshot, promotion_subtotal, promotion_discount, created_at')
    .eq('customer_email', user.email.toLowerCase())
    .order('travel_date', { ascending: false })
    .order('departure');
  if (clientSlug) bookingsQuery = bookingsQuery.eq('client_slug', clientSlug);

  const { data, error } = await bookingsQuery;
  throwOnError(error);
  return data;
}

export async function resumeCustomerPendingPayment(bookingId) {
  const { data, error } = await getCustomerSupabase().functions.invoke('resume-pix-payment', {
    body: { bookingId },
  });
  if (error) {
    const response = error.context instanceof Response
      ? await error.context.clone().json().catch(() => null)
      : null;
    throw new Error(response?.error ?? formatSupabaseError(error));
  }
  return data;
}

export async function signOutCustomer() {
  const { error } = await getCustomerSupabase().auth.signOut();
  throwOnError(error);
}
