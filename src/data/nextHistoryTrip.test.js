import assert from 'node:assert/strict';
import test from 'node:test';
import { findNextHistoryTrip } from './nextHistoryTrip.js';

test('finds the earliest upcoming scheduled trip and ignores today departures already passed', () => {
  const config = { special: [] };
  const getScheduledTripsForDate = (_config, date) => {
    if (date === '2026-12-13') {
      return [{
        tripId: 'past',
        kind: 'weekly',
        route: 'A → B',
        departure: '16:00',
      }];
    }
    if (date === '2026-12-14') {
      return [{
        tripId: 'next',
        kind: 'weekly',
        route: 'A → C',
        departure: '09:00',
      }];
    }
    return [];
  };

  const trip = findNextHistoryTrip(
    config,
    [],
    '2026-12-13',
    new Date('2026-12-13T20:00:00.000Z'),
    getScheduledTripsForDate,
  );

  assert.equal(trip.tripId, 'next');
  assert.equal(trip.date, '2026-12-14');
});

test('finds a future trip from an active paid booking and returns null when none are available', () => {
  const booking = {
    tripId: 'booked',
    kind: 'special',
    date: '2026-12-16',
    route: 'B → D',
    departure: '11:00',
    paymentStatus: 'paid',
  };
  const getScheduledTripsForDate = () => [];
  const now = new Date('2026-12-13T20:00:00.000Z');

  const trip = findNextHistoryTrip(
    { special: [] },
    [booking],
    '2026-12-13',
    now,
    getScheduledTripsForDate,
  );
  assert.equal(trip.tripId, 'booked');
  assert.equal(trip.date, '2026-12-16');

  assert.equal(
    findNextHistoryTrip({ special: [] }, [], '2026-12-13', now, getScheduledTripsForDate),
    null,
  );
});

test('skips a cancelled departure when finding the next trip', () => {
  const cancelledTrip = {
    tripId: 'cancelled',
    kind: 'weekly',
    date: '2026-12-14',
  };
  const getScheduledTripsForDate = (_config, date) => {
    if (date === '2026-12-14') {
      return [{
        tripId: 'cancelled',
        kind: 'weekly',
        route: 'A → B',
        departure: '09:00',
      }];
    }
    if (date === '2026-12-15') {
      return [{
        tripId: 'next',
        kind: 'weekly',
        route: 'A → C',
        departure: '10:00',
      }];
    }
    return [];
  };

  const trip = findNextHistoryTrip(
    { special: [] },
    [],
    '2026-12-13',
    new Date('2026-12-13T20:00:00.000Z'),
    getScheduledTripsForDate,
    [cancelledTrip],
  );

  assert.equal(trip.tripId, 'next');
  assert.equal(trip.date, '2026-12-15');
});
