// Valor vendido e orçamento base dos projetos: só seguem para a base de quem os vê (supabase/financeiro_protecao_2.sql).
// Correr com: node --test tests/sync-financeiro-projeto.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function montar(errosRpc) {
  const linhas = [], rpcs = [];
  const supabaseClient = {
    from: () => ({ upsert: async (l) => { linhas.push(l); return { error: null }; } }),
    rpc: async (nome, args) => { if (nome !== 'gravar_financeiro_projeto') return { error: null };
      rpcs.push({ nome, args }); return { error: errosRpc || null }; }
  };
  const ctx = { supabaseClient, App: {}, console: { warn() {}, log() {}, error() {} }, PessoasLogica: { gestoresDoProjeto: () => [] } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'sync.js'), 'utf8'), ctx);
  const Sync = vm.runInContext('Sync', ctx);
  Sync.temFinanceiroProjetos = true;
  return { Sync, linhas, rpcs };
}
const projeto = (extra) => Object.assign({ id: 'p1', nome: 'P', estado: 'Em curso', valorVendido: 1000, orcamentoBase: null, tarefas: [], faturas: [], pontosSituacao: [], proximosPassos: [] }, extra);

test('quem vê o valor: segue na linha do projeto e pela função da tabela protegida', async () => {
  const { Sync, linhas, rpcs } = montar();
  await Sync.sincronizarUmProjeto(projeto());
  assert.equal('valor_vendido' in linhas[0], false);   // o dinheiro já não vai nas colunas antigas
  assert.equal(rpcs.length, 1);
  assert.equal(rpcs[0].nome, 'gravar_financeiro_projeto');
  assert.equal(JSON.stringify(rpcs[0].args), JSON.stringify({ p_projeto: 'p1', p_valor: 1000, p_base: null }));
});

test('quem NÃO vê o valor (financeiroOculto): nunca se envia, nem na linha nem pela função', async () => {
  const { Sync, linhas, rpcs } = montar();
  await Sync.sincronizarUmProjeto(projeto({ financeiroOculto: true, valorVendido: 0 }));
  assert.equal('valor_vendido' in linhas[0], false);
  assert.equal('orcamento_base' in linhas[0], false);
  assert.equal('orcamento_id' in linhas[0], false);
  assert.equal(rpcs.length, 0);
});

test('só chama a função quando o valor mudou desde o que foi lido ou gravado', async () => {
  const { Sync, rpcs } = montar();
  Sync._finGravado = { p1: Sync.marcaFinanceiro(1000, null) };
  await Sync.sincronizarUmProjeto(projeto());
  assert.equal(rpcs.length, 0);
  await Sync.sincronizarUmProjeto(projeto({ valorVendido: 1500 }));
  assert.equal(rpcs.length, 1);
  await Sync.sincronizarUmProjeto(projeto({ valorVendido: 1500 }));
  assert.equal(rpcs.length, 1);   // já gravado
});

test('sem acesso (42501) não rebenta a gravação do projeto; outro erro sim', async () => {
  const a = montar({ code: '42501', message: 'sem acesso' });
  await a.Sync.sincronizarUmProjeto(projeto());
  assert.equal(a.linhas.length, 1);
  const b = montar({ code: 'XX000', message: 'falhou' });
  await assert.rejects(() => b.Sync.sincronizarUmProjeto(projeto()));
});

test('sem a tabela (SQL por correr): comporta-se como antes, sem chamar a função', async () => {
  const { Sync, linhas, rpcs } = montar();
  Sync.temFinanceiroProjetos = false;
  await Sync.sincronizarUmProjeto(projeto());
  assert.equal(linhas[0].valor_vendido, 1000);
  assert.equal(rpcs.length, 0);
});
