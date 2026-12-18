import { getCustomerSupabase, getSupabase, formatSupabaseError } from './supabase';
import { createCheckoutRequestId } from './checkoutRequestId';

function throwOnError(error) {
  if (error) throw new Error(formatSupabaseError(error));
}

async function getFunctionError(error) {
  const response = error.context instanceof Response
    ? await error.context.clone().json().catch(() => null)
    : null;
  return response?.error ?? response?.message ?? formatSupabaseError(error);
}

export async function getPublicCancellationPolicy(clientSlug) {
  const { data, error } = await getSupabase().rpc('get_public_cancellation_policy', {
    p_client_slug: clientSlug,
  });
  throwOnError(error);
  if (
    typeof data?.version !== 'number'
    || !Number.isInteger(data.version)
    || data.version < 0
    || typeof data?.configured !== 'boolean'
    || typeof data?.refundPercentage !== 'number'
    || data.refundPercentage < 0
    || data.refundPercentage > 100
    || typeof data?.minimumDays !== 'number'
    || !Number.isInteger(data.minimumDays)
    || data.minimumDays < 0
    || data.minimumDays > 3650
    || typeof data?.minimumHours !== 'number'
    || !Number.isInteger(data.minimumHours)
    || data.minimumHours < 0
    || data.minimumHours > 23
  ) {
    throw new Error('O banco retornou uma política de cancelamento inválida.');
  }
  return data;
}

export async function previewBookingCancellation(bookingId, passengerCount) {
  const { data, error } = await getCustomerSupabase().rpc('preview_booking_cancellation', {
    p_booking_id: bookingId,
    p_passenger_count: passengerCount,
  });
  throwOnError(error);
  if (typeof data?.canCancel !== 'boolean') {
    throw new Error('O banco retornou uma prévia de cancelamento inválida.');
  }
  return data;
}

export async function getCustomerCancellationRequests() {
  const { data, error } = await getCustomerSupabase()
    .from('booking_cancellations')
    .select('id, booking_id, passenger_count, seat_numbers, refund_amount, actual_refund_amount, payment_mode, status, failure_reason, source, created_at')
    .order('created_at', { ascending: false });
  throwOnError(error);
  if (!Array.isArray(data)) {
    throw new Error('O banco retornou uma lista de cancelamentos inválida.');
  }
  return data;
}

export async function createCustomerCancellation(bookingId, passengerCount) {
  return requestBookingCancellation(bookingId, passengerCount, createCheckoutRequestId());
}

export async function requestBookingCancellation(bookingId, passengerCount, requestId) {
  const { data, error } = await getCustomerSupabase().functions.invoke(
    'request-booking-cancellation',
    { body: { bookingId, passengerCount, requestId } },
  );
  if (error) throw new Error(await getFunctionError(error));
  if (typeof data?.status !== 'string') {
    throw new Error('Não foi possível confirmar o recebimento do pedido de cancelamento.');
  }
  return data;
}

export async function cancelManagerTripDeparture(clientSlug, trip) {
  const { data, error } = await getSupabase().functions.invoke(
    'request-booking-cancellation',
    {
      body: {
        action: 'cancel-manager-trip',
        clientSlug,
        tripId: trip.tripId,
        tripKind: trip.kind,
        travelDate: trip.date,
      },
    },
  );
  if (error) throw new Error(await getFunctionError(error));
  if (
    typeof data?.tripCancellationId !== 'string'
    || !Array.isArray(data?.cancellations)
    || !Array.isArray(data?.refunds)
  ) {
    throw new Error('O banco não confirmou o cancelamento da viagem.');
  }
  return data;
}

export async function reopenManagerTripDeparture(clientSlug, cancellationId, delayHours) {
  const { data, error } = await getSupabase().functions.invoke(
    'request-booking-cancellation',
    {
      body: {
        action: 'reopen-manager-trip',
        clientSlug,
        cancellationId,
        delayHours,
      },
    },
  );
  if (error) throw new Error(await getFunctionError(error));
  if (
    typeof data?.tripId !== 'string'
    || typeof data?.travelDate !== 'string'
    || typeof data?.departure !== 'string'
  ) {
    throw new Error('O banco não confirmou a reabertura da viagem.');
  }
  return data;
}

export async function resumeBookingCancellation(cancellationId) {
  const { data, error } = await getCustomerSupabase().functions.invoke(
    'request-booking-cancellation',
    { body: { action: 'resume', cancellationId } },
  );
  if (error) throw new Error(await getFunctionError(error));
  if (typeof data?.status !== 'string') {
    throw new Error('Não foi possível atualizar o status do cancelamento.');
  }
  return data;
}

export async function getManagerCancellationPolicy(clientSlug) {
  const { data, error } = await getSupabase().rpc('get_manager_cancellation_policy', {
    p_client_slug: clientSlug,
  });
  throwOnError(error);
  return data;
}

export async function saveManagerCancellationPolicy(clientSlug, policy) {
  const { data, error } = await getSupabase().rpc('save_manager_cancellation_policy', {
    p_client_slug: clientSlug,
    p_refund_percentage: policy.refundPercentage,
    p_minimum_days: policy.minimumDays,
    p_minimum_hours: policy.minimumHours,
  });
  throwOnError(error);
  return data;
}

export async function getManagerCancellationRequests(clientSlug) {
  const { data, error } = await getSupabase().rpc('get_manager_cancellation_requests', {
    p_client_slug: clientSlug,
  });
  throwOnError(error);
  if (!Array.isArray(data)) {
    throw new Error('O banco retornou uma lista de cancelamentos inválida.');
  }
  return data;
}

export async function getManagerCancellationSummary(clientSlug) {
  const { data, error } = await getSupabase().rpc('get_manager_cancellation_summary', {
    p_client_slug: clientSlug,
  });
  throwOnError(error);
  if (!Array.isArray(data)) {
    throw new Error('O banco retornou um resumo de cancelamentos inválido.');
  }
  return data;
}

export async function confirmManagerCancellationRefund(clientSlug, cancellationId, actualAmount) {
  const { data, error } = await getSupabase().rpc('confirm_manager_cancellation_refund', {
    p_client_slug: clientSlug,
    p_cancellation_id: cancellationId,
    p_actual_amount: actualAmount,
  });
  throwOnError(error);
  return data;
}
