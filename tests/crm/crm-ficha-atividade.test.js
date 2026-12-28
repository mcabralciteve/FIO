// Atividade e avisos da ficha da oportunidade — correr com: node --test tests/crm/crm-ficha-atividade.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../../js/crm/crm-logica.js');

const HOJE = '2026-12-18';
const inter = (id, data) => ({ id, data, tipo: 'email', resumo: id });
const reu = (id, data_hora, estado) => ({ id, data_hora, estado: estado || 'realizada', titulo: id });
const tar = (id, data_limite, concluida, concluida_em) => ({ id, data_limite, concluida: !!concluida, concluida_em: concluida_em || null, descricao: id });

test('atividade: por fazer (urgente primeiro, sem data no fim) e histórico (recente primeiro)', () => {
  const a = L.atividadeDaOp({
    interacoes: [inter('i1', '2026-12-01'), inter('i2', '2026-12-10')],
    reunioes: [reu('r1', '2026-12-05T10:00:00Z'), reu('r2', '2026-12-20T09:00:00Z', 'agendada'), reu('r3', '2026-12-03T09:00:00Z', 'agendada')],
    tarefas: [tar('t1', '2026-12-30'), tar('t2', '2026-12-10'), tar('t3', null), tar('t4', '2026-12-02', true, '2026-12-04T12:00:00Z')],
    hojeISO: HOJE
  });
  assert.deepEqual(a.porFazer.map(i => i.id), ['t2', 'r2', 't1', 't3']);        // atrasada, reunião marcada, depois, sem data
  assert.equal(a.porFazer[0].atrasada, true); assert.equal(a.porFazer[2].atrasada, false);
  assert.deepEqual(a.historico.map(i => i.id), ['i2', 'r1', 't4', 'r3', 'i1']);  // r3 estava "agendada" mas já passou: é histórico
});

test('atividade: sem reuniões carregadas (null) só mostra interações e follow-ups', () => {
  const a = L.atividadeDaOp({ interacoes: [inter('i1', '2026-12-01')], reunioes: null, tarefas: [tar('t1', null)], hojeISO: HOJE });
  assert.equal(a.porFazer.length + a.historico.length, 2);
});

test('atividade: filtrar e contar', () => {
  const a = L.atividadeDaOp({ interacoes: [inter('i1', '2026-12-01')], reunioes: [reu('r1', '2026-12-05T10:00:00Z')], tarefas: [tar('t1', '2026-12-10'), tar('t2', '2026-12-30')], hojeISO: HOJE });
  const todos = a.porFazer.concat(a.historico);
  assert.equal(L.filtrarAtividade(todos, 'tudo').length, 4);
  assert.deepEqual(L.filtrarAtividade(todos, 'tarefa').map(i => i.id).sort(), ['t1', 't2']);
  assert.deepEqual(L.contarAtividade(a), { tudo: 4, interacao: 1, reuniao: 1, tarefa: 2, atrasadas: 1 });
});

const base = () => ({ categoria: 'aberta', fechoISO: '2027-02-01', tarefas: [tar('t', '2026-12-30')], interacoes: [inter('i', '2026-12-10')], reunioes: [], nPropostas: 1, estadoProva: null, temProjeto: false, ehCandidatura: false, hojeISO: HOJE });

test('avisos: oportunidade em dia não tem avisos', () => {
  assert.deepEqual(L.avisosDaOp(base()), []);
});

test('avisos: follow-up em atraso, fecho passado e sem próximo passo (graves primeiro)', () => {
  const av = L.avisosDaOp(Object.assign(base(), { fechoISO: '2026-12-01', tarefas: [tar('t', '2026-12-10')] }));
  assert.deepEqual(av.map(a => a.nivel), ['alerta', 'alerta']);
  assert.match(av[0].texto, /1 follow-up em atraso/); assert.equal(av[0].aba, 'atividade');
  assert.match(av[1].texto, /fecho \(01\/12\/2026\) já passou/);
  const sem = L.avisosDaOp(Object.assign(base(), { tarefas: [tar('t', null, true)] }));
  assert.match(sem[0].texto, /Sem próximo passo/);
});

test('avisos: contacto — só se as reuniões já carregaram; 30 dias ou mais; nunca', () => {
  assert.deepEqual(L.avisosDaOp(Object.assign(base(), { reunioes: null, interacoes: [] })), []);   // por carregar: não se sabe
  const velho = L.avisosDaOp(Object.assign(base(), { interacoes: [inter('i', '2026-11-10')] }));
  assert.match(velho[0].texto, /Sem contacto há 38 dias/);
  const reuniaoRecente = L.avisosDaOp(Object.assign(base(), { interacoes: [inter('i', '2026-11-10')], reunioes: [reu('r', '2026-12-15T10:00:00Z')] }));
  assert.deepEqual(reuniaoRecente, []);                                                              // a reunião conta como contacto
  const nunca = L.avisosDaOp(Object.assign(base(), { interacoes: [] }));
  assert.match(nunca[0].texto, /Ainda sem nenhuma interação ou reunião/);
});

test('avisos: sem proposta (candidatura nos I&D) é só informação', () => {
  const a = L.avisosDaOp(Object.assign(base(), { nPropostas: 0, ehCandidatura: true }));
  assert.deepEqual(a, [{ nivel: 'info', aba: 'propostas', texto: 'Ainda sem candidatura' }]);
});

test('avisos: ganha — comprovativo e projeto; as perdidas não têm avisos', () => {
  const g = L.avisosDaOp(Object.assign(base(), { categoria: 'ganha', estadoProva: 'excecao', temProjeto: false }));
  assert.deepEqual(g.map(a => a.texto), ['Ganha por exceção, sem comprovativo', 'Ganha e ainda sem projeto']);
  assert.deepEqual(L.avisosDaOp(Object.assign(base(), { categoria: 'ganha', estadoProva: 'ok', temProjeto: true, tarefas: [] })), []);
  // Quem não tem o módulo Projetos não é avisado de que falta o projeto.
  assert.deepEqual(L.avisosDaOp(Object.assign(base(), { categoria: 'ganha', estadoProva: 'ok', temProjeto: false, semModuloProjetos: true, tarefas: [] })), []);
  assert.deepEqual(L.avisosDaOp(Object.assign(base(), { categoria: 'perdida', tarefas: [] })), []);
});

const contaBase = () => ({ estado: 'ativo', nContactos: 2, tarefas: [tar('t', '2026-12-30')], interacoes: [inter('i', '2026-12-10')], reunioes: [], nOpsAbertas: 1, hojeISO: HOJE });

test('avisos da conta: em dia não tem avisos', () => {
  assert.deepEqual(L.avisosDaConta(contaBase()), []);
});

test('avisos da conta: atraso, sem contactos, sem contacto há 60 dias, sem oportunidades', () => {
  const av = L.avisosDaConta(Object.assign(contaBase(), { tarefas: [tar('t', '2026-12-01')], nContactos: 0, interacoes: [inter('i', '2026-10-01')], nOpsAbertas: 0 }));
  assert.deepEqual(av.map(a => a.nivel + ':' + a.aba), ['alerta:atividade', 'aviso:contactos', 'aviso:atividade', 'info:oportunidades']);
  assert.match(av[2].texto, /Sem contacto há 78 dias/);
  // 59 dias ainda não avisa; com as reuniões por carregar também não
  assert.deepEqual(L.avisosDaConta(Object.assign(contaBase(), { interacoes: [inter('i', '2026-10-21')] })), []);
  assert.deepEqual(L.avisosDaConta(Object.assign(contaBase(), { interacoes: [], reunioes: null })), []);
});

test('avisos da conta: as inativas só avisam de atrasos e de falta de contactos', () => {
  const av = L.avisosDaConta(Object.assign(contaBase(), { estado: 'inativo', interacoes: [], nOpsAbertas: 0, nContactos: 0 }));
  assert.deepEqual(av.map(a => a.aba), ['contactos']);
});

test('avisos do contacto: em dia não tem avisos; sem contactos de dados, sem contacto há 90 dias e sem RGPD avisam', () => {
  const base = { email: 'a@b.pt', telefone: '', consentimentoRgpd: true, interacoes: [inter('i', '2026-12-10')], reunioes: [], hojeISO: HOJE };
  assert.deepEqual(L.avisosDoContacto(base), []);
  const av = L.avisosDoContacto(Object.assign({}, base, { email: ' ', consentimentoRgpd: false, interacoes: [inter('i', '2026-09-01')] }));
  assert.deepEqual(av.map(a => a.nivel + ':' + a.aba), ['aviso:resumo', 'aviso:atividade', 'info:resumo']);
  assert.match(av[1].texto, /Sem contacto há 108 dias/);
  // nunca houve contacto: só informação; com as reuniões por carregar não se diz nada
  assert.deepEqual(L.avisosDoContacto(Object.assign({}, base, { interacoes: [] })).map(a => a.nivel), ['info']);
  assert.deepEqual(L.avisosDoContacto(Object.assign({}, base, { interacoes: [], reunioes: null })), []);
});

test('avisos: oportunidade nascida de um orçamento, ainda sem cliente', () => {
  const av = L.avisosDaOp(Object.assign(base(), { semConta: true }));
  assert.equal(av.length, 1);
  assert.equal(av[0].nivel, 'aviso'); assert.equal(av[0].aba, 'resumo'); assert.match(av[0].texto, /sem cliente/i);
  assert.deepEqual(L.avisosDaOp(Object.assign(base(), { semConta: false })), []);
  assert.deepEqual(L.avisosDaOp(Object.assign(base(), { semConta: true, categoria: 'perdida' })).filter(a => /cliente/i.test(a.texto)), []);   // fechada: já não interessa
});

test('avisos: ganha com a proposta por regularizar', () => {
  const av = L.avisosDaOp(Object.assign(base(), { categoria: 'ganha', estadoProva: 'ok', temProjeto: true, propostaPorRegularizar: 'Proposta em rascunho' }));
  assert.deepEqual(av.map(a => [a.nivel, a.aba]), [['alerta', 'propostas']]);
  assert.match(av[0].texto, /proposta em rascunho/);
});
