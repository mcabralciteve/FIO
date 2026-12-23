const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/comparar-logica.js');

const base = { pessoas: 4, rec: 120000, fat: 50000, backlog: 200000, pipeline: 0, custo: 100000, custoHoras: 80000, recProjetos: [60000, 30000, 20000, 10000] };

test('margem, meses cobertos e peso dos 3 maiores', () => {
  const i = L.indicadores(base);
  assert.equal(i.margem, 20000);
  assert.ok(Math.abs(i.margemPct - 100 / 6) < 1e-9);
  assert.equal(i.horasPct, 80);
  assert.equal(i.mesesCobertos, 24);
  assert.ok(Math.abs(i.top3Pct - 110 / 1.2) < 1e-9);
  assert.equal(i.alerta, '');
});

test('alertas de sobrecarga e de folga', () => {
  assert.equal(L.indicadores({ ...base, custoHoras: 120000 }).alerta, 'sobrecarga');
  assert.equal(L.indicadores({ ...base, custoHoras: 30000 }).alerta, 'folga');
});

test('sem custo (filtro Tipo) não há margem, horas nem meses', () => {
  const i = L.indicadores({ ...base, custo: null });
  assert.deepEqual([i.custo, i.margem, i.margemPct, i.horasPct, i.mesesCobertos, i.alerta], [null, null, null, null, null, '']);
});

test('sem receita não há margem % nem concentração', () => {
  const i = L.indicadores({ ...base, rec: 0, recProjetos: [] });
  assert.equal(i.margem, -100000);
  assert.equal(i.margemPct, null);
  assert.equal(i.top3Pct, null);
});

test('linha sem valores conta como sem dados, mesmo com custo de pessoas', () => {
  assert.equal(L.semDados({ rec: 0, fat: 0, backlog: 0, pipeline: 0, custo: 30000, custoHoras: 0 }), true);
  assert.equal(L.semDados(base), false);
});
