import { getSupabase, formatSupabaseError } from './supabase';

function throwOnError(error) {
  if (error) throw new Error(formatSupabaseError(error));
}

export async function signInCustomer(email, password) {
  const { data, error } = await getSupabase().auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  throwOnError(error);
  return data.user;
}

export async function signUpCustomer(email, password, name) {
  const { data, error } = await getSupabase().auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      data: { full_name: name.trim() },
      emailRedirectTo: `${window.location.origin}/minhas-passagens`,
    },
  });
  throwOnError(error);
  return data;
}

export async function signInCustomerWithGoogle() {
  const { error } = await getSupabase().auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${window.location.origin}/minhas-passagens` },
  });
  throwOnError(error);
}

export async function requestPasswordReset(email) {
  const { error } = await getSupabase().auth.resetPasswordForEmail(
    email.trim().toLowerCase(),
    { redirectTo: `${window.location.origin}/minhas-passagens?password_reset=1` },
  );
  throwOnError(error);
}

export async function updateCustomerPassword(password) {
  const { data, error } = await getSupabase().auth.updateUser({ password });
  throwOnError(error);
  return data.user;
}

export async function getVerifiedCustomerBookings() {
  const { data: { user }, error: userError } = await getSupabase().auth.getUser();
  throwOnError(userError);
  if (!user?.email || !user.email_confirmed_at) {
    throw new Error('Confirme seu e-mail para consultar as passagens.');
  }

  const { data, error } = await getSupabase()
    .from('bookings')
    .select('id, client_slug, travel_date, route, departure, passengers, payment_status, payment_amount')
    .eq('customer_email', user.email.toLowerCase())
    .order('travel_date', { ascending: false })
    .order('departure');
  throwOnError(error);
  return data;
}

export async function signOutCustomer() {
  const { error } = await getSupabase().auth.signOut();
  throwOnError(error);
}
