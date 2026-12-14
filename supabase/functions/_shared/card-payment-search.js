/**
 * @typedef {object} CardPaymentCandidate
 * @property {number|string} id
 * @property {string} status
 * @property {number|string} collector_id
 * @property {string} external_reference
 * @property {number|string} transaction_amount
 * @property {string} currency_id
 * @property {string|null|undefined} payment_type_id
 * @property {string|null|undefined} preference_id
 */

/**
 * @param {CardPaymentCandidate[]} payments
 * @param {{
 *   bookingId: string,
 *   collectorId: string,
 *   preferenceId: string,
 *   amount: number
 * }} expected
 * @returns {CardPaymentCandidate|null}
 */
export function findMatchingCardPayment(payments, expected) {
  const matches = payments.filter((payment) => (
    ['pending', 'in_process', 'approved'].includes(payment.status)
    && String(payment.collector_id) === expected.collectorId
    && payment.external_reference === expected.bookingId
    && Number(payment.transaction_amount) === expected.amount
    && payment.currency_id === 'BRL'
    && ['credit_card', 'debit_card'].includes(payment.payment_type_id ?? '')
    && (
      !payment.preference_id
      || String(payment.preference_id) === expected.preferenceId
    )
  ));

  return matches.find((payment) => payment.status === 'approved')
    ?? matches.find((payment) => payment.status === 'in_process')
    ?? matches.find((payment) => payment.status === 'pending')
    ?? null;
}
