const test = require('node:test');
const assert = require('node:assert');
const PrevisaoLogica = require('../js/previsao-logica.js');
const AnaliseFinanceira = require('../js/analise-financeira.js');

const meses = ['2027-01', '2027-02'];
const perto = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} != ${b}`);
const soma = o => Object.values(o).reduce((s, v) => s + v, 0);

test('orçamento por área: só I&D; o que sobra do total fica na área do projeto', () => {
  const p = { tipoProjeto: 'id', equipaId: 'rpa', horasVendidas: 1000, horasArea: [{ equipaId: 'dcs', horas: 600 }, { equipaId: '', horas: 50 }] };
  assert.deepStrictEqual(PrevisaoLogica.orcamentoPorArea(p), { dcs: 600, rpa: 400 });
  assert.strictEqual(PrevisaoLogica.orcamentoPorArea(Object.assign({}, p, { tipoProjeto: 'servicos' })), null);
  assert.strictEqual(PrevisaoLogica.orcamentoPorArea(Object.assign({}, p, { horasArea: [] })), null);
  perto(PrevisaoLogica.quotas({ dcs: 600, rpa: 400 }).dcs, 0.6);
});

test('o que falta planear reparte-se pelo saldo de cada área; sem saldo, pelas quotas', () => {
  const porArea = { dcs: 600, rpa: 400 };
  const pesos = PrevisaoLogica.pesosPorPrever({ porArea, registadas: { dcs: 100 }, tarefas: [{ horasPorEquipa: { dcs: 400 } }] });
  perto(pesos.dcs, 0.2); perto(pesos.rpa, 0.8);
  const esgotado = PrevisaoLogica.pesosPorPrever({ porArea, registadas: { dcs: 700, rpa: 500 }, tarefas: [] });
  perto(esgotado.dcs, 0.6);
});

test('o backlog sem horas vai para as áreas do orçamento e a soma continua a ser o projeto', () => {
  const tarefas = [{ inicio: '2027-01-01', fim: '2027-01-29', horasPorFazer: 100, horasPorEquipa: { dcs: 100 } }];
  const rec = PrevisaoLogica.reconhecimentoBacklog({ valorVendido: 100000, horasVendidas: 1000, horasRegistadas: 0, tarefas,
    prazo: { inicio: '2027-01-01', fim: '2027-02-26' }, hojeISO: '2027-01-01', meses });
  const partes = PrevisaoLogica.repartirPorEquipa({ rec, tarefas, equipaProjeto: 'rpa', hojeISO: '2027-01-01', meses, pesosSemHoras: { dev: 0.75, dcs: 0.25 } });
  assert.strictEqual(partes.rpa, undefined);
  perto(partes.dev.naoCalendarizado, rec.naoCalendarizado * 0.75);
  perto(partes.dcs.porReconhecer + partes.dev.porReconhecer, rec.porReconhecer);
  perto(soma(partes.dcs.porMes) + soma(partes.dev.porMes), soma(rec.porMes));
  const semPlano = PrevisaoLogica.repartirPorEquipa({ rec, tarefas: [], equipaProjeto: 'rpa', hojeISO: '2027-01-01', meses, pesosSemHoras: { dev: 1 } });
  assert.deepStrictEqual(Object.keys(semPlano), ['dev']);
});

test('faturas escaladas pela quota', () => {
  const f = PrevisaoLogica.faturacaoContratada({ faturas: [{ dataPrevista: '2027-01-31', valor: 1000, emitida: false }], hojeISO: '2027-01-01', meses });
  const meia = PrevisaoLogica.escalarFaturas(f, 0.25);
  perto(meia.total, 250); perto(meia.porMes['2027-01'], 250);
});

test('Acompanhamento: sem horas, a repartição segue o orçamento por área', () => {
  const c = AnaliseFinanceira.curvaProjeto({ valorVendido: 1000, horasVendidas: 100, equipaIdProjeto: 'rpa', horas: [],
    faturas: [{ dataPrevista: '2027-01-15', valor: 400 }], meses: ['2027-01'], quotas: { rpa: 0.25, dcs: 0.75 } });
  perto(c.porMes['2027-01'].porEquipa.dcs.planeado, 300);
});
