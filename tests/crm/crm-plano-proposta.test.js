const test = require('node:test');
const assert = require('node:assert');
const C = require('../../js/crm/crm-logica.js');

const linhas = [
  { id: 'a', oportunidade_id: 'o1', proposta_id: null },   // plano de antes, guardado na oportunidade
  { id: 'b', oportunidade_id: 'o1', proposta_id: 'p2' },
  { id: 'c', oportunidade_id: 'o2', proposta_id: null }
];
const ids = l => l.map(x => x.id);

test('vale o plano da proposta vigente; sem plano próprio, o da oportunidade', () => {
  assert.deepStrictEqual(ids(C.planoDaOportunidade(linhas, 'o1', 'p2')), ['b']);
  assert.deepStrictEqual(ids(C.planoDaOportunidade(linhas, 'o1', 'p1')), ['a']);
  assert.deepStrictEqual(ids(C.planoDaOportunidade(linhas, 'o1', null)), ['a']);
});

test('uma proposta que não é a vigente só mostra o seu', () => {
  assert.deepStrictEqual(ids(C.planoDaProposta(linhas, 'o1', 'p1', false)), []);
  assert.deepStrictEqual(ids(C.planoDaProposta(linhas, 'o1', 'p1', true)), ['a']);
  assert.deepStrictEqual(ids(C.planoDaProposta(linhas, 'o1', 'p2', false)), ['b']);
});
