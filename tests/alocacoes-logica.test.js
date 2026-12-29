const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const L = require('../js/alocacoes-logica.js');

const item = (projetoId, horas, tarefa = 'T') => ({ projetoId, projeto: 'Projeto ' + projetoId, cliente: '', tarefa, horas });
const dia = o => L.dia(Object.assign({ iso: '2027-01-13', hojeISO: '2027-01-11', motivo: '', capacidade: 8, itens: [], classe: () => 'ok' }, o));

test('dia passado: horas registadas, sem avaliar a ocupação (1 h com o resto do dia noutras atividades não é "perto do limite")', () => {
  const d = dia({ iso: '2027-01-08', capacidade: 1, itens: [item('a', 1)], classe: () => { throw new Error('não devia avaliar'); } });
  assert.equal(d.estado, 'passado');
  assert.equal(d.texto, 'Registadas');
  assert.equal(d.livres, 0);
});

test('dia passado sem horas: feriado fica parado, dia útil fica vazio', () => {
  assert.equal(dia({ iso: '2027-01-01', motivo: 'Ano Novo' }).estado, 'parado');
  assert.deepEqual([dia({ iso: '2027-01-08' }).estado, dia({ iso: '2027-01-08' }).texto], ['passado', '']);
  assert.equal(dia({ iso: '2027-01-09', motivo: 'Fim de semana', itens: [item('a', 2)] }).texto, 'Fim de semana · Registadas');
});

test('horas livres, dia cheio e sem alocação', () => {
  assert.equal(dia({ itens: [item('a', 6.5)] }).texto, '1,5 h livres');
  assert.equal(dia({ itens: [item('a', 8)] }).texto, 'Dia cheio');
  const vazio = dia({ classe: () => 'vazio' });
  assert.deepEqual([vazio.texto, vazio.livres, vazio.estado], ['Sem alocação', 8, 'vazio']);
});

test('passar das horas do dia só é sobre-alocação quando a Capacidade o diz', () => {
  assert.equal(dia({ itens: [item('a', 9.5)], classe: () => 'aviso' }).texto, '1,5 h a mais, cabe noutros dias');
  assert.equal(dia({ itens: [item('a', 9.5)], classe: () => 'critico' }).texto, '1,5 h a mais');
  assert.equal(dia({ itens: [item('a', 6)], classe: () => 'critico' }).texto, 'Não cabe até ao prazo');
});

test('sem capacidade: parado, ou conflito se houver trabalho previsto', () => {
  assert.deepEqual([dia({ motivo: 'Férias', capacidade: 0 }).estado, dia({ motivo: 'Férias', capacidade: 0 }).texto], ['parado', 'Férias']);
  const c = dia({ motivo: 'Férias', capacidade: 0, itens: [item('a', 3)] });
  assert.deepEqual([c.estado, c.texto, c.aMais], ['conflito', 'Férias, com trabalho previsto', 3]);
  assert.equal(dia({ capacidade: 0 }).texto, 'Ocupado com outras atividades');
});

test('tarefas agrupadas por projeto, o de mais horas primeiro', () => {
  const g = L.porProjeto([item('a', 1), item('b', 3), item('a', 2.5, 'U')]);
  assert.deepEqual(g.map(x => [x.projetoId, x.horas, x.tarefas.map(t => t.tarefa)]), [['a', 3.5, ['U', 'T']], ['b', 3, ['T']]]);
});

test('horas livres da equipa: nada no passado nem quando ninguém trabalha', () => {
  const l = (...dias) => ({ dias: dias.map(([capacidade, livres]) => ({ capacidade, livres })) });
  assert.deepEqual(L.livresPorDia([l([8, 0], [8, 3], [0, 0]), l([8, 0], [0, 0], [0, 0])], ['2027-01-08', '2027-01-11', '2027-01-16'], '2027-01-11'), [null, 3, null]);
});

test('vista Pessoa abre na última pessoa vista, depois em mim, depois na primeira', () => {
  assert.equal(L.pessoaAAbrir(['a', 'b', 'c'], 'c', 'b'), 'c');
  assert.equal(L.pessoaAAbrir(['a', 'b'], 'x', 'b'), 'b');
  assert.equal(L.pessoaAAbrir(['a', 'b'], '', 'y'), 'a');
  assert.equal(L.pessoaAAbrir([], 'a', 'b'), '');
});

test('horas em formato português, sem esconder as muito pequenas', () => {
  assert.deepEqual([L.h(3.5), L.h(8), L.h(0.03), L.h(0)], ['3,5', '8', '<0,1', '0']);
});

test('Capacidade.classeDia dá o mesmo com as horas já somadas', () => {
  const fonte = fs.readFileSync(path.join(__dirname, '../js/capacidade.js'), 'utf8');
  const C = new Function('App', `${fonte}\nreturn Capacidade;`)({ state: { configuracoes: { ocupacaoLimiteBaixo: 70, ocupacaoLimiteAlto: 90, ocupacaoLimiteCritico: 100 } } });
  C.capacidadeDiaria = () => 8; C.alocacaoDiaria = () => 7.5;
  const d = new Date(2027, 0, 13);
  assert.equal(C.classeDia(d, 'r', []), 'aviso');
  assert.equal(C.classeDia(d, 'r', [], 7.5), 'aviso');
  assert.equal(C.classeDia(d, 'r', [], 0), 'vazio');
  assert.equal(C.classeDia(d, 'r', [], 12), 'aviso');
});
