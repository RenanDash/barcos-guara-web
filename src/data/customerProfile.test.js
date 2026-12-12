import assert from 'node:assert/strict';
import test from 'node:test';
import { readCustomerProfile, saveCustomerProfile } from './customerProfile.js';

function createMemoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

test('stores only normalized customer contact details for reuse', () => {
  const storage = createMemoryStorage();
  const error = saveCustomerProfile({
    nome: '  Ana Silva  ',
    telefone: '11987654321',
    email: ' ANA@EXEMPLO.COM ',
    observacao: 'Não deve ser salva',
    passageiros: '4',
  }, storage);

  assert.equal(error, '');
  assert.deepEqual(readCustomerProfile(storage), {
    profile: {
      nome: 'Ana Silva',
      telefone: '(11) 98765-4321',
      email: 'ana@exemplo.com',
    },
    error: '',
  });
});

test('reports browser storage failures without throwing', () => {
  const error = saveCustomerProfile(
    { nome: 'Ana', telefone: '', email: '' },
    { setItem: () => { throw new Error('Storage unavailable'); } },
  );

  assert.match(error, /Não foi possível salvar/);
});
