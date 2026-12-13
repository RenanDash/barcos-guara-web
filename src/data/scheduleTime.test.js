import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatSaoPauloTime,
  formatTripTime,
  isTripDeparturePassed,
  sortTripsByDeparture,
} from './scheduleTime.js';

test('keeps a departure available before its time in Sao Paulo', () => {
  assert.equal(
    isTripDeparturePassed('2026-12-12', '10:00', new Date('2026-12-12T12:59:59Z')),
    false,
  );
});

test('marks a departure unavailable at and after its scheduled time', () => {
  assert.equal(
    isTripDeparturePassed('2026-12-12', '10:00', new Date('2026-12-12T13:00:00Z')),
    true,
  );
  assert.equal(
    isTripDeparturePassed('2026-12-12', '10:00', new Date('2026-12-12T13:01:00Z')),
    true,
  );
});

test('handles database times that include seconds', () => {
  assert.equal(
    isTripDeparturePassed('2026-12-12', '10:00:00', new Date('2026-12-12T12:59:59Z')),
    false,
  );
  assert.equal(
    isTripDeparturePassed('2026-12-12', '10:00:00', new Date('2026-12-12T13:00:00Z')),
    true,
  );
});

test('marks earlier travel dates unavailable', () => {
  assert.equal(
    isTripDeparturePassed('2026-12-11', '10:00', new Date('2026-12-12T12:00:00Z')),
    true,
  );
});

test('formats departure times with 24-hour Portuguese notation', () => {
  assert.equal(formatTripTime('07:00'), '7h');
  assert.equal(formatTripTime('19:30'), '19h30');
  assert.equal(formatTripTime('19:30:00'), '19h30');
});

test('formats timestamps in Sao Paulo time with the same notation', () => {
  assert.equal(formatSaoPauloTime(new Date('2026-12-12T22:30:00Z')), '19h30');
});

test('sorts trips from the earliest to the latest departure without mutating input', () => {
  const trips = [
    { id: 'late', departure: '19:00' },
    { id: 'early', departure: '07:00' },
    { id: 'middle', departure: '12:30' },
  ];

  assert.deepEqual(
    sortTripsByDeparture(trips).map((trip) => trip.id),
    ['early', 'middle', 'late'],
  );
  assert.equal(trips[0].id, 'late');
});
