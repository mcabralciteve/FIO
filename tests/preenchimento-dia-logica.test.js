const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/preenchimento-dia-logica.js');
const P = (nome, horas, ausencia) => ({ id: nome, nome, ausencia: ausencia || '', registos: horas ? [{ horas }] : [] });
const dia = (pessoas, o) => L.dia(Object.assign({ iso: '2026-12-16', hojeISO: '2026-12-29', motivoDia: '', pessoas }, o));

test('cores: verde só com todos completos, amarelo a partir de 80%, vermelho abaixo, cinza sem registos', () => {
  assert.equal(dia([P('A', 8), P('B', 8)]).estado, 'verde');
  assert.equal(dia([P('A', 8), P('B', 7.5)]).estado, 'amarelo');
  assert.equal(dia([P('A', 8), P('B', 4.8)]).estado, 'amarelo');   // 12,8 de 16 = 80% certos
  assert.equal(dia([P('A', 8), P('B', 4.7)]).estado, 'vermelho');
  assert.equal(dia([P('A', 0), P('B', 0)]).estado, 'cinza');
});
test('as horas a mais de uma pessoa não tapam as que faltam a outra', () => {
  const d = dia([P('A', 16), P('B', 0)]);
  assert.deepEqual([d.estado, d.registado, d.contado, d.falta], ['vermelho', 16, 8, 8]);
});
test('ausentes não têm horas esperadas; fim de semana e feriado são dias livres', () => {
  const d = dia([P('A', 8), P('B', 0, 'Férias')]);
  assert.deepEqual([d.estado, d.esperado, d.previstas, d.completas, d.ausentes], ['verde', 8, 1, 1, 1]);
  assert.equal(dia([P('A', 0, 'Férias')]).estado, 'livre');
  const f = dia([P('A', 3)], { motivoDia: 'Feriado' });
  assert.deepEqual([f.estado, f.registado, f.ausentes], ['livre', 3, 0]);
});
test('hoje e o futuro ficam em aberto, a não ser que já estejam completos', () => {
  assert.equal(dia([P('A', 4)], { iso: '2026-12-29' }).estado, 'aberto');
  assert.equal(dia([P('A', 0)], { iso: '2026-12-30' }).estado, 'aberto');
  assert.equal(dia([P('A', 8)], { iso: '2026-12-29' }).estado, 'verde');
});
test('ordem: mais horas em falta primeiro, ausentes no fim', () => {
  assert.deepEqual(dia([P('Ausente', 0, 'Baixa'), P('Completa', 8), P('Meia', 4), P('Nada', 0)]).pessoas.map(p => p.nome), ['Nada', 'Meia', 'Completa', 'Ausente']);
});
test('quem saiu conta até à data de saída', () => {
  assert.equal(L.contaNoDia({ ativo: false, dataSaida: '2026-12-10' }, '2026-12-10'), true);
  assert.equal(L.contaNoDia({ ativo: false, dataSaida: '2026-12-10' }, '2026-12-11'), false);
  assert.equal(L.contaNoDia({ ativo: false }, '2026-12-01'), false);
  assert.equal(L.contaNoDia({}, '2026-12-01'), true);
});
test('sem erros de arredondamento em frações de hora', () => {
  const d = L.dia({ iso: '2026-12-16', hojeISO: '2026-12-29', pessoas: [{ id: 'a', nome: 'A', registos: [{ horas: 0.1 }, { horas: 0.2 }, { horas: 7.7 }] }] });
  assert.equal(d.estado, 'verde');
});
