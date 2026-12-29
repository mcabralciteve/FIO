// Custo por hora ao longo do tempo: node --test tests/custos-logica.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/custos-logica.js');
const P = require('../js/previsao-logica.js');
const R = require('../js/recursos-projeto-logica.js');
const F = require('../js/analise-financeira.js');
const O = require('../js/orc-perfis-logica.js');
const pessoa = x => Object.assign({ id: 'a', nome: 'A', equipaId: 'e1', precoCusto: 20, custosAntes: [] }, x);

test('mudar o custo: os meses anteriores ficam com o que tinham', () => {
  const p = pessoa();
  assert.equal(C.mudar(p, 30, { mes: '2026-12' }), true);
  assert.deepEqual(p.custosAntes, [{ ate: '2026-12-01', custo: 20 }]);
  assert.deepEqual(['2026-01', '2026-11-30', '2026-12', '2027-05-02', ''].map(m => C.noMes(p, m)), [20, 20, 30, 30, 30]);
  C.mudar(p, 40, { mes: '2027-03' });
  assert.deepEqual(['2026-11', '2026-12', '2027-02', '2027-03'].map(m => C.noMes(p, m)), [20, 30, 30, 40]);
  assert.equal(C.descrever(p), '20 €/h até 11/2026, 30 €/h até 02/2027');
  assert.equal(C.mudar(p, 40, { mes: '2027-05' }), false);
});

test('corrigir no mesmo mês, ou com um mês anterior, não perde o custo de antes', () => {
  const p = pessoa();
  C.mudar(p, 300, { mes: '2026-12' }); C.mudar(p, 30, { mes: '2026-12' });
  assert.deepEqual(p.custosAntes, [{ ate: '2026-12-01', custo: 20 }]);
  C.mudar(p, 35, { mes: '2026-10' });
  assert.deepEqual([p.custosAntes, p.precoCusto], [[{ ate: '2026-10-01', custo: 20 }], 35]);
  C.mudar(p, 20, { mes: '2026-10' });
  assert.deepEqual([p.custosAntes, p.precoCusto], [[], 20]);   // voltou ao que era: sem histórico
});

test('quem está a 0: por omissão o passado continua a 0; só com a opção passa a ter custo', () => {
  const a = pessoa({ precoCusto: 0 }), b = pessoa({ precoCusto: 0 }), c = pessoa();
  C.mudar(a, 30, { mes: '2026-12' });
  [b, c].forEach(p => C.mudar(p, 30, { mes: '2026-12', sempreSeZero: true }));
  assert.deepEqual([a, b, c].map(p => C.noMes(p, '2026-06')), [0, 30, 20]);
});

test('diferenças para gravar: só o que mudou; desfazer apaga; custo oculto e pessoa eliminada não contam', () => {
  const h = [{ ate: '2026-12-01', custo: 20 }];
  assert.deepEqual(C.diferencas([pessoa()], [pessoa({ custosAntes: h })]), { gravar: [{ recurso_id: 'a', ate: '2026-12-01', preco_custo: 20 }], apagar: [] });
  assert.deepEqual(C.diferencas([pessoa({ custosAntes: h })], [pessoa()]), { gravar: [], apagar: [{ recurso_id: 'a', ate: '2026-12-01' }] });
  assert.deepEqual(C.diferencas([pessoa({ custosAntes: h })], [pessoa({ custosAntes: h })]), { gravar: [], apagar: [] });
  assert.deepEqual(C.diferencas([pessoa({ custosAntes: h })], []), { gravar: [], apagar: [] });
  assert.deepEqual(C.diferencas(null, [pessoa({ custosAntes: h, custoOculto: true })]), { gravar: [], apagar: [] });
});

// O essencial: o mesmo cálculo antes e depois de uma mudança de preço do perfil dá o mesmo nos meses passados.
const equipa = () => [pessoa({ perfilOrcamentoId: 'p' }), pessoa({ id: 'b', nome: 'B', equipaId: 'e2', precoCusto: 40 }), pessoa({ id: 'c', nome: 'C', equipaId: 'e2', precoCusto: 0, perfilOrcamentoId: 'p' })];
const subir = rs => { O.alinhar([{ id: 'p', precoCusto: 50, precoVenda: 90 }], rs, { mes: '2026-12' }); return rs; };

test('Previsão: o custo da equipa dos meses passados não muda', () => {
  const calc = rs => P.custoEquipa({ pessoas: rs, meses: ['2026-10', '2026-11', '2026-12'], hojeISO: '2026-12-29', feriados: new Set(), horasDia: 8, desdeISO: '' }).porMes;
  const a = calc(equipa()), d = calc(subir(equipa()));
  assert.deepEqual([d['2026-10'], d['2026-11']], [a['2026-10'], a['2026-11']]);
  assert.equal(d['2026-12'], 23 * 8 * (50 + 40 + 50));
});

test('I&D: o peso de uma hora passada, e a quota de cada área, não mudam', () => {
  const p = { tipoProjeto: 'id' }, rs = equipa(), a = P.pesoDaHora(p, rs), casos = f => [f('e1', rs[0], '2026-11-05'), f('e2', rs[2], '2026-11-05'), f('e1', null, '2026-11'), f('e9', null, '2026-11')];
  const antes = casos(a), quota = P.quotas(P.ponderar({ e1: 10, e2: 10 }, a, '2026-11'));
  subir(rs);
  const d = P.pesoDaHora(p, rs);
  assert.deepEqual(casos(d), antes);
  assert.deepEqual(P.quotas(P.ponderar({ e1: 10, e2: 10 }, d, '2026-11')), quota);
  assert.equal(d('e1', rs[0], '2026-12-02'), 50);
  assert.equal(d('e1', rs[0]), 50);
  // Mês em que ninguém tinha custo: as horas pesam todas o mesmo (nunca NaN).
  const z = [pessoa({ precoCusto: 0 }), pessoa({ id: 'b', equipaId: 'e2', precoCusto: 0 })];
  C.mudar(z[0], 30, { mes: '2026-12' }); C.mudar(z[1], 60, { mes: '2026-12' });
  const w = P.pesoDaHora(p, z);
  assert.equal(w('e1', z[0], '2026-11'), w('e2', z[1], '2026-11'));
});

test('quotas por mês: o realizado e o Acompanhamento aceitam uma função do mês', () => {
  const quotas = m => (m < '2026-12' ? { e1: 1 } : { e2: 1 });
  const r = P.realizadoDoProjeto({ valorVendido: 100, horasVendidas: 10, equipaProjeto: 'e1', horas: [], faturas: [], dataConclusao: '2026-11-10', hojeISO: '2026-12-29', meses: ['2026-11', '2026-12'], quotas });
  assert.deepEqual(r.recPorEquipa, { e1: { '2026-11': 100, '2026-12': 0 } });
  const c = F.curvaProjeto({ valorVendido: 100, horasVendidas: 10, horas: [], faturas: [], meses: ['2026-11', '2026-12'], dataConclusao: '2026-11-10', quotas });
  assert.deepEqual([Object.keys(c.porMes['2026-11'].porEquipa), Object.keys(c.porMes['2026-12'].porEquipa)], [['e1'], ['e2']]);
});

test('projeto: as horas feitas ficam ao custo da época; as que faltam, ao atual', () => {
  const calc = (rs, tipoProjeto) => R.calcular({ projeto: { valorVendido: 1000, horasVendidas: 40, tipoProjeto }, recursos: rs, orcamento: null,
    tarefas: [{ id: 't', nome: 'T', recursoId: 'a', planeado: 20, registado: 10 }], registos: [{ pessoa: 'A', data: '2026-11-03', horas: 10 }, { pessoa: 'B', data: '2026-11-04', horas: 5 }] });
  const linha = (r, id) => r.linhas.find(l => l.recursoId === id);
  const a = calc(equipa()), d = calc(subir(equipa()));
  assert.equal(linha(a, 'a').custoReal, 200);
  assert.equal(linha(d, 'a').custoReal, 200);
  assert.equal(linha(d, 'a').custoPrevisto, 200 + 10 * 50);
  assert.deepEqual(calc(subir(equipa()), 'id').linhas.map(l => l.proveitoReal).sort(), calc(equipa(), 'id').linhas.map(l => l.proveitoReal).sort());
  const m = R.porMes(d, { a: { '2026-11': 10 }, b: { '2026-11': 5 } }, { a: { '2027-01': 10 } });
  const ma = m.linhas.find(l => l.recursoId === 'a');
  assert.deepEqual([ma.celulas['2026-11'].custo, ma.celulas['2027-01'].custo, ma.total.custo], [200, 500, 700]);
});
