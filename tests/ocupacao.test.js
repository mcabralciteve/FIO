const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/previsao-logica.js');
const F = require('../js/analise-financeira.js');

const ID = oc => ({ tipoProjeto: 'id', ocupacaoPrevista: oc });
const perto = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} ≠ ${b}`);

test('a ocupação só vale nos I&D e entre 0 e 100%', () => {
  assert.equal(L.ocupacao(ID(60)), 0.6);
  assert.equal(L.ocupacao(ID(null)), 1);
  assert.equal(L.ocupacao(ID(100)), 1);
  assert.equal(L.ocupacao(ID(0)), 1);
  assert.equal(L.ocupacao({ tipoProjeto: 'servicos', ocupacaoPrevista: 60 }), 1);
  assert.equal(L.ocupacao(null), 1);
});

test('cada hora registada vale 1/ocupação horas do orçamento', () => {
  perto(L.horasEquivalentes(ID(60), 600), 1000);
  assert.equal(L.horasEquivalentes(ID(null), 600), 600);
});

test('backlog: com 60%, 300 h registadas reconhecem metade de um orçamento de 1000 h', () => {
  const meses = L.mesesDoAno(2027);
  const r = L.reconhecimentoBacklog({ valorVendido: 85000, horasVendidas: 1000, horasRegistadas: L.horasEquivalentes(ID(60), 300),
    tarefas: [], prazo: { inicio: '2027-01-01', fim: '2027-12-31' }, hojeISO: '2027-01-01', meses });
  perto(r.reconhecidoHoje, 42500);
  perto(r.porReconhecer, 42500);
});

test('realizado: as horas registadas contam com a ocupação e o total não passa do valor', () => {
  const meses = L.mesesDoAno(2027);
  const base = { valorVendido: 85000, horasVendidas: 1000, equipaProjeto: 'E1', faturas: [], hojeISO: '2027-03-15', meses, ocupacao: 0.6 };
  const r = L.realizadoDoProjeto(Object.assign({ horas: [{ data: '2027-01-10', equipaId: 'E1', valor: 60 }, { data: '2027-02-10', equipaId: 'E2', valor: 600 }] }, base));
  perto(r.rec['2027-01'], 8500);
  perto(r.rec['2027-02'], 76500);
  perto(L.total(r.rec, meses), 85000);
  perto(r.recPorEquipa.E2['2027-02'], 76500);
});

test('acompanhamento financeiro: a mesma conta', () => {
  const c = F.curvaProjeto({ valorVendido: 85000, horasVendidas: 1000, horas: [{ data: '2027-01-10', equipaId: 'E1', valor: 300 }], faturas: [], meses: ['2027-01'], ocupacao: 0.6 });
  perto(c.porMes['2027-01'].reconhecido, 42500);
});

test('capacidade libertada: horas do orçamento do mês × (1 − ocupação)', () => {
  const meses = ['2027-01', '2027-02'];
  const h = L.horasLibertadas({ '2027-01': 8500, '2027-02': 0 }, 85, 0.6, meses);
  perto(h['2027-01'], 40);
  assert.equal(h['2027-02'], 0);
  assert.equal(L.total(L.horasLibertadas({ '2027-01': 8500 }, 85, 1, meses), meses), 0);
});

test('Capacidade: com ocupação prevista, do que falta só conta o que se espera gastar; fora disso mostra o plano', () => {
  const fs = require('node:fs'), path = require('node:path');
  const App = { horasAlocadas: () => 100, horasJaRegistadasTarefa: () => 24 };
  const fonte = fs.readFileSync(path.join(__dirname, '../js/capacidade.js'), 'utf8');
  const C = new Function('App', 'PrevisaoLogica', `${fonte}\nreturn Capacidade;`)(App, L);
  const tarefa = { progresso: 0 };
  assert.equal(C.horasRestantesTarefa(ID(60), tarefa, 'r'), 76);
  assert.equal(C.comOcupacao(true, () => C.horasRestantesTarefa(ID(60), tarefa, 'r')), 36);
  assert.equal(C.comOcupacao(true, () => C.horasRestantesTarefa({ tipoProjeto: 'servicos' }, tarefa, 'r')), 76);
  assert.equal(C.comOcupacao(true, () => C.comOcupacao(false, () => C.horasRestantesTarefa(ID(60), tarefa, 'r'))), 76);
  assert.throws(() => C.comOcupacao(true, () => { throw new Error('x'); }));
  assert.equal(C.horasRestantesTarefa(ID(60), tarefa, 'r'), 76);
});
