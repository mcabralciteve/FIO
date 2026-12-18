// Configurações → Pessoas em abas (contagens e filtros) — correr com: node --test tests/pessoas-organizacao.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/pessoas-logica.js');

const HOJE = '2026-12-18';
const estado = () => ({
  departamentos: [{ id: 'd1', nome: 'DTD' }, { id: 'd2', nome: 'Outro' }],
  equipas: [
    { id: 'e1', nome: 'DCS', departamentoId: 'd1' },
    { id: 'e2', nome: 'RPA', departamentoId: 'd1' },
    { id: 'e3', nome: 'Cliente', departamentoId: null }
  ],
  recursos: [
    { id: 'a', nome: 'Ana', equipaId: 'e1' },
    { id: 'b', nome: 'Bruno', equipaId: 'e1', ativo: false },                 // inativo: não conta
    { id: 'c', nome: 'Carla', equipaId: 'e2', dataSaida: '2027-01-31' },     // a sair: conta
    { id: 'd', nome: 'Duarte', equipaId: 'e2', dataSaida: '2026-12-01' },    // já saiu: não conta
    { id: 'e', nome: 'Eva', equipaId: 'e3' },
    { id: 'f', nome: 'Filipe', equipaId: null }
  ]
});

test('as contagens só incluem quem ainda está na empresa', () => {
  const c = P.contagensOrganizacao(estado(), HOJE);
  assert.equal(c.pessoas, 4);
  assert.equal(c.equipas, 3);
  assert.equal(c.departamentos, 2);
  assert.deepEqual(c.porEquipa, { e1: 1, e2: 1, e3: 1 });
});

test('cada departamento conta as suas equipas e as pessoas dessas equipas', () => {
  const c = P.contagensOrganizacao(estado(), HOJE);
  assert.equal(c.equipasPorDep.d1, 2);
  assert.equal(c.pessoasPorDep.d1, 2);
  assert.equal(c.equipasPorDep.d2, undefined);   // departamento sem equipas: o ecrã mostra 0
});

test('filtrar pessoas por equipa ou por departamento (inclui quem saiu); sem filtro devolve tudo', () => {
  const s = estado();
  assert.deepEqual(P.filtrarPessoas(s, s.recursos, { equipaId: 'e1' }).map(r => r.id), ['a', 'b']);
  assert.deepEqual(P.filtrarPessoas(s, s.recursos, { departamentoId: 'd1' }).map(r => r.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(P.filtrarPessoas(s, s.recursos, { departamentoId: 'd2' }).map(r => r.id), []);
  assert.equal(P.filtrarPessoas(s, s.recursos, {}).length, 6);
  assert.equal(P.filtrarPessoas(s, s.recursos, null).length, 6);
});

test('filtrar equipas por departamento', () => {
  const s = estado();
  assert.deepEqual(P.filtrarEquipas(s.equipas, { departamentoId: 'd1' }).map(e => e.id), ['e1', 'e2']);
  assert.equal(P.filtrarEquipas(s.equipas, {}).length, 3);
});

test('estado sem listas não rebenta', () => {
  const c = P.contagensOrganizacao({}, HOJE);
  assert.equal(c.pessoas, 0);
  assert.deepEqual(P.filtrarPessoas({}, [], { departamentoId: 'x' }), []);
});
