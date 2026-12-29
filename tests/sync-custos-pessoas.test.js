// Custo por hora das pessoas e dos cargos: tabelas protegidas (supabase/financeiro_protecao_4.sql). Correr com: node --test tests/sync-custos-pessoas.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const PrevisaoLogica = require('../js/previsao-logica.js');
const RecursosProjetoLogica = require('../js/recursos-projeto-logica.js');

function montar(erroUpsert) {
  const upserts = [];
  const supabaseClient = {
    from: (tabela) => ({ upsert: async (l, o) => { upserts.push({ tabela, l, o }); return { error: tabela.endsWith('_custos') ? (erroUpsert || null) : null }; } })
  };
  const ctx = { supabaseClient, App: {}, console: { warn() {}, log() {}, error() {} }, PessoasLogica: { gestoresDoProjeto: () => [] } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'sync.js'), 'utf8'), ctx);
  const Sync = vm.runInContext('Sync', ctx);
  Sync.temCustosPessoas = true; Sync.temCargos = true;
  return { Sync, upserts, ctx };
}
const J = o => JSON.parse(JSON.stringify(o));

test('só grava o custo de quem mudou, e nunca de quem está oculto', async () => {
  const { Sync, upserts } = montar();
  const antes = { recursos: [{ id: 'a', precoCusto: 10 }, { id: 'b', precoCusto: 0, custoOculto: true }, { id: 'c', precoCusto: 5 }], cargos: [{ id: 'k', precoCusto: null }] };
  const depois = { recursos: [{ id: 'a', precoCusto: 12 }, { id: 'b', precoCusto: 0, custoOculto: true }, { id: 'c', precoCusto: 5 }, { id: 'n', precoCusto: 7 }], cargos: [{ id: 'k', precoCusto: 30 }] };
  await Sync.gravarCustos(antes, depois);
  assert.equal(upserts.length, 2);
  assert.deepEqual(J(upserts[0].l), [{ recurso_id: 'a', preco_custo: 12 }, { recurso_id: 'n', preco_custo: 7 }]);
  assert.deepEqual(J(upserts[1].l), [{ cargo_id: 'k', preco_custo: 30 }]);
});

test('sem alterações não toca na base; sem as tabelas (SQL por correr) também não', async () => {
  const { Sync, upserts } = montar();
  const e = { recursos: [{ id: 'a', precoCusto: 10 }], cargos: [] };
  await Sync.gravarCustos(e, e);
  Sync.temCustosPessoas = false;
  await Sync.gravarCustos({ recursos: [] , cargos: []}, { recursos: [{ id: 'z', precoCusto: 9 }], cargos: [] });
  assert.equal(upserts.length, 0);
});

test('sem direitos (42501) não rebenta; outro erro sim', async () => {
  const a = montar({ code: '42501', message: 'rls' });
  await a.Sync.gravarCustos({ recursos: [], cargos: [] }, { recursos: [{ id: 'z', precoCusto: 9 }], cargos: [] });
  const b = montar({ code: 'XX000', message: 'falhou' });
  await assert.rejects(() => b.Sync.gravarCustos({ recursos: [], cargos: [] }, { recursos: [{ id: 'z', precoCusto: 9 }], cargos: [] }));
});

test('custo oculto: não conta nos custos da equipa e não gera aviso «sem custo»', () => {
  const r = PrevisaoLogica.custoEquipa({
    pessoas: [{ id: 'a', precoCusto: 10, ativo: true }, { id: 'b', precoCusto: 0, custoOculto: true, ativo: true }, { id: 'c', precoCusto: 0, ativo: true }],
    meses: ['2026-12'], hojeISO: '2026-12-01', feriados: new Set(), horasDia: 8
  });
  assert.equal(r.nPessoas, 1);
  assert.deepEqual(J(r.semCusto), ['c']);
});

test('custo oculto: a vista Recursos do projeto não avisa «sem custo/hora»', () => {
  const r = RecursosProjetoLogica.calcular({
    projeto: { valorVendido: 0, horasVendidas: 0, tipoProjeto: '', ocupacao: 1, concluido: false, fechado: false },
    recursos: [{ id: 'a', nome: 'A', precoCusto: 0, precoVenda: 50, custoOculto: true }, { id: 'b', nome: 'B', precoCusto: 0, precoVenda: 50 }],
    orcamento: null,
    tarefas: [{ id: 't1', nome: 'T', recursoId: 'a', planeado: 10, inicio: '2026-12-01', fim: '2026-12-10', registado: 0, concluida: false }, { id: 't2', nome: 'T', recursoId: 'b', planeado: 10, inicio: '2026-12-01', fim: '2026-12-10', registado: 0, concluida: false }],
    registos: []
  });
  const l = id => (r.linhas || r.pessoas || []).find(x => x.recursoId === id);
  assert.equal(l('a').semCusto, false);
  assert.equal(l('b').semCusto, true);
});

test('custo com histórico: grava-se primeiro o anterior; se falhar, o atual não muda; desfazer apaga', async () => {
  const historico = (erro) => {
    const m = montar(), ordem = [];
    m.Sync.temCustosHistorico = true;
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'custos-logica.js'), 'utf8'), m.ctx);
    m.ctx.supabaseClient.from = t => ({
      upsert: async l => { ordem.push([t, J(l)]); return { error: erro || null }; },
      delete: () => ({ eq: (c1, v1) => ({ eq: async (c2, v2) => { ordem.push(['apagar ' + t, { [c1]: v1, [c2]: v2 }]); return { error: null }; } }) })
    });
    return { Sync: m.Sync, ordem };
  };
  const a = { recursos: [{ id: 'a', precoCusto: 20, custosAntes: [] }], cargos: [] };
  const d = { recursos: [{ id: 'a', precoCusto: 30, custosAntes: [{ ate: '2026-12-01', custo: 20 }] }], cargos: [] };
  const h = historico();
  await h.Sync.gravarCustos(a, d);
  assert.deepEqual(h.ordem, [['recursos_custos_historico', [{ recurso_id: 'a', ate: '2026-12-01', preco_custo: 20 }]], ['recursos_custos', [{ recurso_id: 'a', preco_custo: 30 }]]]);
  h.ordem.length = 0;
  await h.Sync.gravarCustos(d, a);
  assert.deepEqual(h.ordem, [['recursos_custos', [{ recurso_id: 'a', preco_custo: 20 }]], ['apagar recursos_custos_historico', { recurso_id: 'a', ate: '2026-12-01' }]]);
  const f = historico({ code: 'XX000', message: 'falhou' });
  await assert.rejects(() => f.Sync.gravarCustos(a, d));
  assert.equal(f.ordem.length, 1);
});
