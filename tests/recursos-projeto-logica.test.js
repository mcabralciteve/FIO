// Vista "Recursos" do projeto — correr com: node --test tests/recursos-projeto-logica.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../js/recursos-projeto-logica.js');

const PESSOAS = [
  { id: 'a', nome: 'André', papel: 'Gestor', precoCusto: 20, precoVenda: 50 },
  { id: 'c', nome: 'Carlos', papel: 'Consultor', precoCusto: 10, precoVenda: 40 },
  { id: 'z', nome: 'Zita', papel: '', precoCusto: 0, precoVenda: 0 }
];
const T = (id, recursoId, planeado, registado, extra) => Object.assign({ id, nome: 'Tarefa ' + id, recursoId, planeado, registado, concluida: false }, extra || {});
const linha = (res, id) => res.linhas.find(l => l.recursoId === id);
const base = (extra) => Object.assign({
  projeto: { valorVendido: 24000, horasVendidas: 240, tipoProjeto: 'servicos', concluido: false, fechado: false },
  recursos: PESSOAS,
  orcamento: [{ recursoId: 'a', horas: 48 }, { recursoId: 'c', horas: 192 }],
  tarefas: [T('t1', 'a', 48, 20), T('t2', 'c', 192, 0)],
  registos: [{ pessoa: 'André', horas: 20 }]
}, extra || {});

test('horas por pessoa: orçamento, planeado, real, falta e previsão', () => {
  const r = R.calcular(base());
  const a = linha(r, 'a'), c = linha(r, 'c');
  assert.deepEqual([a.orcamento, a.planeado, a.real, a.falta, a.previsao], [48, 48, 20, 28, 48]);
  assert.deepEqual([c.orcamento, c.planeado, c.real, c.falta, c.previsao], [192, 192, 0, 192, 192]);
  assert.deepEqual([r.total.orcamento, r.total.planeado, r.total.real, r.total.falta, r.total.previsao], [240, 240, 20, 220, 240]);
  assert.deepEqual(r.alertasGerais, []);
  assert.deepEqual(a.alertas, []);
});

test('custo = horas × custo/hora; "a preço de tabela" = previsão × preço de venda', () => {
  const r = R.calcular(base());
  const a = linha(r, 'a'), c = linha(r, 'c');
  assert.equal(a.custoReal, 400);
  assert.equal(a.custoPrevisto, 960);
  assert.equal(c.custoPrevisto, 1920);
  assert.equal(a.tabela, 2400);
  assert.equal(r.total.custoPrevisto, 2880);
  assert.equal(r.total.tabela, 2400 + 7680);
});

test('proveito: o valor vendido repartido pelas horas; real só até ao que as horas reconhecem', () => {
  const r = R.calcular(base());
  assert.equal(r.euroHora, 100);
  // Previsão: 48 h e 192 h de 240 → 4 800 € e 19 200 €; somam o valor vendido.
  assert.equal(linha(r, 'a').proveitoPrevisto, 4800);
  assert.equal(linha(r, 'c').proveitoPrevisto, 19200);
  assert.equal(r.total.proveitoPrevisto, 24000);
  // Real: 20 h de 240 vendidas → 2 000 € reconhecidos, todos do André (é quem registou).
  assert.equal(r.reconhecido, 2000);
  assert.equal(linha(r, 'a').proveitoReal, 2000);
  assert.equal(linha(r, 'c').proveitoReal, 0);
  assert.equal(r.total.margem, 24000 - 2880);
  assert.equal(linha(r, 'a').margem, 4800 - 960);
  assert.equal(linha(r, 'a').margemPct, 0.8);
});

test('projeto concluído reconhece o valor todo, mesmo com poucas horas', () => {
  const r = R.calcular(base({ projeto: { valorVendido: 24000, horasVendidas: 240, tipoProjeto: 'servicos', concluido: true, fechado: true } }));
  assert.equal(r.reconhecido, 24000);
  assert.equal(r.total.proveitoReal, 24000);
  // Fechado: nada por fazer, a previsão é o que se registou.
  assert.equal(r.total.falta, 0);
  assert.equal(r.total.previsao, 20);
});

test('sem valor ou sem horas vendidas não há proveito nem margem', () => {
  const r = R.calcular(base({ projeto: { valorVendido: 0, horasVendidas: 240, tipoProjeto: 'servicos' } }));
  assert.equal(r.temValor, false);
  assert.equal(r.total.proveitoPrevisto, null);
  assert.equal(linha(r, 'a').margem, null);
  assert.equal(linha(r, 'a').custoPrevisto, 960);
});

test('tarefa concluída não deixa horas em falta, mesmo com menos registadas do que planeado', () => {
  const r = R.calcular(base({ tarefas: [T('t1', 'a', 48, 20, { concluida: true })], orcamento: null }));
  assert.equal(linha(r, 'a').falta, 0);
  assert.equal(linha(r, 'a').previsao, 20);
});

test('horas registadas a mais numa tarefa não dão falta negativa', () => {
  const r = R.calcular(base({ tarefas: [T('t1', 'a', 10, 14)], registos: [{ pessoa: 'André', horas: 14 }], orcamento: null }));
  assert.equal(linha(r, 'a').falta, 0);
  assert.equal(linha(r, 'a').previsao, 14);
  assert.ok(linha(r, 'a').alertas.some(x => /acima do planeado/.test(x)));
});

test('avisos: planeado acima do orçamento, fora do orçamento, orçamentado sem tarefas', () => {
  const r = R.calcular(base({
    orcamento: [{ recursoId: 'a', horas: 40 }, { recursoId: 'z', horas: 10 }],
    tarefas: [T('t1', 'a', 48, 0), T('t2', 'c', 20, 0)], registos: []
  }));
  assert.ok(linha(r, 'a').alertas.some(x => x.includes('8 h acima do orçamento')));
  assert.ok(linha(r, 'c').alertas.some(x => /Não está no orçamento/.test(x)));
  assert.ok(linha(r, 'z').alertas.some(x => /orçamento mas não tem tarefas/.test(x)));
  assert.ok(r.alertasGerais.some(x => /Gantt planeia 68 h e o orçamento tem 50 h/.test(x)));
});

test('sem orçamento: não há avisos de orçamento e o total não existe; compara com as horas vendidas', () => {
  const r = R.calcular(base({ orcamento: null, tarefas: [T('t1', 'a', 300, 0)], registos: [] }));
  assert.equal(r.temOrcamento, false);
  assert.equal(r.total.orcamento, null);
  assert.equal(linha(r, 'a').orcamento, null);
  assert.deepEqual(linha(r, 'a').alertas, []);
  assert.ok(r.alertasGerais.some(x => /passa as horas vendidas/.test(x)));
});

test('horas do orçamento sem pessoa entram no total e geram aviso', () => {
  const r = R.calcular(base({ orcamento: [{ recursoId: 'a', horas: 48 }, { recursoId: null, horas: 30 }] }));
  assert.equal(r.total.orcamento, 78);
  assert.ok(r.alertasGerais.some(x => /30 h do orçamento não têm pessoa/.test(x)));
});

test('registos de quem não está na lista aparecem numa linha à parte, sem custo', () => {
  const r = R.calcular(base({ registos: [{ pessoa: 'André', horas: 20 }, { pessoa: 'Fulano', horas: 5 }] }));
  const sem = r.linhas.find(l => l.recursoId === null);
  assert.equal(sem.real, 5);
  assert.equal(sem.custoReal, 0);
  assert.equal(r.total.real, 25);
});

test('pessoa sem custo/hora é assinalada e fica com custo zero', () => {
  const r = R.calcular(base({ tarefas: [T('t3', 'z', 16, 0)], orcamento: null, registos: [] }));
  assert.equal(linha(r, 'z').custoPrevisto, 0);
  assert.equal(linha(r, 'z').semCusto, true);
  assert.ok(linha(r, 'z').alertas.some(x => /Sem custo\/hora/.test(x)));
});

test('detalhe por tarefa e registos sem tarefa associada', () => {
  const r = R.calcular(base({ tarefas: [T('t1', 'a', 48, 12)], registos: [{ pessoa: 'André', horas: 20 }], orcamento: null }));
  const a = linha(r, 'a');
  assert.equal(a.tarefas.length, 1);
  assert.deepEqual([a.tarefas[0].planeado, a.tarefas[0].registado, a.tarefas[0].falta], [48, 12, 36]);
  assert.equal(a.semTarefa, 8);
});

test('I&D: sem preço de tabela, proveito repartido pelo custo das horas e ocupação nas horas reais', () => {
  const r = R.calcular(base({
    projeto: { valorVendido: 30000, horasVendidas: 300, tipoProjeto: 'id', ocupacao: 0.5 },
    orcamento: null, tarefas: [T('t1', 'a', 100, 0), T('t2', 'c', 100, 0)], registos: [{ pessoa: 'André', horas: 30 }, { pessoa: 'Carlos', horas: 30 }]
  }));
  assert.equal(r.ehID, true);
  assert.equal(r.total.tabela, null);
  assert.equal(linha(r, 'a').tabela, null);
  // 60 h reais ÷ 0,5 = 120 h equivalentes de 300 → 40% de 30 000 = 12 000 €, repartidos 20:10 pelo custo.
  assert.equal(r.reconhecido, 12000);
  assert.equal(linha(r, 'a').proveitoReal, 8000);
  assert.equal(linha(r, 'c').proveitoReal, 4000);
  // Previsão (100 h cada): 2 000 € contra 1 000 € de custo → 20 000 € e 10 000 €.
  assert.equal(linha(r, 'a').proveitoPrevisto, 20000);
  assert.equal(linha(r, 'c').proveitoPrevisto, 10000);
});

test('ordem: mais horas previstas primeiro; sem dados devolve linhas vazias sem rebentar', () => {
  const r = R.calcular(base());
  assert.deepEqual(r.linhas.map(l => l.nome), ['Carlos', 'André']);
  const v = R.calcular({ projeto: {}, recursos: [], orcamento: null, tarefas: [], registos: [] });
  assert.deepEqual(v.linhas, []);
  assert.equal(v.total.previsao, 0);
  assert.equal(v.temValor, false);
});

// ---------- Por mês ----------
test('registos por pessoa e mês; quem não está na lista fica na chave vazia', () => {
  const r = R.reaisPorMes([
    { pessoa: 'André', data: '2026-11-30', horas: 3 }, { pessoa: 'André', data: '2026-12-02', horas: 4 }, { pessoa: 'André', data: '2026-12-09', horas: 2 },
    { pessoa: 'Fulano', data: '2026-12-02', horas: 5 }, { pessoa: 'André', data: '', horas: 9 }, { pessoa: 'André', data: '2026-12-03', horas: 0 }
  ], PESSOAS);
  assert.deepEqual(r.a, { '2026-11': 3, '2026-12': 6 });
  assert.deepEqual(r[''], { '2026-12': 5 });
});

test('meses entre duas datas, atravessando o ano', () => {
  assert.deepEqual(R.mesesEntre('2026-11', '2027-02'), ['2026-11', '2026-12', '2027-01', '2027-02']);
  assert.deepEqual(R.mesesEntre('2026-12', '2026-12'), ['2026-12']);
});

test('por mês: cada pessoa soma a sua previsão final; custo e proveito por mês; meses sem horas no meio aparecem', () => {
  const res = R.calcular(base());
  const m = R.porMes(res,
    { a: { '2026-11': 8, '2026-12': 12 } },
    { a: { '2026-12': 8, '2027-02': 20 }, c: { '2027-01': 100, '2027-02': 92 } });
  assert.deepEqual(m.meses, ['2026-11', '2026-12', '2027-01', '2027-02']);
  const a = m.linhas.find(l => l.recursoId === 'a'), c = m.linhas.find(l => l.recursoId === 'c');
  assert.equal(a.total.horas, 48);                       // 20 reais + 28 previstas = a previsão final da fase 1
  assert.equal(a.celulas['2026-12'].horas, 20);
  assert.deepEqual([a.celulas['2026-12'].real, a.celulas['2026-12'].futuro], [12, 8]);
  assert.equal(a.celulas['2027-01'].horas, 0);           // mês no meio sem horas
  assert.equal(a.total.custo, 960);                      // 48 h × 20 €/h
  assert.equal(c.total.horas, 192);
  assert.equal(c.total.custo, 1920);
  // O proveito previsto de cada pessoa reparte-se pelos meses: a soma dos meses é o valor da linha.
  assert.equal(a.total.proveito, linha(res, 'a').proveitoPrevisto);
  assert.equal(c.celulas['2027-01'].proveito, 10000);    // 100/192 de 19 200 €
  assert.equal(m.total.total.horas, 240);
  assert.equal(m.total.total.proveito, 24000);
  assert.equal(m.total.celulas['2026-12'].horas, 20);
  assert.equal(a.celulas['2026-12'].margem, a.celulas['2026-12'].proveito - a.celulas['2026-12'].custo);
});

test('por mês sem valor vendido: custo e horas, proveito e margem nulos', () => {
  const res = R.calcular(base({ projeto: { valorVendido: 0, horasVendidas: 240, tipoProjeto: 'servicos' } }));
  const m = R.porMes(res, { a: { '2026-12': 10 } }, {});
  assert.equal(m.temValor, false);
  assert.equal(m.linhas.find(l => l.recursoId === 'a').celulas['2026-12'].proveito, null);
  assert.equal(m.total.total.proveito, null);
  assert.equal(m.total.celulas['2026-12'].horas, 10);
});

test('por mês sem nenhuma hora: sem meses e sem rebentar', () => {
  const m = R.porMes(R.calcular({ projeto: {}, recursos: [], orcamento: null, tarefas: [], registos: [] }), {}, {});
  assert.deepEqual(m.meses, []);
  assert.deepEqual(m.linhas, []);
});

test('por mês: registos de quem não está na lista entram no total, sem custo', () => {
  const res = R.calcular(base({ registos: [{ pessoa: 'André', horas: 20 }, { pessoa: 'Fulano', horas: 5 }] }));
  const m = R.porMes(res, { a: { '2026-12': 20 }, '': { '2026-12': 5 } }, {});
  const sem = m.linhas.find(l => l.recursoId === null);
  assert.equal(sem.celulas['2026-12'].horas, 5);
  assert.equal(sem.celulas['2026-12'].custo, 0);
});

// ---------- Portefólio ----------
const EQUIPAS = [{ id: 'e1', nome: 'Equipa A' }, { id: 'e2', nome: 'Equipa B' }];
const PESSOAS_EQ = [{ id: 'a', equipaId: 'e1' }, { id: 'c', equipaId: 'e2' }, { id: 'z', equipaId: null }];
const projeto = (id, nome, extra, reais, futuros) => {
  const res = R.calcular(Object.assign(base(), extra || {}));
  return { id, nome, estado: 'Em curso', res, mes: R.porMes(res, reais || {}, futuros || {}) };
};
const P1 = () => projeto('p1', 'Projeto 1', {}, { a: { '2026-12': 20 } }, { a: { '2026-12': 8, '2027-01': 20 }, c: { '2027-01': 192 } });
const P2 = () => projeto('p2', 'Projeto 2', {
  projeto: { valorVendido: 10000, horasVendidas: 100, tipoProjeto: 'servicos' }, orcamento: null,
  tarefas: [T('t1', 'a', 30, 0)], registos: []
}, {}, { a: { '2027-01': 30 } });
const agr = (projetos, agrupar) => R.agregar(projetos, { agrupar, recursos: PESSOAS_EQ, equipas: EQUIPAS });

test('portefólio por pessoa: a mesma pessoa em dois projetos soma, com o detalhe por projeto', () => {
  const r = agr([P1(), P2()], 'pessoa');
  const a = r.grupos.find(g => g.chave === 'a');
  assert.equal(a.total.previsao, 48 + 30);
  assert.equal(a.total.planeado, 48 + 30);
  assert.equal(a.total.custoPrevisto, 960 + 600);
  assert.deepEqual(a.projetos.map(p => p.id), ['p1', 'p2']);   // o que tem mais horas primeiro
  assert.equal(a.projetos[1].total.previsao, 30);
  assert.equal(r.total.total.previsao, 240 + 30 + 3 - 3 + 0);   // 240 do projeto 1 (+3 registadas por quem não está na lista: 0 aqui) + 30
  assert.equal(r.nProjetos, 2);
});

test('portefólio por equipa: junta as pessoas da equipa; sem equipa e sem pessoa à parte', () => {
  const p = projeto('p1', 'Projeto 1', { tarefas: [T('t1', 'a', 48, 0), T('t2', 'c', 192, 0), T('t3', 'z', 16, 0)], registos: [{ pessoa: 'Fulano', horas: 3 }] });
  const r = agr([p], 'equipa');
  assert.deepEqual(r.grupos.map(g => g.nome), ['Equipa B', 'Equipa A', 'Sem equipa', 'Registos sem pessoa na lista']);
  assert.equal(r.grupos.find(g => g.chave === 'e1').total.previsao, 48);
  assert.equal(r.grupos.find(g => g.chave === 'e1').pessoas, 1);
  assert.equal(r.grupos[3].total.real, 3);   // o grupo "sem pessoa" fica sempre no fim
});

test('portefólio: o proveito só conta projetos com valor; margem % sobre esse proveito', () => {
  const semValor = projeto('p3', 'Sem valor', { projeto: { valorVendido: 0, horasVendidas: 0, tipoProjeto: 'servicos' }, orcamento: null, tarefas: [T('t1', 'a', 10, 0)], registos: [] });
  const r = agr([P2(), semValor], 'pessoa');
  const a = r.grupos.find(g => g.chave === 'a');
  assert.equal(r.projetosSemValor, 1);
  assert.equal(a.total.custoPrevisto, 600 + 200);          // o custo do projeto sem valor conta
  assert.equal(a.total.proveitoPrevisto, 10000);           // o proveito só o do projeto com valor
  assert.equal(a.total.margem, 10000 - 600);
  assert.equal(a.total.margemPct, 0.94);
});

test('portefólio sem nenhum projeto com valor: proveito e margem nulos', () => {
  const semValor = projeto('p3', 'Sem valor', { projeto: { valorVendido: 0, horasVendidas: 0 }, orcamento: null, tarefas: [T('t1', 'a', 10, 0)], registos: [] });
  const r = agr([semValor], 'pessoa');
  assert.equal(r.temValor, false);
  assert.equal(r.total.total.proveitoPrevisto, null);
  assert.equal(r.grupos[0].total.margemPct, null);
});

test('portefólio por mês: meses de todos os projetos, somados por grupo e no total', () => {
  const r = agr([P1(), P2()], 'pessoa');
  assert.deepEqual(r.meses, ['2026-12', '2027-01']);
  const a = r.grupos.find(g => g.chave === 'a');
  assert.equal(a.celulas['2026-12'].horas, 28);
  assert.equal(a.celulas['2027-01'].horas, 20 + 30);
  assert.equal(a.projetos.find(p => p.id === 'p2').celulas['2027-01'].horas, 30);
  assert.equal(r.total.celulas['2027-01'].horas, 20 + 30 + 192);
  assert.equal(r.total.celulas['2026-12'].horas, 28);
  // A soma dos meses de um grupo é a sua previsão final.
  assert.equal(a.celulas['2026-12'].horas + a.celulas['2027-01'].horas, a.total.previsao);
});

test('portefólio vazio', () => {
  const r = agr([], 'pessoa');
  assert.deepEqual(r.grupos, []);
  assert.deepEqual(r.meses, []);
  assert.equal(r.total.total.previsao, 0);
});

test('I&D com ocupação prevista: só essa fração das horas planeadas custa tempo; sem ela o projeto parecia dar prejuízo', () => {
  // 1000 h planeadas a 20 €/h = 20 000 € de custo nominal para um valor de 17 000 €; com 75% de ocupação o custo é 15 000 €.
  const id = (oc) => ({
    projeto: { valorVendido: 17000, horasVendidas: 1000, tipoProjeto: 'id', ocupacao: oc, concluido: false, fechado: false },
    recursos: PESSOAS, orcamento: [{ recursoId: 'a', horas: 1000 }], tarefas: [T('t1', 'a', 1000, 0)], registos: []
  });
  const sem = linha(R.calcular(id(undefined)), 'a'), com = R.calcular(id(0.75)), a = linha(com, 'a');
  assert.equal(sem.previsao, 1000); assert.equal(sem.margem, -3000);          // sem ocupação: 17 000 − 20 000
  assert.equal(a.planeado, 1000);                                              // o planeado continua o do Gantt
  assert.equal(a.falta, 750); assert.equal(a.previsao, 750);
  assert.equal(a.custoPrevisto, 15000); assert.equal(a.proveitoPrevisto, 17000); assert.equal(a.margem, 2000);
  assert.deepEqual(com.alertasGerais, []);                                      // 750 h ÷ 0,75 = 1000 h do orçamento: dentro dele
  assert.equal(com.ocupacao, 0.75);
});

test('I&D com ocupação: horas registadas contam como 1/ocupação horas do orçamento', () => {
  const r = R.calcular({
    projeto: { valorVendido: 17000, horasVendidas: 1000, tipoProjeto: 'id', ocupacao: 0.75, concluido: false, fechado: false },
    recursos: PESSOAS, orcamento: [{ recursoId: 'a', horas: 1000 }], tarefas: [T('t1', 'a', 1000, 300)], registos: [{ pessoa: 'André', horas: 300 }]
  });
  const a = linha(r, 'a');
  assert.equal(a.falta, 450); assert.equal(a.previsao, 750);                    // 1000 × 0,75 − 300
  assert.equal(a.proveitoReal, 17000 * 300 / 0.75 / 1000);                      // 300 h reais = 400 h de orçamento
});

test('previsão acima do orçamento com ocupação gera aviso na escala do orçamento', () => {
  const r = R.calcular({
    projeto: { valorVendido: 17000, horasVendidas: 1000, tipoProjeto: 'id', ocupacao: 0.75, concluido: false, fechado: false },
    recursos: PESSOAS, orcamento: [{ recursoId: 'a', horas: 800 }], tarefas: [T('t1', 'a', 800, 0)], registos: []
  });
  assert.deepEqual(r.alertasGerais, []);                                        // 800 × 0,75 = 600 h → 800 h do orçamento: certo
  // 900 h registadas (= 1200 h do orçamento) para 800 orçadas: o planeado (800) cabe, a previsão não
  const r2 = R.calcular({
    projeto: { valorVendido: 17000, horasVendidas: 1000, tipoProjeto: 'id', ocupacao: 0.75, concluido: false, fechado: false },
    recursos: PESSOAS, orcamento: [{ recursoId: 'a', horas: 800 }], tarefas: [T('t1', 'a', 800, 900)], registos: [{ pessoa: 'André', horas: 900 }]
  });
  assert.ok(linha(r2, 'a').alertas.some(x => /Previsão 400 h acima do orçamento/.test(x)));
});
