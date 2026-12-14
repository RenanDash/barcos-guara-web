import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CLIENT_BOOKING_HISTORY_STATE_KEY,
  createClientBookingHistoryState,
  readClientBookingHistoryState,
} from './bookingDialogHistory.js';

test('booking dialog history tracks flow stages and reads Router state', () => {
  const dateStage = createClientBookingHistoryState(null, 'flow-1', 'date');
  const tripsStage = createClientBookingHistoryState(dateStage, 'ignored', 'trips');
  const reviewStage = createClientBookingHistoryState(
    { ...tripsStage, depth: 2 },
    'ignored',
    'booking',
    'review',
  );

  assert.deepEqual(dateStage, {
    id: 'flow-1',
    depth: 0,
    dialogStep: 'date',
    bookingFormStep: null,
  });
  assert.equal(tripsStage.id, dateStage.id);
  assert.equal(tripsStage.depth, 1);
  assert.equal(reviewStage.depth, 3);
  assert.deepEqual(
    readClientBookingHistoryState({
      usr: { [CLIENT_BOOKING_HISTORY_STATE_KEY]: reviewStage },
    }),
    reviewStage,
  );
});

test('booking dialog history ignores unrelated or malformed browser state', () => {
  assert.equal(readClientBookingHistoryState(null), null);
  assert.equal(readClientBookingHistoryState({ usr: { unrelated: true } }), null);
  assert.equal(
    readClientBookingHistoryState({
      usr: {
        [CLIENT_BOOKING_HISTORY_STATE_KEY]: {
          id: 'flow-1',
          depth: 0,
          dialogStep: 'unknown',
          bookingFormStep: null,
        },
      },
    }),
    null,
  );
});
