import assert from 'node:assert/strict';
import test from 'node:test';
import { getReopenedTripDeparture } from './tripReopening.js';

test('adds the selected delay to a departure on the same day', () => {
  assert.deepEqual(
    getReopenedTripDeparture('2026-12-13', '10:30', 1),
    { date: '2026-12-13', departure: '11:30' },
  );
  assert.deepEqual(
    getReopenedTripDeparture('2026-12-13', '10:30', 3),
    { date: '2026-12-13', departure: '13:30' },
  );
  assert.deepEqual(
    getReopenedTripDeparture('2026-12-13', '10:30', 2),
    { date: '2026-12-13', departure: '12:30' },
  );
  assert.deepEqual(
    getReopenedTripDeparture('2026-12-13', '10:30', 4),
    { date: '2026-12-13', departure: '14:30' },
  );
  assert.deepEqual(
    getReopenedTripDeparture('2026-12-13', '10:30', 5),
    { date: '2026-12-13', departure: '15:30' },
  );
  assert.deepEqual(
    getReopenedTripDeparture('2026-12-13', '10:30', 6),
    { date: '2026-12-13', departure: '16:30' },
  );
});

test('moves the reopened trip to the next date when the delay passes midnight', () => {
  assert.deepEqual(
    getReopenedTripDeparture('2026-12-13', '23:30', 1),
    { date: '2026-12-14', departure: '00:30' },
  );
  assert.deepEqual(
    getReopenedTripDeparture('2026-12-13', '23:30', 6),
    { date: '2026-12-14', departure: '05:30' },
  );
});

test('rejects invalid dates, departure times, and delay values', () => {
  assert.throws(() => getReopenedTripDeparture('2026-02-30', '10:00', 1));
  assert.throws(() => getReopenedTripDeparture('2026-12-13', '24:00', 1));
  assert.throws(() => getReopenedTripDeparture('2026-12-13', '10:00', 0));
  assert.throws(() => getReopenedTripDeparture('2026-12-13', '10:00', 7));
  assert.throws(() => getReopenedTripDeparture('2026-12-13', '10:00', 2.5));
});
