import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCancellationPolicy,
  getCancellationStatusLabel,
} from './cancellationRules.js';

test('describes the default zero-refund policy without disabling cancellation', () => {
  assert.equal(
    formatCancellationPolicy({
      refundPercentage: 0,
      minimumDays: 0,
      minimumHours: 0,
    }),
    'Você pode cancelar até o horário do embarque. O reembolso padrão é R$ 0,00.',
  );
});

test('formats a partial-refund deadline in days and hours', () => {
  assert.equal(
    formatCancellationPolicy({
      refundPercentage: 50,
      minimumDays: 1,
      minimumHours: 6,
    }),
    'Você pode cancelar até o horário do embarque. Reembolso de 50% para cancelamentos feitos com pelo menos 1 dia e 6 horas de antecedência; depois desse prazo, sem reembolso.',
  );
});

test('does not present a partial cancellation refund as a full refund', () => {
  assert.equal(
    getCancellationStatusLabel('refunded_partial'),
    'Cancelamento confirmado · reembolso parcial',
  );
});

test('rejects invalid cancellation-policy values', () => {
  assert.throws(
    () => formatCancellationPolicy({ refundPercentage: 101, minimumDays: 0, minimumHours: 0 }),
    /política de cancelamento retornada é inválida/i,
  );
  assert.throws(
    () => formatCancellationPolicy({ refundPercentage: 50, minimumDays: 3651, minimumHours: 0 }),
    /política de cancelamento retornada é inválida/i,
  );
});
