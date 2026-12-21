// Abandonadas contam à parte das perdidas, mas entram na conversão (CRM) — correr com: node --test tests/crm/crm-abandonadas.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../../js/crm/crm-logica.js');

const etapaPorId = new Map([
  ['a', { id: 'a', nome: 'Lead', categoria: 'aberta', probabilidade: 10 }],
  ['g', { id: 'g', nome: 'Ganha', categoria: 'ganha' }],
  ['p', { id: 'p', nome: 'Perdida', categoria: 'perdida' }],
  ['x', { id: 'x', nome: 'Abandonada', categoria: 'perdida' }]
]);
const op = etapa => ({ etapa_id: etapa, valor_estimado: 100, data_fecho: '2026-12-01', motivo_perda_id: 'm' });
const ops = [op('g'), op('g'), op('p'), op('x'), op('x'), op('a')];

test('o funil conta as abandonadas à parte das perdidas', () => {
  const r = C.resumoFunil(ops, etapaPorId);
  assert.deepEqual(r.perdidas, { n: 1, valor: 100 });
  assert.deepEqual(r.abandonadas, { n: 2, valor: 200 });
  assert.equal(r.abertas.n, 1);
});

test('a conversão é ganhas sobre todas as fechadas, abandonadas incluídas', () => {
  assert.equal(C.taxaConversao(ops, etapaPorId), 2 / 5);
  assert.equal(C.resumoFechadas(ops, etapaPorId, '2026-01-01', '2026-12-31').conversao, 2 / 5);
  assert.equal(C.taxaConversao([op('x')], etapaPorId), 0);
});

test('os gráficos de perdas não incluem abandonadas', () => {
  assert.equal(C.fechadasPorMes(ops, etapaPorId)[0].perdidas.n, 1);
  assert.equal(C.motivosDePerda(ops, new Map([['m', { nome: 'Outro' }]]), etapaPorId)[0].n, 1);
});

test('continua a ser uma etapa fechada, sem probabilidade', () => {
  assert.equal(C.categoriaDe(op('x'), etapaPorId), 'perdida');
  assert.equal(C.probabilidadeDe(op('x'), etapaPorId), 0);
});
