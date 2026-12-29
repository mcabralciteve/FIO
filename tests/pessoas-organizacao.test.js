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
    { id: 'a', nome: 'André Azevedo', email: 'aazevedo@exemplo.pt', papel: 'Consultor', equipaId: 'e1', crmAcesso: true },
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

const comCargos = () => {
  const s = estado();
  s.cargos = [{ id: 'k1', nome: 'Consultor' }, { id: 'k2', nome: 'Gestor' }];
  s.recursos = [
    { id: 'a', nome: 'Ana', papel: 'Consultor', cargoId: 'k1', equipaId: 'e1' },
    { id: 'b', nome: 'Bruno', papel: 'Consultor', cargoId: 'k1', equipaId: 'e1', ativo: false },
    { id: 'c', nome: 'Carla', papel: 'Gestor', cargoId: 'k2', equipaId: 'e2' },
    { id: 'd', nome: 'Duarte', papel: 'Texto antigo', cargoId: null, equipaId: 'e2' }
  ];
  return s;
};

test('contagem de pessoas por cargo (só quem ainda está na empresa) e filtro por cargo', () => {
  const s = comCargos();
  const c = P.contagensOrganizacao(s, HOJE);
  assert.equal(c.cargos, 2);
  assert.deepEqual(c.porCargo, { k1: 1, k2: 1 });
  assert.deepEqual(P.filtrarPessoas(s, s.recursos, { cargoId: 'k1' }, HOJE).map(r => r.id), ['a', 'b']);
  assert.deepEqual(P.filtrarPessoas(s, s.recursos, { cargoId: '__sem' }, HOJE).map(r => r.id), ['d']);
});

test('nomes de cargo: vazio e repetido (sem distinguir maiúsculas/acentos) não passam', () => {
  const s = comCargos();
  assert.ok(P.nomeCargoInvalido(s, '  '));
  assert.ok(P.nomeCargoInvalido(s, 'consultor'));
  assert.equal(P.nomeCargoInvalido(s, 'Consultor', 'k1'), '');   // o próprio cargo não conta
  assert.equal(P.nomeCargoInvalido(s, 'Técnico'), '');
  assert.equal(P.nomeNovoCargo(s), 'Novo cargo');
  s.cargos.push({ id: 'k3', nome: 'Novo cargo' });
  assert.equal(P.nomeNovoCargo(s), 'Novo cargo 2');
});

test('renomear um cargo acerta o texto das pessoas que o têm; nome repetido é recusado', () => {
  const s = comCargos();
  assert.equal(P.renomearCargo(s, 'k1', ' Consultor Sénior '), '');
  assert.equal(s.cargos[0].nome, 'Consultor Sénior');
  assert.deepEqual(s.recursos.map(r => r.papel), ['Consultor Sénior', 'Consultor Sénior', 'Gestor', 'Texto antigo']);
  assert.ok(P.renomearCargo(s, 'k1', 'gestor'));
  assert.equal(s.cargos[0].nome, 'Consultor Sénior');
  assert.ok(P.renomearCargo(s, 'nao-existe', 'X'));
});

test('atribuir cargo liga a pessoa e o texto; tirar o cargo limpa os dois; sem escolha numa pessoa só com texto não mexe', () => {
  const s = comCargos();
  const d = s.recursos[3];
  P.atribuirCargo(s, d, 'k2');
  assert.deepEqual([d.cargoId, d.papel], ['k2', 'Gestor']);
  P.atribuirCargo(s, d, '');
  assert.deepEqual([d.cargoId, d.papel], [null, '']);
});

test('eliminar um cargo deixa as pessoas sem cargo e diz quantas', () => {
  const s = comCargos();
  assert.equal(P.removerCargo(s, 'k1'), 2);
  assert.deepEqual(s.cargos.map(c => c.id), ['k2']);
  assert.deepEqual(s.recursos.map(r => [r.cargoId, r.papel]), [[null, ''], [null, ''], ['k2', 'Gestor'], [null, 'Texto antigo']]);
});

test('preço de custo de base do cargo: sugere-se só a quem ainda não tem custo', () => {
  const s = comCargos();
  s.cargos[0].precoCusto = 16;
  s.cargos[1].precoCusto = null;
  assert.equal(P.precoBaseDoCargo(s, 'k1'), 16);
  assert.equal(P.precoBaseDoCargo(s, 'k2'), null);
  assert.equal(P.precoBaseDoCargo(s, ''), null);
  assert.equal(P.custoSugerido(s, { precoCusto: 0 }, 'k1'), 16);
  assert.equal(P.custoSugerido(s, { precoCusto: '' }, 'k1'), 16);
  assert.equal(P.custoSugerido(s, { precoCusto: 23 }, 'k1'), null);   // já tem custo: não se mexe
  assert.equal(P.custoSugerido(s, { precoCusto: 0 }, 'k2'), null);    // cargo sem preço de base
  s.cargos[1].precoCusto = 0;
  assert.equal(P.precoBaseDoCargo(s, 'k2'), 0);
});

test('cargo da pessoa: o da lista ou, se ainda não tem, o texto que tinha; pesquisa de cargos', () => {
  const s = comCargos();
  assert.equal(P.cargoDaPessoa(s, s.recursos[2]), 'Gestor');
  assert.equal(P.cargoDaPessoa(s, s.recursos[3]), 'Texto antigo');
  assert.equal(P.cargoDaPessoa(s, null), '');
  assert.deepEqual(P.filtrarCargos(s.cargos, { texto: 'GES' }).map(c => c.id), ['k2']);
  assert.equal(P.filtrarCargos(s.cargos, {}).length, 2);
});

test('estado sem listas não rebenta', () => {
  const c = P.contagensOrganizacao({}, HOJE);
  assert.equal(c.pessoas, 0);
  assert.deepEqual(P.filtrarPessoas({}, [], { departamentoId: 'x' }), []);
});

test('departamento próprio: com equipa vale o da equipa; sem equipa vale o da própria pessoa', () => {
  const s = estado();
  assert.equal(P.departamentoDaPessoa({ equipaId: 'e1', departamentoId: 'd2' }, s), 'd1');   // a equipa manda
  assert.equal(P.departamentoDaPessoa({ equipaId: null, departamentoId: 'd2' }, s), 'd2');
  assert.equal(P.departamentoDaPessoa({ equipaId: 'e3', departamentoId: 'd2' }, s), 'd2');   // equipa sem departamento: cai no da pessoa
  assert.equal(P.departamentoDaPessoa({ equipaId: null }, s), '');
  assert.equal(P.departamentoDaPessoa(null, s), '');
});

test('quem tem departamento mas não tem equipa aparece no filtro e conta no departamento', () => {
  const s = estado();
  s.recursos.find(r => r.id === 'f').departamentoId = 'd2';
  assert.deepEqual(P.filtrarPessoas(s, s.recursos, { departamentoId: 'd2' }).map(r => r.id), ['f']);
  const c = P.contagensOrganizacao(s, HOJE);
  assert.equal(c.pessoasPorDep.d2, 1);
  assert.equal(c.pessoasPorDep.d1, 2);
});

test('o Diretor atribuído a um departamento (em Departamentos) aparece nesse departamento em Pessoas', () => {
  const s = estado();
  s.departamentos = [{ id: 'd1', nome: 'DTD', diretorId: 'f' }, { id: 'd2', nome: 'DQB', diretorId: 'f' }, { id: 'd3', nome: 'LAB', diretorId: null }];
  const f = s.recursos.find(r => r.id === 'f');   // sem equipa nem departamento próprio
  assert.deepEqual(P.departamentosDaPessoa(f, s), ['d2', 'd1']);   // por ordem de nome (DQB, DTD)
  assert.equal(P.departamentoDaPessoa(f, s), 'd2');
  assert.deepEqual(P.filtrarPessoas(s, s.recursos, { departamentoId: 'd2' }).map(r => r.id), ['f']);
  assert.deepEqual(P.filtrarPessoas(s, s.recursos, { departamentoId: 'd1' }).map(r => r.id), ['a', 'b', 'c', 'd', 'f']);
  const c = P.contagensOrganizacao(s, HOJE);
  assert.equal(c.pessoasPorDep.d2, 1);
  assert.equal(c.pessoasPorDep.d1, 3);   // Ana, Carla e o Diretor (Bruno e Duarte já não estão)
});

test('quem é Diretor de um departamento a que já pertence pela equipa não conta duas vezes', () => {
  const s = estado();
  s.departamentos = [{ id: 'd1', nome: 'DTD', diretorId: 'a' }];
  assert.deepEqual(P.departamentosDaPessoa(s.recursos.find(r => r.id === 'a'), s), ['d1']);
  assert.equal(P.contagensOrganizacao(s, HOJE).pessoasPorDep.d1, 2);
});

test('filtrar departamentos também procura na descrição', () => {
  const deps = [{ id: 'x', nome: 'ACA', descricao: 'Formação e Academia' }, { id: 'y', nome: 'DTD', descricao: '' }];
  assert.deepEqual(P.filtrarDepartamentos(deps, { texto: 'formacao' }).map(d => d.id), ['x']);
  assert.deepEqual(P.filtrarDepartamentos(deps, { texto: 'dtd' }).map(d => d.id), ['y']);
});

test('filtrar equipas também procura na descrição', () => {
  const equipas = [{ id: 'x', nome: 'AAA', descricao: 'Formação interna' }, { id: 'y', nome: 'BBB', descricao: '' }, { id: 'z', nome: 'CCC' }];
  assert.deepEqual(P.filtrarEquipas(equipas, { texto: 'formacao' }).map(e => e.id), ['x']);
  assert.deepEqual(P.filtrarEquipas(equipas, { texto: 'ccc' }).map(e => e.id), ['z']);
});
