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
