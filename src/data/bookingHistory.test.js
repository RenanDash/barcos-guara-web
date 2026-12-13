import assert from 'node:assert/strict';
import test from 'node:test';
import { getHistoryTrips, getSeatLayout } from './bookingHistory.js';

test('history includes scheduled future trips without bookings and only recorded past trips', () => {
  const scheduledTrips = [
    { tripId: 'trip-1', kind: 'weekly', route: 'A → B', departure: '08:00', capacity: 6 },
  ];
  const bookings = [
    {
      tripId: 'old-trip',
      kind: 'special',
      date: '2026-12-01',
      route: 'C → D',
      departure: '09:00',
      capacitySnapshot: 4,
      paymentStatus: 'failed',
    },
  ];

  assert.equal(getHistoryTrips(scheduledTrips, bookings, '2026-12-20', '2026-12-13').length, 1);
  const pastTrips = getHistoryTrips(scheduledTrips, bookings, '2026-12-01', '2026-12-13');
  assert.equal(pastTrips.length, 1);
  assert.equal(pastTrips[0].tripId, 'old-trip');
});

test('seat layout repeats paid buyers, blocks active holds, and omits released seats', () => {
  const trip = {
    capacity: 6,
    bookings: [
      {
        paymentStatus: 'paid',
        passengers: 2,
        nome: 'Ana',
        seats: [
          { seatNumber: 1, releasedAt: null },
          { seatNumber: 2, releasedAt: null },
        ],
      },
      {
        paymentStatus: 'pending',
        paymentExpiresAt: '2026-12-20T12:00:00.000Z',
        seats: [{ seatNumber: 3, releasedAt: null }],
      },
      {
        paymentStatus: 'expired',
        seats: [{ seatNumber: 4, releasedAt: null }],
      },
      {
        paymentStatus: 'paid',
        seats: [{ seatNumber: 5, releasedAt: '2026-12-10T12:00:00.000Z' }],
      },
    ],
  };

  const layout = getSeatLayout(trip, Date.parse('2026-12-13T12:00:00.000Z'));

  assert.deepEqual(layout.rows.map((row) => row.length), [1, 2, 3]);
  assert.equal(layout.occupiedCount, 3);
  assert.equal(layout.rows[0][0].booking.nome, 'Ana');
  assert.equal(layout.rows[1][0].booking.nome, 'Ana');
  assert.equal(layout.rows[1][1].booking.paymentStatus, 'pending');
  assert.equal(layout.rows[2][0].booking, null);
});

test('unknown capacity shows only occupied seats and over-capacity assignments are surfaced', () => {
  const unknownLayout = getSeatLayout({
    capacity: null,
    bookings: [{
      paymentStatus: 'paid',
      capacitySnapshot: null,
      seats: [{ seatNumber: 3, releasedAt: null }],
    }],
  });
  assert.equal(unknownLayout.hasUnknownCapacity, true);
  assert.equal(unknownLayout.capacity, null);
  assert.deepEqual(unknownLayout.rows.flat().map((seat) => seat.number), [3]);
  assert.equal(unknownLayout.rows.flat().filter((seat) => !seat.booking).length, 0);

  const overflowLayout = getSeatLayout({
    capacity: 2,
    bookings: [{
      paymentStatus: 'paid',
      seats: [{ seatNumber: 3, releasedAt: null }],
    }],
  });
  assert.equal(overflowLayout.exceedsCapacity, true);
  assert.equal(overflowLayout.capacity, 3);
});
