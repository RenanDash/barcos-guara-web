import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatBrazilianPhone,
  formatCurrencyInput,
  formatCurrencyValue,
  isValidEmail,
  normalizeEmail,
  parseCurrencyValue,
} from './inputMasks.js';

test('formats Brazilian phone numbers without losing the country code', () => {
  assert.equal(formatBrazilianPhone('11987654321'), '(11) 98765-4321');
  assert.equal(formatBrazilianPhone('(55) 3333-4444'), '(55) 3333-4444');
  assert.equal(formatBrazilianPhone('+55 (11) 98765-4321'), '(11) 98765-4321');
});

test('normalizes email casing and whitespace', () => {
  assert.equal(normalizeEmail('  Pessoa @EXEMPLO.com '), 'pessoa@exemplo.com');
});

test('validates booking email presence, format, and maximum length', () => {
  assert.equal(isValidEmail('Pessoa@exemplo.com'), true);
  assert.equal(isValidEmail(''), false);
  assert.equal(isValidEmail('nao-e-email'), false);
  assert.equal(isValidEmail(`${'a'.repeat(246)}@exemplo.com`), false);
});

test('formats and parses currency values in Brazilian reais', () => {
  const formatted = formatCurrencyInput('123456');
  assert.equal(formatted, formatCurrencyValue(1234.56));
  assert.equal(parseCurrencyValue(formatted), 1234.56);
  assert.equal(parseCurrencyValue('texto'), null);
});
