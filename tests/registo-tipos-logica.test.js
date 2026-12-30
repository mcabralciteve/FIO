const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/registo-tipos-logica.js');
const I = { id: 'a', tipoProjeto: 'id' }, S = { id: 'b', tipoProjeto: 'servicos' }, X = { id: 'c', tipoProjeto: '' };

test('o tipo das horas vem do tipo do projeto', () => {
  assert.equal(L.doProjeto(I).nome, 'Projetos I&D');
  assert.equal(L.doProjeto(S).nome, 'Serviços de Consultoria');
  assert.equal(L.doProjeto(X), null);
  assert.equal(L.doProjeto(null), null);
});
test('cada tipo só oferece os seus projetos; o genérico oferece todos', () => {
  const ids = t => L.projetosDoTipo([I, S, X], t).map(p => p.id).join('');
  assert.equal(ids(L.porChave('proj:id')), 'a');
  assert.equal(ids(L.porChave('proj:servicos')), 'b');
  assert.equal(ids({ id: null, nome: 'Projeto' }), 'abc');
});
test('nenhum destes tipos grava um tipo de trabalho no registo', () => {
  L.TIPOS_PROJETO.forEach(t => { assert.equal(t.id, null); assert.equal(L.porChave(L.chave(t)), t); });
  assert.equal(L.chave({ id: 'x' }), 'x');
  assert.equal(L.chave({ id: null }), '');
});
test('tipo inicial: projeto pedido, depois onde há projetos, depois o primeiro', () => {
  assert.equal(L.tipoInicial([I, S], S).codigo, 'servicos');
  assert.equal(L.tipoInicial([S], null).codigo, 'servicos');
  assert.equal(L.tipoInicial([], null).codigo, 'id');
});
test('tipoValido: um projeto não pode ficar sem classificação', () => {
  assert.deepEqual(['id', 'servicos', '', undefined, 'outro'].map(c => L.tipoValido(c)), ['id', 'servicos', '', '', '']);
});

test('lista de tipos: mover troca com o vizinho, renumera e não altera a original', () => {
  const lista = [{ id: 'a', ordem: 0 }, { id: 'b', ordem: 3 }, { id: 'c', ordem: 3 }];
  const nova = L.mover(lista, 'c', -1);
  assert.deepEqual(nova.map(t => [t.id, t.ordem]), [['a', 0], ['c', 1], ['b', 2]]);
  assert.deepEqual(lista.map(t => t.ordem), [0, 3, 3]);
  assert.equal(L.mover(lista, 'a', -1), null);
  assert.equal(L.mover(lista, 'c', 1), null);
  assert.equal(L.mover(lista, 'x', 1), null);
});

test('lista de tipos: um tipo novo fica no fim, mesmo com posições em falta', () => {
  assert.equal(L.proximaOrdem([{ ordem: 0 }, { ordem: 7 }]), 8);
  assert.equal(L.proximaOrdem([]), 0);
});

test('lista de tipos: conta os registos de cada tipo e ignora as horas de projeto', () => {
  const m = L.registosPorTipo([{ tipoTrabalhoId: 'a' }, { tipoTrabalhoId: 'a' }, { tipoTrabalhoId: null }]);
  assert.equal(m.get('a'), 2);
  assert.equal(m.has('b'), false);
  assert.equal(m.size, 1);
});
