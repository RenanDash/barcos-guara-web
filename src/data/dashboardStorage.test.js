import assert from 'node:assert/strict';
import test from 'node:test';
import {
  summarizeBookingStatuses,
  summarizePaidOperations,
  summarizePaidPayments,
  summarizePaidTripsToRealize,
  summarizePaymentsByType,
  summarizeUpcomingTrips,
  getAvailableMercadoPagoFeeSummary,
  sumMercadoPagoFeeCents,
  summarizeMercadoPagoFees,
} from './dashboardSummary.js';

test('keeps failed or pending fee history unavailable instead of dereferencing a null summary', () => {
  assert.equal(getAvailableMercadoPagoFeeSummary({
    loading: false,
    error: '',
    summary: null,
  }), null);
  assert.equal(getAvailableMercadoPagoFeeSummary({
    loading: false,
    error: 'request failed',
    summary: null,
  }), null);
  assert.equal(getAvailableMercadoPagoFeeSummary({
    loading: true,
    error: '',
    summary: { reportedCents: 0, estimatedCents: 0 },
  }), null);
});

test('sums reported Mercado Pago fees and ignores missing or invalid values', () => {
  assert.equal(sumMercadoPagoFeeCents([
    { mercadopago_fee_amount: '1.25' },
    { mercadopago_fee_amount: 0.8 },
    { mercadopago_fee_amount: null },
    { mercadopago_fee_amount: 'invalid' },
  ]), 205);
});

test('separates reported fees from per-payment estimates for Pix and credit', () => {
  assert.deepEqual(summarizeMercadoPagoFees([
    { payment_method: 'pix', payment_type: 'pix', payment_amount: '1.00', mercadopago_fee_amount: null },
    { payment_method: 'pix', payment_type: 'pix', payment_amount: '2.00', mercadopago_fee_amount: null },
    { payment_method: 'credit_card', payment_type: 'credit_card', payment_amount: '10.00', mercadopago_fee_amount: null },
    { payment_method: 'pix', payment_type: 'pix', payment_amount: '5.00', mercadopago_fee_amount: '0.07' },
    { payment_type: 'cash', payment_amount: '20.00', mercadopago_fee_amount: null },
    { payment_method: null, payment_type: 'pix', payment_amount: '10.00', mercadopago_fee_amount: null },
    { payment_method: 'credit_card', payment_type: 'credit_card', payment_amount: null, mercadopago_fee_amount: null },
  ]), {
    estimatedCents: 53,
    reportedCents: 7,
    unavailableTransactions: 1,
  });
});

test('paid summary counts passengers and excludes unknown amounts from revenue', () => {
  const summary = summarizePaidPayments([
    { passengers: 2, payment_amount: '80.25' },
    { passengers: 1, payment_amount: null },
  ]);

  assert.deepEqual(summary, {
    amountCents: 8025,
    bookings: 2,
    passengers: 3,
    passengersWithAmount: 2,
    passengersWithoutAmount: 1,
  });
});

test('payment type breakdown keeps missing types and amounts visible', () => {
  const summary = summarizePaymentsByType([
    { payment_type: 'pix', payment_amount: 50, passengers: 2 },
    { payment_type: null, payment_amount: null, passengers: 1 },
  ]);

  assert.deepEqual(summary, [
    {
      paymentType: 'pix',
      amountCents: 5000,
      passengers: 2,
      passengersWithoutAmount: 0,
    },
    {
      paymentType: 'not_reported',
      amountCents: 0,
      passengers: 1,
      passengersWithoutAmount: 1,
    },
  ]);
});

test('trip and route breakdowns include only paid reservations', () => {
  const breakdown = summarizePaidOperations([
    {
      payment_status: 'paid',
      trip_kind: 'tour',
      route: 'Ilha → Porto',
      payment_amount: 120,
      passengers: 2,
    },
    {
      payment_status: 'pending',
      trip_kind: 'tour',
      route: 'Ilha → Porto',
      payment_amount: 120,
      passengers: 1,
    },
  ]);

  assert.deepEqual(breakdown.tripTypes, [
    {
      kind: 'tour',
      amountCents: 12000,
      passengers: 2,
      passengersWithoutAmount: 0,
    },
  ]);
  assert.deepEqual(breakdown.routes, [
    {
      route: 'Ilha → Porto',
      amountCents: 12000,
      passengers: 2,
      passengersWithoutAmount: 0,
    },
  ]);
});

test('upcoming occupancy counts paid and unexpired seats, not expired holds', () => {
  const now = new Date('2026-12-13T12:00:00.000Z').getTime();
  const bookings = [
    {
      trip_kind: 'weekly',
      trip_id: 'trip-1',
      travel_date: '2026-12-14',
      departure: '09:00',
      route: 'Guará → Ilha',
      passengers: 2,
      payment_status: 'paid',
      capacity_snapshot: 8,
    },
    {
      trip_kind: 'weekly',
      trip_id: 'trip-1',
      travel_date: '2026-12-14',
      departure: '09:00',
      route: 'Guará → Ilha',
      passengers: 1,
      payment_status: 'pending',
      payment_expires_at: '2026-12-13T12:15:00.000Z',
      capacity_snapshot: 8,
    },
    {
      trip_kind: 'weekly',
      trip_id: 'trip-1',
      travel_date: '2026-12-14',
      departure: '09:00',
      route: 'Guará → Ilha',
      passengers: 3,
      payment_status: 'pending',
      payment_expires_at: '2026-12-13T11:00:00.000Z',
      capacity_snapshot: 8,
    },
  ];

  assert.deepEqual(summarizeUpcomingTrips(bookings, now), [{
    key: 'weekly|trip-1|2026-12-14|09:00',
    date: '2026-12-14',
    departure: '09:00',
    route: 'Guará → Ilha',
    kind: 'weekly',
    capacity: 8,
    passengers: 3,
    paidPassengers: 2,
    pendingPassengers: 1,
  }]);
  assert.deepEqual(
    summarizeBookingStatuses(bookings, now).map(({ status, passengers }) => ({ status, passengers })),
    [
      { status: 'expired', passengers: 3 },
      { status: 'paid', passengers: 2 },
      { status: 'pending', passengers: 1 },
    ],
  );
});

test('paid trips to realize include only future paid departures and aggregate passengers and value', () => {
  const now = new Date('2026-12-13T20:00:00.000Z');
  const summary = summarizePaidTripsToRealize([
    {
      payment_status: 'paid',
      trip_kind: 'weekly',
      trip_id: 'already-left',
      travel_date: '2026-12-13',
      departure: '16:00',
      route: 'A → B',
      passengers: 2,
      payment_amount: 40,
    },
    {
      payment_status: 'paid',
      trip_kind: 'weekly',
      trip_id: 'tomorrow',
      travel_date: '2026-12-14',
      departure: '09:00',
      route: 'A → B',
      passengers: 2,
      payment_amount: 35.5,
    },
    {
      payment_status: 'paid',
      trip_kind: 'weekly',
      trip_id: 'tomorrow',
      travel_date: '2026-12-14',
      departure: '09:00',
      route: 'A → B',
      passengers: 1,
      payment_amount: null,
    },
    {
      payment_status: 'pending',
      trip_kind: 'special',
      trip_id: 'pending',
      travel_date: '2026-12-15',
      departure: '10:00',
      route: 'A → C',
      passengers: 4,
      payment_amount: 80,
    },
  ], now);

  assert.deepEqual(summary, {
    amountCents: 3550,
    bookings: 2,
    passengers: 3,
    passengersWithoutAmount: 1,
    trips: 1,
  });
});
