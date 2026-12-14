export const CLIENT_BOOKING_HISTORY_STATE_KEY = '__clientBookingDialogFlow';

const dialogSteps = new Set(['date', 'trips', 'booking']);
const bookingFormSteps = new Set(['details', 'review', 'payment']);

export function createClientBookingHistoryState(
  currentFlow,
  newId,
  dialogStep,
  bookingFormStep = null,
) {
  const isContinuingFlow = typeof currentFlow?.id === 'string'
    && currentFlow.id.length > 0
    && Number.isInteger(currentFlow.depth)
    && currentFlow.depth >= 0;

  return {
    id: isContinuingFlow ? currentFlow.id : newId,
    depth: isContinuingFlow ? currentFlow.depth + 1 : 0,
    dialogStep,
    bookingFormStep,
  };
}

export function readClientBookingHistoryState(historyState) {
  const state = historyState?.usr?.[CLIENT_BOOKING_HISTORY_STATE_KEY];
  if (
    !state
    || typeof state.id !== 'string'
    || !state.id
    || !Number.isInteger(state.depth)
    || state.depth < 0
    || !dialogSteps.has(state.dialogStep)
    || (
      state.bookingFormStep !== null
      && !bookingFormSteps.has(state.bookingFormStep)
    )
  ) {
    return null;
  }

  return {
    id: state.id,
    depth: state.depth,
    dialogStep: state.dialogStep,
    bookingFormStep: state.bookingFormStep,
  };
}
