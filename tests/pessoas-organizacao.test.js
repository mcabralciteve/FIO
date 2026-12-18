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

const pessoas = () => {
  const s = estado();
  s.recursos = [
    { id: 'a', nome: 'André Azevedo', email: 'aazevedo@citeve.pt', papel: 'Consultor', equipaId: 'e1', crmAcesso: true },
    { id: 'b', nome: 'Bruno', email: 'b@x.pt', papel: 'consultor', equipaId: 'e1', ativo: false },
    { id: 'c', nome: 'Carla', email: 'c@x.pt', papel: 'Gestor', equipaId: 'e2', dataSaida: '2027-01-31', crmAcesso: true, crmSoVer: true },
    { id: 'e', nome: 'Eva', email: 'eva@x.pt', papel: 'Estagiário', equipaId: 'e3' },
    { id: 'f', nome: 'Filipe', email: 'f@x.pt', papel: '', equipaId: null }
  ];
  s.utilizadores = [{ recursoId: 'a', papel: 'admin' }, { recursoId: 'e', papel: 'user' }];
  return s;
};
const ids = (s, f) => P.filtrarPessoas(s, s.recursos, f, HOJE).map(r => r.id);

test('pesquisa de pessoas por nome ou email, sem acentos nem maiúsculas', () => {
  const s = pessoas();
  assert.deepEqual(ids(s, { texto: 'andre' }), ['a']);
  assert.deepEqual(ids(s, { texto: 'ANDRÉ' }), ['a']);
  assert.deepEqual(ids(s, { texto: 'x.pt' }), ['b', 'c', 'e', 'f']);
  assert.deepEqual(ids(s, { texto: '  ' }), ['a', 'b', 'c', 'e', 'f']);
});

test('filtros de pessoas por departamento, equipa (incluindo sem equipa) e cargo', () => {
  const s = pessoas();
  assert.deepEqual(ids(s, { departamentoId: 'd1' }), ['a', 'b', 'c']);
  assert.deepEqual(ids(s, { departamentoId: 'd1', equipaId: 'e2' }), ['c']);
  assert.deepEqual(ids(s, { departamentoId: 'd1', equipaId: 'e3' }), []);       // a equipa não é do departamento
  assert.deepEqual(ids(s, { equipaId: '__sem' }), ['f']);
  assert.deepEqual(ids(s, { cargo: 'CONSULTOR' }), ['a', 'b']);
});

test('filtros de pessoas por acesso, CRM e estado', () => {
  const s = pessoas();
  assert.deepEqual(ids(s, { acesso: 'admin' }), ['a']);
  assert.deepEqual(ids(s, { acesso: 'utilizador' }), ['e']);
  assert.deepEqual(ids(s, { acesso: 'sem-conta' }), ['b', 'c', 'f']);
  assert.deepEqual(ids(s, { crm: 'editar' }), ['a']);
  assert.deepEqual(ids(s, { crm: 'ver' }), ['c']);
  assert.deepEqual(ids(s, { crm: 'sem' }), ['b', 'e', 'f']);
  assert.deepEqual(ids(s, { estado: 'inativo' }), ['b']);
  assert.deepEqual(ids(s, { estado: 'a-sair' }), ['c']);
  assert.deepEqual(ids(s, { estado: 'ativo' }), ['a', 'e', 'f']);
  assert.deepEqual(ids(s, { estado: 'na-empresa' }), ['a', 'c', 'e', 'f']);
});

test('os filtros combinam-se com "e"', () => {
  const s = pessoas();
  assert.deepEqual(ids(s, { departamentoId: 'd1', estado: 'na-empresa', crm: 'ver' }), ['c']);
  assert.deepEqual(ids(s, { texto: 'eva', acesso: 'admin' }), []);
});

test('pesquisa de equipas e departamentos; equipas sem departamento', () => {
  const s = estado();
  assert.deepEqual(P.filtrarEquipas(s.equipas, { texto: 'dc' }).map(e => e.id), ['e1']);
  assert.deepEqual(P.filtrarEquipas(s.equipas, { departamentoId: '__sem' }).map(e => e.id), ['e3']);
  assert.deepEqual(P.filtrarEquipas(s.equipas, { texto: 'r', departamentoId: 'd1' }).map(e => e.id), ['e2']);
  assert.deepEqual(P.filtrarDepartamentos(s.departamentos, { texto: 'OUT' }).map(d => d.id), ['d2']);
  assert.equal(P.filtrarDepartamentos(s.departamentos, {}).length, 2);
});

test('cargos distintos, sem repetir por maiúsculas e sem vazios', () => {
  const s = pessoas();
  assert.deepEqual(P.cargosDistintos(s.recursos), ['Consultor', 'Estagiário', 'Gestor']);
});

test('estado sem listas não rebenta', () => {
  const c = P.contagensOrganizacao({}, HOJE);
  assert.equal(c.pessoas, 0);
  assert.deepEqual(P.filtrarPessoas({}, [], { departamentoId: 'x' }), []);
});
