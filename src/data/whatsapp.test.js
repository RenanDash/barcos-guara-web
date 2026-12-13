import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatWhatsAppNumberForInput,
  getWhatsAppContactUrl,
  normalizeWhatsAppNumber,
} from './whatsapp.js';

test('normalizes Brazilian numbers and preserves explicit international numbers', () => {
  assert.equal(normalizeWhatsAppNumber('(11) 99999-1234'), '5511999991234');
  assert.equal(normalizeWhatsAppNumber('+55 (21) 3333-1234'), '552133331234');
  assert.equal(normalizeWhatsAppNumber('+1 415 555 0134'), '14155550134');
  assert.equal(formatWhatsAppNumberForInput('5511999991234'), '(11) 99999-1234');
  assert.equal(formatWhatsAppNumberForInput('552133331234'), '(21) 3333-1234');
});

test('rejects invalid numbers and builds a WhatsApp contact link', () => {
  assert.equal(normalizeWhatsAppNumber('12345'), null);
  assert.equal(normalizeWhatsAppNumber(''), '');
  const url = new URL(getWhatsAppContactUrl('11999991234'));
  assert.equal(url.hostname, 'wa.me');
  assert.equal(url.pathname, '/5511999991234');
  assert.match(url.searchParams.get('text'), /dúvida/);
});

test('builds a WhatsApp contact link with a custom message', () => {
  const url = new URL(getWhatsAppContactUrl(
    '(11) 99999-1234',
    'Olá, Ana! Estou entrando em contato sobre sua passagem.',
  ));

  assert.equal(url.pathname, '/5511999991234');
  assert.equal(url.searchParams.get('text'), 'Olá, Ana! Estou entrando em contato sobre sua passagem.');
});
