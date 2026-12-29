const { test } = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/orcamento-cartoes-logica.js');

const orc = (...seccoes) => ({ areas: [{ linhas: seccoes.map(seccao => ({ seccao })) }] });

test('tipo: I&D só para candidaturas; serviços e Academia para as outras', () => {
  assert.deepEqual(L.tiposDaOp(true), ['id']);
  assert.deepEqual(L.tiposDaOp(false), ['servicos', 'academia']);
  assert.equal(L.serve('academia', true), false);
  assert.equal(L.serve('', true), true);
});

test('cartões: serviços e I&D têm um por secção; a Academia só as ações', () => {
  const ids = t => L.cartoes(t).map(c => c.id);
  assert.deepEqual(ids('servicos'), ['tipo', 'proposta', 'areas', 'consultoria', 'formacao', 'deslocacao', 'consumivel', 'produto', 'outros']);
  assert.deepEqual(ids('id'), ids('servicos'));
  assert.deepEqual(ids('academia'), ['tipo', 'proposta', 'acao', 'outros']);
  assert.equal(L.vizinho('academia', 'proposta', 1), L.primeiroDoConteudo('academia'));
  assert.equal(L.vizinho('servicos', 'proposta', 1), L.primeiroDoConteudo('servicos'));
  assert.equal(L.vizinho('servicos', 'outros', 1), '');
  assert.equal(L.vizinho('servicos', 'tipo', -1), '');
});

test('cartões: cada secção de um orçamento de serviços tem o seu cartão', () => {
  const O = require('../js/orcamento-logica.js');
  assert.deepEqual(L.cartoes('servicos').filter(c => c.seccao).map(c => c.seccao), O.seccoesDe({ areas: [] }).map(s => s.k));
  assert.deepEqual(L.cartoes('academia').filter(c => c.seccao).map(c => c.seccao), O.seccoesDe({ modelo: 'academia' }).map(s => s.k));
});

test('faltas: primeiro o tipo e a proposta; depois um departamento, ou uma ação na Academia', () => {
  const f = d => L.faltas(d).map(x => x.texto), base = { tipo: 'servicos', contaId: 'c', opId: 'o', propostaId: 'p' };
  assert.deepEqual(f({}), ['Tipo de orçamento', 'Cliente', 'Oportunidade', 'Proposta']);
  assert.deepEqual(f(Object.assign({}, base, { propostaId: '' })), ['Proposta']);
  assert.deepEqual(f(Object.assign({}, base, { orc: { areas: [] } })), ['Uma área']);
  assert.deepEqual(f(Object.assign({}, base, { orc: orc() })), []);
  assert.deepEqual(f(Object.assign({}, base, { tipo: 'academia', orc: orc() })), ['Uma ação de formação']);
  assert.deepEqual(f(Object.assign({}, base, { tipo: 'academia', orc: orc('acao') })), []);
  assert.equal(L.linhasDe(orc('produto', 'produto', 'acao'), 'produto'), 2);
});

test('áreas por departamento: ordem alfabética, sem as já usadas nem departamentos esgotados, e as sem departamento no fim', () => {
  const deps = [{ id: 'd2', nome: 'Têxtil' }, { id: 'd1', nome: 'Digital' }, { id: 'd3', nome: 'Ambiente' }];
  const equipas = [{ id: 'e1', nome: 'Web', departamentoId: 'd1' }, { id: 'e2', nome: 'Dados', departamentoId: 'd1' }, { id: 'e3', nome: 'Fio', departamentoId: 'd2' },
    { id: 'e4', nome: 'Água', departamentoId: 'd3' }, { id: 'e5', nome: 'Solta', departamentoId: null }, { id: 'e6', nome: 'Antiga', departamentoId: 'apagado' }];
  assert.deepEqual(L.areasPorDepartamento(equipas, deps, ['e4']).map(g => [g.id, g.areas.map(e => e.id)]), [['d1', ['e2', 'e1']], ['d2', ['e3']], ['__sem', ['e6', 'e5']]]);
  assert.deepEqual(L.areasPorDepartamento([], deps, []), []);
});
