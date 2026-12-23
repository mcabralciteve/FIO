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

test('resto: o que está no total e em nenhum departamento', () => {
  const t = (pessoas, rec, custo) => ({ pessoas, rec, fat: 0, backlog: 0, pipeline: 0, custo, custoHoras: 0 });
  const r = L.resto(t(30, 1000, 900000), [t(2, 400, 100000), t(22, 600, 500000)]);
  assert.equal(r.pessoas, 6);
  assert.equal(r.custo, 300000);
  assert.equal(r.rec, 0);
  assert.equal(L.resto(t(2, 400, 100000), [t(2, 400, 100000)]), null);
  assert.equal(L.resto(t(3, 0, null), [t(2, 0, null)]).custo, null);
});

const area = (nome, extra) => ({ nome, i: Object.assign({ pessoas: 2, rec: 100000, margemPct: 20, horasPct: 80, backlog: 0 }, extra) });

test('ranking: ordena, deixa de fora sem valor e limita a margem muito negativa', () => {
  const r = L.ranking([area('A', { margemPct: -2000 }), area('B', { margemPct: 50 }), area('C', { margemPct: null })], 'margemPct');
  assert.deepEqual(r.map(l => l.nome), ['B', 'A']);
  assert.equal(r[0].peso, 0.5);
  assert.equal(r[1].peso, 1);
  assert.equal(r[1].v, -2000);
  assert.equal(L.ranking([area('A')], 'porPessoa')[0].v, 50000);
});

test('dispersão: limites dos eixos e áreas sem margem', () => {
  const d = L.dispersao([area('A', { horasPct: 128, margemPct: -2000 }), area('B'), area('C', { margemPct: null })]);
  assert.deepEqual(d.fora, ['C']);
  assert.equal(d.xMax, 140);
  assert.equal(d.yMin, -100);
  assert.equal(d.yMax, 20);
  assert.equal(d.pontos[0].y, -100);
});

test('seleção: junta um grupo incompleto e tira um grupo já todo escolhido', () => {
  assert.deepEqual([...L.alternar(new Set(['a']), ['a', 'b'])], ['a', 'b']);
  assert.deepEqual([...L.alternar(new Set(['a', 'b', 'c']), ['a', 'b'])], ['c']);
  assert.deepEqual([...L.alternar([], ['a'])], ['a']);
});
