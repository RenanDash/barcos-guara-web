import { getSupabase, formatSupabaseError } from './supabase';

export const MANAGER_SESSION_KEY = 'barcos-guara-manager';

export function getLocalData(clientSlug) {
  const readClientData = (key) => {
    const stored = localStorage.getItem(key);
    if (!stored) return undefined;
    return JSON.parse(stored)[clientSlug];
  };

  return {
    boats: readClientData('barcos-guara-boats'),
    bookings: readClientData('barcos-guara-bookings'),
    expenses: readClientData('barcos-guara-expenses'),
    schedule: readClientData('barcos-guara-schedules'),
  };
}

function throwOnError(error) {
  if (error) throw new Error(formatSupabaseError(error));
}

export async function getClients() {
  const { data, error } = await getSupabase()
    .from('clients')
    .select('data')
    .order('slug');
  throwOnError(error);
  return data.map((row) => row.data);
}

export async function saveManagerPrimaryColor(clientSlug, primaryColor) {
  const { error } = await getSupabase().rpc('save_manager_primary_color', {
    p_client_slug: clientSlug,
    p_primary_color: primaryColor,
  });
  throwOnError(error);
}

export async function saveManagerWhatsAppNumber(clientSlug, whatsappNumber) {
  const { error } = await getSupabase().rpc('save_manager_whatsapp_number', {
    p_client_slug: clientSlug,
    p_whatsapp_number: whatsappNumber || null,
  });
  throwOnError(error);
}

export async function getManagerSlug() {
  const supabase = getSupabase();
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  throwOnError(sessionError);
  if (!session) return null;

  const { data, error } = await supabase
    .from('manager_profiles')
    .select('client_slug')
    .eq('user_id', session.user.id)
    .maybeSingle();
  throwOnError(error);
  return data?.client_slug ?? null;
}

export async function signInManager(username, password) {
  const supabase = getSupabase();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: `${username.trim().toLowerCase()}@manager.barcos-guara.invalid`,
    password,
  });
  throwOnError(error);

  const { data: client, error: clientError } = await supabase
    .from('manager_profiles')
    .select('client_slug')
    .eq('user_id', data.user.id)
    .maybeSingle();

  if (clientError || !client) {
    await supabase.auth.signOut();
    throw new Error(clientError
      ? formatSupabaseError(clientError)
      : 'Este usuário não está vinculado a um cliente.');
  }
  return client.client_slug;
}

export async function updateManagerPassword(currentPassword, newPassword) {
  const supabase = getSupabase();
  const managerSlug = await getManagerSlug();
  if (!managerSlug) {
    throw new Error('A conta autenticada não está vinculada a um gerente.');
  }

  const { data: { user }, error: userError } = await supabase.auth.getUser();
  throwOnError(userError);
  if (!user?.email) {
    throw new Error('Não foi possível identificar a conta do gerente.');
  }

  const { error: reauthenticationError } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: currentPassword,
  });
  throwOnError(reauthenticationError);

  const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
  throwOnError(updateError);
}

export async function signInManagerWithGoogle() {
  const { error } = await getSupabase().auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${window.location.origin}/login` },
  });
  throwOnError(error);
}

export async function linkManagerGoogleIdentity() {
  const { error } = await getSupabase().auth.linkIdentity({
    provider: 'google',
    options: { redirectTo: `${window.location.origin}/gerenciamento` },
  });
  throwOnError(error);
}

export async function hasManagerGoogleIdentity() {
  const { data, error } = await getSupabase().auth.getUserIdentities();
  throwOnError(error);
  return Boolean(data.identities?.some((identity) => identity.provider === 'google'));
}

export async function signOutManager() {
  const { error } = await getSupabase().auth.signOut();
  throwOnError(error);
}

export async function importLocalData(clientSlug, localData) {
  const supabase = getSupabase();
  if (localData.boats?.length) {
    const { error } = await supabase.from('boats').upsert(
      localData.boats.map((boat) => ({
        id: boat.id,
        client_slug: clientSlug,
        name: boat.name,
        capacity: Number(boat.capacity),
      })),
      { onConflict: 'id' },
    );
    throwOnError(error);
  }
  if (localData.schedule) {
    const { error } = await supabase.rpc('save_manager_schedule', {
      p_client_slug: clientSlug,
      p_config: localData.schedule,
    });
    throwOnError(error);
  }
  if (localData.expenses?.length) {
    const { error } = await supabase.from('expenses').upsert(
      localData.expenses.map((expense) => ({
        id: expense.id,
        client_slug: clientSlug,
        expense_date: expense.date,
        category: expense.category,
        description: expense.description,
        amount: Number(expense.amount),
        recurring: Boolean(expense.recurring),
      })),
      { onConflict: 'id' },
    );
    throwOnError(error);
  }
  if (localData.bookings?.length) {
    const { error } = await supabase.from('bookings').upsert(
      localData.bookings.map((booking) => ({
        id: booking.id,
        client_slug: clientSlug,
        trip_id: booking.tripId ?? `${booking.route}|${booking.departure}`,
        trip_kind: booking.kind ?? 'weekly',
        travel_date: booking.date,
        route: booking.route,
        departure: booking.departure,
        price: booking.price ?? '',
        customer_name: booking.nome,
        customer_phone: booking.telefone,
        passengers: Number(booking.passageiros),
        notes: booking.observacao ?? '',
      })),
      { onConflict: 'id' },
    );
    throwOnError(error);
  }
}
