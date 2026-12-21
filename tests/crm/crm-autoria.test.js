// Testes da autoria das oportunidades (quando e por quem) — correr com: node --test tests/crm/crm-autoria.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../../js/crm/crm-logica.js');

test('mostra a data e hora locais e quem criou', () => {
  const d = new Date(2026, 9, 7, 11, 34);
  assert.deepEqual(C.autoriaOp({ criado_em: d.toISOString(), criado_por_nome: 'Milton Cabral' }), { quando: '07/10/2026 11:34', quem: 'Milton Cabral' });
});

test('oportunidades antigas sem autor (ou sem data) dizem "Não registado"', () => {
  assert.equal(C.autoriaOp({ criado_em: '2026-10-07T11:34:00Z', criado_por_nome: '' }).quem, 'Não registado');
  assert.deepEqual(C.autoriaOp({}), { quando: 'Não registado', quem: 'Não registado' });
});
