const { test } = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/selecao-pessoas-logica.js');
const P = require('../js/pessoas-logica.js');

// 60 pessoas inventadas: 2 departamentos com 2 áreas cada, mais casos especiais.
const estado = {
  departamentos: [{ id: 'dB', nome: 'Beta', diretorId: 'dir' }, { id: 'dA', nome: 'Alfa' }, { id: 'dV', nome: 'Vazio' }],
  equipas: [{ id: 'a1', nome: 'Área 1', departamentoId: 'dA' }, { id: 'a2', nome: 'Área 2', departamentoId: 'dA' },
    { id: 'b1', nome: 'Malhas', departamentoId: 'dB' }, { id: 'b2', nome: 'Área 4', departamentoId: 'dB' }],
  recursos: Array.from({ length: 56 }, (_, i) => ({ id: 'p' + i, nome: `Pessoa ${String(i).padStart(2, '0')}`, equipaId: i < 25 ? 'a1' : i < 30 ? 'a2' : i < 50 ? 'b1' : 'b2' }))
    .concat([{ id: 'dir', nome: 'Inês Diretora', equipaId: 'a1' }, { id: 'sa', nome: 'Rui Sem Área', departamentoId: 'dB' }, { id: 'nada', nome: 'Zé Solto' }, { id: 'mm', nome: 'Malhas da Silva', equipaId: 'a2' }])
};
const preparar = lista => L.preparar(lista || estado.recursos, estado, r => P.departamentosDaPessoa(r, estado));
const todas = preparar();
const ids = r => r.itens.map(x => x.id);

test('sem filtro mostra os departamentos com gente, por nome, e nunca as pessoas', () => {
  const r = L.mostrar(todas, estado, {});
  assert.equal(r.tipo, 'departamentos');
  assert.deepEqual(r.itens, [{ id: 'dA', nome: 'Alfa', n: 32 }, { id: 'dB', nome: 'Beta', n: 28 }, { id: L.SEM, nome: 'Sem departamento', n: 1 }]);
});
test('com departamento mostra as áreas dele; diretor de outra área e quem não tem área ficam em "Sem área"', () => {
  const r = L.mostrar(todas, estado, { departamentoId: 'dB' });
  assert.equal(r.tipo, 'areas');
  assert.deepEqual(r.itens.map(x => [x.nome, x.n]), [['Área 4', 6], ['Malhas', 20], ['Sem área', 2]]);
  assert.deepEqual(ids(L.mostrar(todas, estado, { departamentoId: 'dB', areaId: L.SEM })), ['dir', 'sa']);
});
test('com área mostra as pessoas, no máximo 20, e diz quantas faltam', () => {
  const r = L.mostrar(todas, estado, { departamentoId: 'dA', areaId: 'a1' });
  assert.deepEqual([r.tipo, r.itens.length, r.mais], ['pessoas', 20, 6]);
});
test('sem departamento: escolher esse nível chega às pessoas', () => {
  assert.deepEqual(L.areas(todas, estado, L.SEM).map(a => a.id), [L.SEM]);
  assert.deepEqual(ids(L.mostrar(todas, estado, { departamentoId: L.SEM, areaId: L.SEM })), ['nada']);
});
test('procurar: a partir de 2 letras, sem acentos, no nome, na área e no departamento, com o nome primeiro', () => {
  assert.equal(L.mostrar(todas, estado, { texto: 'i' }).tipo, 'departamentos');
  assert.deepEqual(ids(L.mostrar(todas, estado, { texto: ' INES dir' })), ['dir']);
  const r = L.mostrar(todas, estado, { texto: 'malhas' });
  assert.equal(r.itens[0].id, 'mm');
  assert.deepEqual([r.itens.length, r.mais], [20, 1]);
  assert.deepEqual(ids(L.mostrar(todas, estado, { texto: 'pessoa 55', departamentoId: 'dA' })), []);
});
test('quando há poucas pessoas ao todo mostram-se logo', () => {
  const poucas = preparar(estado.recursos.slice(0, 20));
  assert.deepEqual([L.mostrar(poucas, estado, {}).tipo, L.mostrar(poucas, estado, {}).itens.length], ['pessoas', 20]);
  assert.equal(L.mostrar(preparar(estado.recursos.slice(0, 21)), estado, {}).tipo, 'departamentos');
});
test('preparar: não repete pessoas, guarda os campos extra e aceita quem já não existe', () => {
  const l = preparar([{ id: 'p1', nome: 'Um', valor: 'p:p1' }, { id: 'p1', nome: 'Um' }, { id: 'foi', nome: 'Antiga' }, { id: '' }]);
  assert.deepEqual(l.map(p => [p.nome, p.valor, p.onde]), [['Antiga', undefined, ''], ['Um', 'p:p1', 'Área 1 · Alfa']]);
});
test('alternar junta e retira sem mexer na lista original', () => {
  const a = ['x'];
  assert.deepEqual(L.alternar(a, 'y'), ['x', 'y']);
  assert.deepEqual(L.alternar(a, 'x'), []);
  assert.deepEqual(a, ['x']);
});

test('começa já no departamento e na área quando toda a gente é de lá (o ecrã já filtrou), mas só se forem muitas', () => {
  const E = { recursos: [], equipas: [{ id: 'a1', nome: 'A1', departamentoId: 'd1' }, { id: 'a2', nome: 'A2', departamentoId: 'd1' }], departamentos: [{ id: 'd1', nome: 'D1' }, { id: 'd2', nome: 'D2' }] };
  const gente = (n, areaId, deps) => Array.from({ length: n }, (_, i) => ({ id: areaId + i, nome: 'Pessoa ' + i, areaId, areaDep: 'd1', deps }));
  const inicio = l => { const r = L.inicio(l, E); return [r.departamentoId, r.areaId]; };
  assert.deepEqual(inicio(gente(30, 'a1', ['d1'])), ['d1', 'a1']);
  assert.deepEqual(inicio([...gente(20, 'a1', ['d1']), ...gente(10, 'a2', ['d1', 'd2'])]), ['d1', '']);
  assert.deepEqual(inicio([...gente(20, 'a1', ['d1']), ...gente(10, 'a2', ['d2'])]), ['', '']);
  assert.deepEqual(inicio(gente(5, 'a1', ['d1'])), ['', '']);
});
