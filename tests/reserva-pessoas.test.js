const test = require('node:test');
const assert = require('node:assert');
const P = require('../js/reserva-pessoas.js');

test('o número acompanha a lista e conta o requisitante', () => {
  assert.strictEqual(P.numero(0, 0), 1);
  assert.strictEqual(P.numero(2, 0), 3);
});

test('quem escreve outro número mantém a diferença ao juntar ou tirar colegas', () => {
  const extras = P.extrasDe(3, 0); // duas pessoas de fora
  assert.strictEqual(P.numero(1, extras), 4);
  assert.strictEqual(P.numero(0, extras), 3);
});

test('o número nunca desce abaixo de 1', () => {
  assert.strictEqual(P.numero(0, P.extrasDe(1, 2)), 1);
});

test('a nota explica a conta', () => {
  assert.strictEqual(P.nota(0, 1, 'tu'), '(só tu)');
  assert.strictEqual(P.nota(1, 2, 'tu'), '(tu + 1 colega)');
  assert.strictEqual(P.nota(2, 5, 'tu'), '(tu + 2 colegas + 2 fora da lista)');
  assert.strictEqual(P.nota(2, 2, 'tu'), '(menos do que as 3 pessoas indicadas — confirma)');
  assert.strictEqual(P.nota(0, 1, 'Ana Sá'), '(só Ana Sá)');
  assert.strictEqual(P.nota(1, NaN, 'tu'), '');
});

test('não propõe o requisitante, os já escolhidos nem quem está inativo', () => {
  const recursos = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd', saiu: true }];
  assert.deepStrictEqual(P.candidatas(recursos, 'a', [{ id: 'b' }], r => r.saiu).map(r => r.id), ['c']);
});

test('emails em conhecimento: o atual de cada pessoa, sem repetir; quem não tem fica à parte', () => {
  const recursos = [{ id: 'a', email: 'a@x.pt ' }, { id: 'b', email: 'a@x.pt' }, { id: 'c', email: '' }];
  const r = P.emails([{ id: 'a', nome: 'A' }, { id: 'b', nome: 'B' }, { id: 'c', nome: 'C' }, { id: 'z', nome: 'Z' }], recursos);
  assert.deepStrictEqual(r, { emails: ['a@x.pt'], semEmail: ['C', 'Z'] });
});

test('junta os nomes em português', () => {
  assert.strictEqual(P.juntar([]), '');
  assert.strictEqual(P.juntar(['A']), 'A');
  assert.strictEqual(P.juntar(['A', 'B', 'C']), 'A, B e C');
});

test('filtros: só departamentos e áreas com alguém, e as áreas são as do departamento escolhido', () => {
  const deps = [{ id: 'd2', nome: 'Dep B' }, { id: 'd1', nome: 'Dep A' }, { id: 'd3', nome: 'Vazio' }];
  const equipas = [{ id: 'e2', nome: 'Área 2', departamentoId: 'd1' }, { id: 'e1', nome: 'Área 1', departamentoId: 'd1' }, { id: 'e3', nome: 'Área 3', departamentoId: 'd2' }, { id: 'e4', nome: 'Sem gente', departamentoId: 'd1' }];
  const pessoas = [{ id: 'a', equipaId: 'e1', deptIds: ['d1'] }, { id: 'b', equipaId: 'e2', deptIds: ['d1'] }, { id: 'c', equipaId: 'e3', deptIds: ['d2'] }];
  const nomes = dep => { const o = P.opcoesFiltro(pessoas, equipas, deps, dep); return [o.departamentos, o.areas].map(l => l.map(x => x.nome)); };
  assert.deepStrictEqual(nomes(''), [['Dep A', 'Dep B'], ['Área 1', 'Área 2', 'Área 3']]);
  assert.deepStrictEqual(nomes('d1'), [['Dep A', 'Dep B'], ['Área 1', 'Área 2']]);
});

test('a lista de colegas não abre com toda a gente: precisa de um filtro ou de duas letras', () => {
  const nada = { departamentoId: '', equipaId: '' };
  assert.strictEqual(P.podeListar(nada, ''), false);
  assert.strictEqual(P.podeListar(nada, ' a '), false);
  assert.strictEqual(P.podeListar(nada, 'an'), true);
  assert.strictEqual(P.podeListar({ departamentoId: 'd1', equipaId: '' }, ''), true);
});
