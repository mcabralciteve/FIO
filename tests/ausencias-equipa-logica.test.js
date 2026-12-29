const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/ausencias-equipa-logica.js');
const bloqueado = iso => ['2026-12-01', '2026-12-08', '2026-12-25'].includes(iso) || [0, 6].includes(new Date(iso + 'T00:00:00Z').getUTCDay());
const P = (id, o) => Object.assign({ id, nome: id, grupo: 'A' }, o);
let n = 0;
const A = (recursoId, dataInicio, dataFim, o) => Object.assign({ id: 'a' + (++n), recursoId, dataInicio, dataFim, tipo: 'Férias', estado: 'aprovada' }, o);
const mapa = (pessoas, ausencias, o) => L.mapa(Object.assign({ de: '2026-12-01', ate: '2026-12-31', pessoas, ausencias, bloqueado }, o));

test('período: um mês ou três, também a mudar de ano', () => {
  assert.deepEqual(L.periodo(2026, 11, 1), { de: '2026-12-01', ate: '2026-12-31' });
  assert.deepEqual(L.periodo(2026, 11, 3), { de: '2026-12-01', ate: '2027-02-28' });
});

test('uma ausência é uma só barra, cortada pelo período, e conta só dias úteis', () => {
  const [b] = mapa([P('x')], [A('x', '2026-12-21', '2027-01-04')]).linhas[0].barras;
  assert.deepEqual([b.col, b.tam, b.vemDeAntes, b.continua], [20, 11, false, true]);
  assert.equal(b.dias, 10);      // 21-24, 28-31 e, já em janeiro, 1 e 4 (neste teste o dia 1 não está bloqueado)
  const [c] = mapa([P('x')], [A('x', '2026-11-27', '2026-12-02')]).linhas[0].barras;
  assert.deepEqual([c.col, c.tam, c.vemDeAntes], [0, 2, true]);
});

test('toda a gente aparece, por equipa (sem equipa no fim); as recusadas não', () => {
  const m = mapa([P('z', { grupo: '' }), P('b', { grupo: 'B' }), P('c'), P('a')], [A('a', '2026-12-02', '2026-12-02', { estado: 'rejeitada' })]);
  assert.deepEqual(m.linhas.map(l => l.pessoa.id), ['a', 'c', 'b', 'z']);
  assert.equal(m.linhas[0].barras.length, 0);
});

test('disponíveis: dias úteis, com os pedidos por aprovar a contar como ausência', () => {
  const m = mapa([P('a'), P('b'), P('c')], [A('a', '2026-12-28', '2026-12-31'), A('b', '2026-12-30', '2026-12-30', { estado: 'pendente' })]);
  assert.equal(m.totais['2026-12-25'], undefined);
  assert.equal(m.totais['2026-12-26'], undefined);
  assert.deepEqual([m.totais['2026-12-29'].disponiveis, m.totais['2026-12-29'].pouco], [2, false]);
  assert.deepEqual([m.totais['2026-12-30'].disponiveis, m.totais['2026-12-30'].total, m.totais['2026-12-30'].pouco], [1, 3, true]);
  assert.equal(mapa([P('a'), P('b')], [A('a', '2026-12-30', '2026-12-30')]).totais['2026-12-30'].pouco, false);      // metade certa não é "menos de metade"
});

test('quem saiu conta só até à data de saída; inativo sem data não aparece', () => {
  const m = mapa([P('a'), P('s', { ativo: false, dataSaida: '2026-12-10' }), P('i', { ativo: false }), P('v', { ativo: false, dataSaida: '2026-11-30' })],
    [A('s', '2026-12-09', '2026-12-31'), A('s', '2026-12-28', '2026-12-29')]);
  assert.deepEqual(m.linhas.map(l => l.pessoa.id), ['a', 's']);
  assert.deepEqual(m.linhas[1].barras.map(b => [b.dataFim, b.dias]), [['2026-12-10', 2]]);
  assert.deepEqual([m.totais['2026-12-10'].total, m.totais['2026-12-10'].disponiveis, m.totais['2026-12-11'].total], [2, 1, 1]);
});

test('ausências sobrepostas da mesma pessoa: faixas diferentes e uma só pessoa ausente', () => {
  const m = mapa([P('a'), P('b')], [A('a', '2026-12-14', '2026-12-18'), A('a', '2026-12-16', '2026-12-21', { estado: 'pendente' }), A('a', '2026-12-22', '2026-12-22')]);
  assert.equal(m.linhas[0].faixas, 2);
  assert.deepEqual(m.linhas[0].barras.map(b => b.faixa), [0, 1, 0]);
  assert.deepEqual([m.totais['2026-12-16'].disponiveis, m.totais['2026-12-16'].ausentes.length, m.totais['2026-12-16'].ausentes[0].pendente], [1, 1, false]);
});

test('nos mesmos dias: só a mesma equipa e só dias úteis em comum', () => {
  const m = mapa([P('a'), P('b'), P('c'), P('d', { grupo: 'B' })], [A('a', '2026-12-17', '2026-12-20'), A('b', '2026-12-18', '2026-12-18'), A('c', '2026-12-19', '2026-12-22'), A('d', '2026-12-17', '2026-12-17')]);
  assert.deepEqual(L.nosMesmosDias(m.linhas[0].barras[0], m.linhas, bloqueado).map(b => b.pessoa.id), ['b']);
});
