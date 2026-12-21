// Motor da Academia (js/orcamento-academia.js) contra os resultados do calcAction do HTML original (tests/orcamento-academia.golden.json),
// mais a integração das ações no orçamento (js/orcamento-logica.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../js/orcamento-academia.js');
const O = require('../js/orcamento-logica.js');
const G = require('./orcamento-academia.golden.json');

const ctx = { matriz: G.matriz, parametros: G.parametros };
const perto = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} ≠ ${b}`);
const ESTADO = { 'Viável': 'viavel', 'Rever': 'rever', 'Crítica': 'critica', '—': '' };

test('o motor dá os mesmos resultados do HTML original em 40 ações variadas', () => {
  G.casos.forEach((c, i) => {
    const r = A.calcAcao(c.entrada, ctx), e = c.esperado;
    assert.equal(r.finalCents, e.finalCents, `ação ${i}: preço final em cêntimos`);
    ['cost', 'direct', 'generalCosts', 'marginEuro', 'minimum', 'recommended', 'premium', 'monitorAmount', 'trainerCost', 'travelCost'].forEach(k => perto(r[k], e[k], `ação ${i} ${k}`));
    assert.equal(r.estado, ESTADO[e.status], `ação ${i}: estado`);
  });
});

test('as rubricas repartem o preço final ao cêntimo', () => {
  G.casos.forEach((c, i) => {
    const r = A.calcAcao(c.entrada, ctx);
    assert.equal(A.RUBRICAS.reduce((s, k) => s + r.rubricas[k], 0), r.finalCents, `ação ${i}`);
    A.RUBRICAS.forEach(k => assert.ok(r.rubricas[k] >= 0, `ação ${i} ${k} negativa`));
  });
});

test('monitoria, sala, deslocação e conteúdos vão para as rubricas pedidas', () => {
  const a = Object.assign(A.acaoNova(), { trainer: 'Formador interno — Gestor', trainerHours: 10, monitorRate: 80, room: 'Sala Teórica', roomHours: 10, travel: 'Sim', km: 100, contentPackage: 'Standard', contentQty: 1, material: 'Material pedagógico — Standard', trainees: 10, hours: 10 });
  const r = A.calcAcao(a, ctx);
  assert.ok(r.rubricas.formacao >= 80000, 'a monitoria inteira fica em Formação');
  assert.ok(r.rubricas.deslocacoes > 0 && r.rubricas.produtos > 0 && r.rubricas.consumiveis > 0);
  assert.equal(r.rubricas.consultoria, 0);
});

test('sem custos, o preço é zero e o estado vazio; sem margem possível não rebenta', () => {
  const r = A.calcAcao(A.acaoNova(), ctx);
  assert.equal(r.finalCents, 0); assert.equal(r.estado, '');
  assert.equal(r.rubricas.formacao, 0);
});

test('preço manual abaixo da monitoria é ignorado; acima é usado', () => {
  const base = Object.assign(A.acaoNova(), { trainer: 'Formador externo standard', trainerHours: 10, monitorRate: 100 });
  assert.equal(A.calcAcao(Object.assign({}, base, { manualFinalPrice: 500 }), ctx).manualTooLow, true);
  assert.notEqual(A.calcAcao(Object.assign({}, base, { manualFinalPrice: 500 }), ctx).finalCents, 50000);
  assert.equal(A.calcAcao(Object.assign({}, base, { manualFinalPrice: 5000 }), ctx).finalCents, 500000);
});

test('o custo interno do formador não altera o preço, só o custo e a margem', () => {
  const base = Object.assign(A.acaoNova(), { trainer: 'Formador interno — Gestor', trainerHours: 10, monitorRate: 90, room: 'Sala Teórica', roomHours: 10 });
  const x = A.calcAcao(base, ctx), y = A.calcAcao(Object.assign({}, base, { custoInternoFormador: 10 }), ctx);
  assert.equal(x.finalCents, y.finalCents);
  assert.ok(y.cost < x.cost && y.marginEuro > x.marginEuro);
  assert.equal(A.calcAcao(Object.assign({}, base, { custoInternoFormador: 0 }), ctx).trainerCost, 0, '0 é um custo válido');
});

test('imputação por departamento: as partes somam a base, com o resto por imputar', () => {
  const a = Object.assign(A.acaoNova(), { trainer: 'Formador interno — Gestor', trainerHours: 7, monitorRate: 33.33, travel: 'Sim', km: 50 });
  a.imputacao = { monitoria: [{ equipa_id: 'dcs', shareBp: 3333 }, { equipa_id: 'dev', shareBp: 3333 }], travel: [{ equipa_id: 'dcs', shareBp: 10000 }] };
  const c = A.calcAcao(a, ctx), im = A.imputacoes(a, c);
  const soma = t => im.filter(x => x.tipo === t).reduce((s, x) => s + x.cents, 0);
  assert.equal(soma('monitoria'), A.cents(c.monitorBase));
  assert.equal(soma('travel'), A.cents(c.travelCost + c.extraTravelCost));
  assert.ok(im.some(x => x.tipo === 'monitoria' && x.equipa_id === ''), 'sobra por imputar');
  assert.ok(!im.some(x => x.tipo === 'travel' && x.equipa_id === ''));
});

test('atualizar copia o resultado para a ação (snapshot) e lê-se de dados.calc', () => {
  const l = { seccao: 'acao', descricao: 'Excel', dados: Object.assign(A.acaoNova(), { trainer: 'Formador interno — Gestor', trainerHours: 8, hours: 8, coordination: 'Sim' }) };
  const s = A.atualizar(l, ctx);
  assert.equal(l.dados.calc, s);
  assert.ok(s.final > 0 && s.horas === 8 + 0.8);
  assert.equal(Math.round(Object.values(s.rubricas).reduce((x, y) => x + y, 0) * 100), Math.round(s.final * 100));
});

// ---- integração no orçamento ----
test('a Academia é um tipo de orçamento à parte: só mostra ações; os serviços não mostram a secção de ações', () => {
  const sec = o => O.seccoesDe(o).map(s => s.k);
  assert.deepEqual(sec({ modelo: 'academia', areas: [] }), ['acao']);
  assert.deepEqual(sec({ modelo: 'servicos', areas: [] }), ['consultoria', 'formacao', 'deslocacao', 'consumivel', 'produto']);
  assert.ok(sec({ areas: [{ linhas: [{ seccao: 'acao' }] }] }).includes('acao'), 'ações já existentes não ficam escondidas');
  assert.ok(O.verificar({ modelo: 'academia', areas: [{ nome: 'A', linhas: [] }] }).erros.some(e => /ação de formação/.test(e)));
});

const acao = (desc, extra) => { const l = { id: desc, seccao: 'acao', descricao: desc, dados: Object.assign(A.acaoNova(), { trainer: 'Formador interno — Gestor', trainerHours: 10, hours: 10, trainees: 12, monitorRate: 90, room: 'Sala Teórica', roomHours: 10, travel: 'Sim', km: 80 }, extra) }; A.atualizar(l, ctx); return l; };
const orc = linhas => ({ id: 'o', versao: 1, estado: 'rascunho', aluguer_saida: 45, custo_km: 0.16, areas: [{ id: 'a1', nome: 'Academia', custos_especificos: 0, linhas }] });

test('o preço da área e do orçamento é o das ações; as rubricas da vista do cliente somam o total', () => {
  const l1 = acao('Turma 1'), l2 = acao('Turma 2', { trainees: 20 });
  const o = orc([l1, l2]), c = O.calcOrcamento(o), pc = O.propostaCliente(o);
  perto(c.total, l1.dados.calc.final + l2.dados.calc.final, 'total');
  perto(pc.total, O.arred(c.total), 'cliente = total');
  perto(c.margem, l1.dados.calc.margem + l2.dados.calc.margem, 'margem');
  assert.deepEqual(pc.escopo.formacao, ['Turma 1', 'Turma 2']);
});

test('uma ação junta-se a linhas do modelo normal e aos custos específicos sem perder cêntimos', () => {
  const cons = { id: 'c', seccao: 'consultoria', descricao: 'Diagnóstico', dados: { horas: 10, valor_hora: 60, custo_hora: 30 } };
  const o = orc([cons, acao('Turma')]); o.areas[0].custos_especificos = 100;
  const c = O.calcOrcamento(o), pc = O.propostaCliente(o);
  perto(c.total, 600 + o.areas[0].linhas[1].dados.calc.final + 100, 'total');
  perto(pc.total, O.arred(c.total), 'cliente');
});

test('horas do orçamento e avisos das ações', () => {
  const l = acao('Turma', { coordination: 'Sim' });
  assert.equal(O.horasOrcamento(orc([l])), l.dados.calc.horas);
  const crit = acao('Barata', { monitorRate: 1, manualFinalPrice: 0, discount: 0 });
  crit.dados.calc.estado = 'critica'; crit.dados.calc.margemPct = 0.05;
  assert.ok(O.verificar(orc([crit])).avisos.some(x => /margem abaixo do mínimo/.test(x)));
  const vazia = { id: 'v', seccao: 'acao', descricao: 'Vazia', dados: A.acaoNova() }; A.atualizar(vazia, ctx);
  assert.ok(O.verificar(orc([vazia])).avisos.some(x => /sem preço/.test(x)));
});

test('duplicar copia as ações por inteiro (extras e cálculo não ficam partilhados)', () => {
  const l = acao('Turma', { extras: [{ code: 'DSLC_EST_DIA', qty: 1, override: 0 }] }); A.atualizar(l, ctx);
  const o = orc([l]), c = O.duplicar(o, (() => { let n = 0; return () => 'n' + (++n); })(), 2);
  c.areas[0].linhas[0].dados.extras[0].qty = 5; c.areas[0].linhas[0].dados.calc.final = 1;
  assert.equal(l.dados.extras[0].qty, 1); assert.notEqual(l.dados.calc.final, 1);
});

test('imputação por departamento: soma por equipa em várias ações, com o resto por imputar', () => {
  const imp = { monitoria: [{ equipa_id: 'dcs', shareBp: 6000 }, { equipa_id: 'dev', shareBp: 2000 }], travel: [{ equipa_id: 'dcs', shareBp: 10000 }] };
  const l1 = acao('Turma 1', { imputacao: imp }), l2 = acao('Turma 2', { imputacao: { monitoria: [{ equipa_id: 'dev', shareBp: 10000 }], travel: [] } });
  const r = O.imputacaoPorDepartamento(orc([l1, l2]));
  const dcs = r.departamentos.find(d => d.equipaId === 'dcs'), dev = r.departamentos.find(d => d.equipaId === 'dev');
  const base = l1.dados.calc.monitoriaBase, desl = l1.dados.calc.deslocacoes;
  perto(dcs.monitoria, Math.round(base * 0.6 * 100) / 100, 'monitoria dcs'); perto(dcs.travel, desl, 'deslocações dcs');
  perto(dev.monitoria, Math.round(base * 0.2 * 100) / 100 + l2.dados.calc.monitoriaBase, 'monitoria dev');
  perto(r.porImputar.monitoria, Math.round(base * 0.2 * 100) / 100, 'por imputar');
  perto(r.porImputar.travel, l2.dados.calc.deslocacoes, 'deslocações da 2.ª ação por imputar');
  perto(r.total, base + desl + l2.dados.calc.monitoriaBase + l2.dados.calc.deslocacoes, 'total = tudo o que há para imputar');
  assert.equal(O.imputacaoPorDepartamento(orc([{ id: 'c', seccao: 'consultoria', dados: { horas: 1, valor_hora: 1 } }])).total, 0);
});

test('classeEstado só deixa passar os estados conhecidos (o valor vem de dados.calc gravado e vai para o HTML)', () => {
  assert.equal(A.classeEstado('viavel'), 'viavel');
  assert.equal(A.classeEstado('rever'), 'rever');
  assert.equal(A.classeEstado('critica'), 'critica');
  assert.equal(A.classeEstado(''), 'nd');
  assert.equal(A.classeEstado(undefined), 'nd');
  assert.equal(A.classeEstado('x"><img src=x onerror=alert(1)>'), 'nd');
  assert.equal(A.classeEstado('constructor'), 'nd');
});

test('rotuloEstado ignora chaves herdadas e valores desconhecidos', () => {
  assert.equal(A.rotuloEstado('viavel'), 'Viável');
  assert.equal(A.rotuloEstado('constructor'), '—');
  assert.equal(A.rotuloEstado('<b>'), '—');
});
