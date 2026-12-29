const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../js/faturacao-logica.js');

const ctx = {
  equipas: [{ id: 'rob', departamentoId: 'tec' }, { id: 'soft', departamentoId: 'tec' }, { id: 'form', departamentoId: 'aca' }],
  gestoresDe: p => p.gestorIds || []
};
const projetos = [
  { id: 'p1', equipaId: 'rob', cliente: 'Alfa', gestorIds: ['ana'] },
  { id: 'p2', equipaId: 'soft', cliente: 'Beta', gestorIds: ['rui', 'ana'] },
  { id: 'p3', equipaId: 'form', cliente: 'alfa ', gestorIds: ['rui'] },
  { id: 'p4', equipaId: '', cliente: '' }
];
const f = extra => Object.assign(F.filtrosVazios(), extra);
const ids = lista => lista.map(p => p.id);

test('filtra por departamento, área, cliente e gestor', () => {
  assert.deepEqual(ids(F.projetos(projetos, f({ dept: 'tec' }), ctx)), ['p1', 'p2']);
  assert.deepEqual(ids(F.projetos(projetos, f({ area: 'soft' }), ctx)), ['p2']);
  assert.deepEqual(ids(F.projetos(projetos, f({ cliente: 'alfa' }), ctx)), ['p1', 'p3']);
  assert.deepEqual(ids(F.projetos(projetos, f({ gestor: 'ana' }), ctx)), ['p1', 'p2']);
  assert.deepEqual(ids(F.projetos(projetos, f({ dept: F.SEM }), ctx)), ['p4']);
});

test('clientes sem repetidos e "Sem cliente" no fim', () => {
  assert.deepEqual(F.clientes(projetos).map(c => c.nome), ['Alfa', 'Beta', 'Sem cliente']);
});

test('uma escolha que deixa de existir no filtro anterior é largada', () => {
  const r = F.ajustar(projetos, f({ dept: 'aca', area: 'rob', cliente: 'alfa', projeto: 'p1' }), ctx);
  assert.equal(r.dept, 'aca');
  assert.equal(r.area, '');
  assert.equal(r.cliente, 'alfa');
  assert.equal(r.projeto, '');
});

test('estado, datas e nº de fatura', () => {
  const p = projetos[0], hoje = '2026-12-23';
  const passa = (fat, filtros) => F.passa(p, fat, f(filtros), ctx, hoje);
  assert.equal(passa({ emitida: false, dataPrevista: '2026-12-01' }, { estado: 'emAtraso' }), true);
  assert.equal(passa({ emitida: false, dataPrevista: '2026-12-23' }, { estado: 'emAtraso' }), false);
  assert.equal(passa({ emitida: true, dataPrevista: '2026-12-01' }, { estado: 'emAtraso' }), false);
  assert.equal(passa({ emitida: true, dataPrevista: '2026-12-01' }, { estado: 'porEmitir' }), false);
  assert.equal(passa({ emitida: false, dataPrevista: '2026-12-01' }, { estado: 'emitidas' }), false);
  assert.equal(passa({ dataPrevista: '2026-12-01' }, { de: '2026-12-02' }), false);
  assert.equal(passa({ dataPrevista: '2026-12-01' }, { ate: '2026-12-01' }), true);
  assert.equal(passa({ dataPrevista: '2026-12-01', numeroRegisto: 'FT 2026/9' }, { numRegisto: 'ft 2026' }), true);
});

test('avisos: só as faturas por emitir previstas para o mês em que estamos', () => {
  const faturas = [
    { id: 'passado', dataPrevista: '2026-11-30' },
    { id: 'inicio', dataPrevista: '2026-12-01' },
    { id: 'fim', dataPrevista: '2026-12-31' },
    { id: 'emitida', dataPrevista: '2026-12-15', emitida: true },
    { id: 'seguinte', dataPrevista: '2027-01-01' },
    { id: 'outroAno', dataPrevista: '2025-12-10' },
    { id: 'semData', dataPrevista: '' },
  ];
  assert.deepEqual(F.porEmitirNoMes(faturas, '2026-12-29').map(x => x.id), ['inicio', 'fim']);
  assert.deepEqual(F.porEmitirNoMes(undefined, '2026-12-29'), []);
});
