const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../js/forecast-comercial-logica.js');

const etapas = { e1: { cat: 'aberta', p: 20 }, e2: { cat: 'aberta', p: 50 }, g: { cat: 'ganha', p: 100 }, x: { cat: 'perdida', p: 0 } };
const base = {
  hojeISO: '2026-12-21',
  meses: ['2026-12', '2027-01', '2027-02'],
  categoriaDe: op => etapas[op.etapa_id].cat,
  probabilidade: op => etapas[op.etapa_id].p,
  valorDe: op => Number(op.valor_estimado) || 0,
  ambito: null,
  deptDaArea: id => ({ a1: 'd1', a2: 'd1', a3: 'd2' }[id] || ''),
  filtros: {},
  meuRecursoId: 'eu'
};
const op = (id, extra) => Object.assign({ id, titulo: id, etapa_id: 'e1', valor_estimado: 1000, data_prevista_fecho: '2027-01-15', equipa_id: 'a1', departamento_id: null, tipo_id: 't1', responsavel_id: 'outro' }, extra);

test('meses: a partir de hoje e ano civil', () => {
  assert.deepEqual(F.mesesSeguintes('2026-11-05', 4), ['2026-11', '2026-12', '2027-01', '2027-02']);
  assert.equal(F.mesesDoAno('2026-12-21').length, 12);
  assert.equal(F.mesesDoAno('2026-12-21')[0], '2026-01');
});

test('forecast por mês: bruto e ponderado pela etapa; ganhas à parte; perdidas fora', () => {
  const r = F.calcular([
    op('a', { valor_estimado: 1000, etapa_id: 'e1' }),
    op('b', { valor_estimado: 2000, etapa_id: 'e2', data_prevista_fecho: '2027-01-30' }),
    op('c', { valor_estimado: 500, etapa_id: 'e2', data_prevista_fecho: '2027-02-01' }),
    op('g', { valor_estimado: 4000, etapa_id: 'g', data_fecho: '2026-12-03' }),
    op('p', { valor_estimado: 9000, etapa_id: 'x' })
  ], base);
  const jan = r.meses.find(m => m.mes === '2027-01'), fev = r.meses.find(m => m.mes === '2027-02'), dez = r.meses.find(m => m.mes === '2026-12');
  assert.equal(jan.n, 2); assert.equal(jan.bruto, 3000); assert.equal(jan.ponderado, 200 + 1000);
  assert.equal(fev.bruto, 500); assert.equal(fev.ponderado, 250);
  assert.equal(dez.ganho, 4000); assert.equal(dez.ganhoN, 1);
  assert.equal(r.total.bruto, 3500); assert.equal(r.total.ponderado, 1450);
});

test('atrasadas, sem data, fora do horizonte e sem valor ficam à parte', () => {
  const r = F.calcular([
    op('atras', { data_prevista_fecho: '2026-12-01' }),
    op('semdata', { data_prevista_fecho: null }),
    op('longe', { data_prevista_fecho: '2028-05-01' }),
    op('semvalor', { valor_estimado: 0 }),
    op('dentro', { valor_estimado: 100 })
  ], base);
  assert.equal(r.atrasadas.n, 1); assert.equal(r.semData.n, 1); assert.equal(r.depois.n, 1); assert.equal(r.semValor, 1);
  assert.equal(r.total.n, 1);
});

test('âmbito: quem só vê as suas áreas não vê as de outros nem as sem área', () => {
  const ops = [op('a1', { equipa_id: 'a1' }), op('a3', { equipa_id: 'a3' }), op('sem', { equipa_id: null })];
  assert.equal(F.calcular(ops, Object.assign({}, base, { ambito: new Set(['a1', 'a2']) })).total.n, 1);
  assert.equal(F.calcular(ops, base).total.n, 3);
});

test('filtros: direção (da oportunidade ou da área), área, tipo e só as que giro', () => {
  const ops = [
    op('x1', { equipa_id: 'a1' }),
    op('x2', { equipa_id: 'a3' }),
    op('x3', { equipa_id: null, departamento_id: 'd2' }),
    op('x4', { equipa_id: 'a2', tipo_id: 't2', responsavel_id: 'eu' })
  ];
  const com = f => F.calcular(ops, Object.assign({}, base, { filtros: f })).total.n;
  assert.equal(com({ deptId: 'd1' }), 2);
  assert.equal(com({ deptId: 'd2' }), 2);
  assert.equal(com({ equipaId: 'a1' }), 1);
  assert.equal(com({ tipoId: 't2' }), 1);
  assert.equal(com({ soMinhas: true }), 1);
});

test('só as que giro sem identificação não mostra nada; maiores ordenadas pelo ponderado', () => {
  const ops = [op('p1', { valor_estimado: 100, etapa_id: 'e2' }), op('p2', { valor_estimado: 1000, etapa_id: 'e1' }), op('p3', { valor_estimado: 5000, etapa_id: 'e2' })];
  assert.equal(F.calcular(ops, Object.assign({}, base, { meuRecursoId: null, filtros: { soMinhas: true } })).total.n, 0);
  assert.deepEqual(F.calcular(ops, base).maiores.map(m => m.op.id), ['p3', 'p2', 'p1']);
});

test('por Área e por Direção: reparte o forecast, a soma bate com o total e o grupo «sem» vai para o fim', () => {
  const ctx = Object.assign({}, base, {
    nomeArea: id => ({ a1: 'Alfa', a2: 'Beta', a3: 'Gama' }[id]),
    nomeDept: id => ({ d1: 'Inovação', d2: 'Serviços' }[id])
  });
  const ops = [
    op('1', { equipa_id: 'a1', valor_estimado: 1000, etapa_id: 'e2' }),                       // Alfa (d1): 1000 / 500
    op('2', { equipa_id: 'a2', valor_estimado: 3000, etapa_id: 'e2', data_prevista_fecho: '2027-02-10' }),   // Beta (d1): 3000 / 1500
    op('3', { equipa_id: 'a3', valor_estimado: 500, etapa_id: 'e1' }),                        // Gama (d2): 500 / 100
    op('4', { equipa_id: null, departamento_id: 'd2', valor_estimado: 200, etapa_id: 'e2' }),  // sem área, mas d2
    op('5', { equipa_id: null, departamento_id: null, valor_estimado: 100, etapa_id: 'e2' }),  // sem nada
    op('6', { equipa_id: 'a1', etapa_id: 'g', valor_estimado: 700, data_fecho: '2026-12-02', data_prevista_fecho: null }),
    op('7', { equipa_id: 'a1', valor_estimado: 999, data_prevista_fecho: '2026-12-01' }),     // atrasada: fora
    op('8', { equipa_id: 'a1', valor_estimado: 999, data_prevista_fecho: '2030-01-01' })      // depois do horizonte: fora
  ];
  const area = F.porGrupo(ops, ctx, 'area');
  assert.deepEqual(area.map(g => g.nome), ['Beta', 'Alfa', 'Gama', 'Sem área']);
  assert.equal(area.find(g => g.nome === 'Alfa').ganho, 700);
  const dept = F.porGrupo(ops, ctx, 'dept');
  assert.deepEqual(dept.map(g => g.nome), ['Inovação', 'Serviços', 'Sem direção']);
  assert.equal(dept[0].bruto, 4000); assert.equal(dept[0].ponderado, 2000);
  assert.equal(dept[1].bruto, 700); assert.equal(dept[1].ponderado, 100 + 100);
  const total = F.calcular(ops, ctx).total;
  [area, dept].forEach(gs => {
    assert.equal(gs.reduce((s, g) => s + g.bruto, 0), total.bruto);
    assert.equal(gs.reduce((s, g) => s + g.ponderado, 0), total.ponderado);
  });
});

test('por grupo respeita o âmbito e os filtros', () => {
  const ctx = Object.assign({}, base, { nomeArea: id => id, nomeDept: id => id, ambito: new Set(['a1']) });
  const g = F.porGrupo([op('1', { equipa_id: 'a1' }), op('2', { equipa_id: 'a2' }), op('3', { equipa_id: null })], ctx, 'area');
  assert.equal(g.length, 1); assert.equal(g[0].id, 'a1');
});
