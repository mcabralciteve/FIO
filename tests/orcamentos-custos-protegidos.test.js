// Custo por hora nas linhas de orçamento: tabela protegida crm_orc_custos (supabase/orcamentos_custos_1.sql).
// Correr com: node --test tests/orcamentos-custos-protegidos.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const OrcLogica = require('../js/orcamento-logica.js');

// respostas: { crm_orc_custos: { data } | { error } }
function montar(respostas, recursos) {
  const consultas = [];
  const supabaseClient = {
    from: (tabela) => ({ select: () => ({ in: async (col, ids) => { consultas.push({ tabela, col, ids }); return respostas[tabela] || { data: [], error: null }; } }) })
  };
  const ctx = { supabaseClient, OrcLogica, crypto: require('node:crypto').webcrypto, escapeAttr: x => String(x), escapeHtml: x => String(x), App: { state: { recursos: recursos || [] } }, console: { warn() {}, log() {}, error() {} } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'orcamentos.js'), 'utf8'), ctx);
  return { Orc: vm.runInContext('Orc', ctx), consultas };
}
const L = (id, seccao, dados, extra) => Object.assign({ id, seccao, dados: dados || {} }, extra);

test('linhas cujo custo a base devolveu ficam com custo; as outras ficam «sem custo à vista» e sem custo nenhum', async () => {
  const { Orc, consultas } = montar({ crm_orc_custos: { data: [{ linha_id: 'a', custo_hora: '30' }] } });
  const linhas = [L('a', 'consultoria', { horas: 10, valor_hora: 50, custo_hora: 999 }), L('b', 'consultoria', { horas: 5, valor_hora: 60, custo_hora: 888 }), L('c', 'produto', { preco_custo: 7 })];
  await Orc.aplicarCustos(linhas, false);
  assert.equal(linhas[0].custoOculto, false); assert.equal(linhas[0].dados.custo_hora, 30);       // o valor da tabela manda
  assert.equal(linhas[1].custoOculto, true); assert.ok(!('custo_hora' in linhas[1].dados));        // nem o que viesse no JSON antigo
  assert.equal(linhas[1].dados.valor_hora, 60);                                                    // o preço de venda mantém-se
  assert.equal(linhas[2].custoOculto, undefined);                                                  // produtos não são de horas
  assert.deepEqual(consultas[0].ids, ['a', 'b']);
});

test('candidatura de I&D: o valor/hora é o custo (volta com ele; sem acesso desaparece também)', async () => {
  const { Orc } = montar({ crm_orc_custos: { data: [{ linha_id: 'a', custo_hora: 20 }] } });
  const linhas = [L('a', 'consultoria', { horas: 10 }), L('b', 'consultoria', { horas: 5, valor_hora: 20 })];
  await Orc.aplicarCustos(linhas, true);
  assert.equal(linhas[0].dados.valor_hora, 20); assert.equal(linhas[0].dados.custo_hora, 20);
  assert.ok(!('valor_hora' in linhas[1].dados) && !('custo_hora' in linhas[1].dados));
});

test('sem a tabela (SQL por correr) fica tudo como estava', async () => {
  const { Orc } = montar({ crm_orc_custos: { error: { code: '42P01', message: 'relation "crm_orc_custos" does not exist' } } });
  const linhas = [L('a', 'consultoria', { horas: 10, custo_hora: 30 })];
  await Orc.aplicarCustos(linhas, false);
  assert.equal(linhas[0].custoOculto, undefined); assert.equal(linhas[0].dados.custo_hora, 30);
});

test('outro erro (rede, permissões…) não se engole: o orçamento não abre com custos falsos', async () => {
  const { Orc } = montar({ crm_orc_custos: { error: { code: '500', message: 'falhou' } } });
  await assert.rejects(() => Orc.aplicarCustos([L('a', 'consultoria', { horas: 1 })], false), e => e.message === 'falhou');
});

test('payload: a linha sem custo à vista não leva custo nenhum (nem «0»); v:2 e candidatura seguem; a margem nunca é null', () => {
  const { Orc } = montar({});
  const o = { id: 'o', proposta_id: 'p', versao: 1, aluguer_saida: 45, custo_km: 0.16, areas: [{ id: 'ar', nome: 'A', custos_especificos: 0, linhas: [
    L('a', 'consultoria', { horas: 10, valor_hora: 50, custo_hora: 30 }, { custoOculto: false }),
    L('b', 'consultoria', { horas: 10, valor_hora: 60 }, { custoOculto: true })
  ] }] };
  const p = Orc.payload(o);
  assert.equal(p.v, 2); assert.equal(p.candidatura, false);
  const [a, b] = p.areas[0].linhas;
  assert.equal(a.dados.custo_hora, 30);
  assert.ok(!('custo_hora' in b.dados)); assert.equal(b.dados.valor_hora, 60);
  assert.equal(p.total, 1100); assert.equal(p.margem, 0);      // margem desconhecida: 0 (a base ignora-a)
  assert.ok(!('custoOculto' in a) && !('custoOculto' in b));      // a marca é só da memória
});

test('payload de candidatura: sem custo à vista também sai o valor/hora (é o custo)', () => {
  const { Orc } = montar({});
  const o = { id: 'o', taxa_financiamento: 85, taxa_alocacao: 100, total: 17000, aluguer_saida: 45, custo_km: 0.16, areas: [{ id: 'ar', nome: 'A', custos_especificos: 0, linhas: [
    L('a', 'consultoria', { horas: 1000, valor_hora: 20, custo_hora: 20 }, { custoOculto: false })
  ] }] };
  const p = Orc.payload(o);
  assert.equal(p.candidatura, true); assert.equal(p.areas[0].linhas[0].dados.custo_hora, 20);
  o.areas[0].linhas[0].custoOculto = true;
  const q = Orc.payload(o);
  assert.ok(!('custo_hora' in q.areas[0].linhas[0].dados) && !('valor_hora' in q.areas[0].linhas[0].dados));
  assert.equal(q.total, 17000);                                  // o preço gravado mantém-se (a pessoa não o recalcula)
});

test('linha nova: sem o custo de toda a gente já nasce sem custo à vista (serviços); numa candidatura fica visível mas fechada', () => {
  const { Orc } = montar({}, [{ id: 'r1', custoOculto: true }, { id: 'r2', custoOculto: false }]);
  assert.equal(Orc.podeVerCustoGeral(), false);
  Orc.atual = { areas: [] };
  const l = Orc.linhaNova('consultoria', null);
  assert.equal(l.custoOculto, true); assert.ok(!('custo_hora' in l.dados));
  assert.equal(Orc.linhaNova('produto', null).custoOculto, undefined);
  Orc.atual = { taxa_financiamento: 100, areas: [] };
  assert.equal(Orc.linhaNova('consultoria', null).custoOculto, undefined);
  assert.match(Orc.celCusto({ id: 'ar' }, { id: 'x', recurso_id: null, dados: {} }, 70, ''), /disabled/);
  assert.doesNotMatch(Orc.celCusto({ id: 'ar' }, { id: 'x', recurso_id: 'r2', dados: { custo_hora: 20 } }, 70, ''), /disabled/);
  const { Orc: Orc2 } = montar({}, [{ id: 'r1', custoOculto: false }]);
  assert.equal(Orc2.podeVerCustoGeral(), true);
});

test('célula do custo: «—» para a linha sem custo à vista', () => {
  const { Orc } = montar({});
  assert.match(Orc.celCusto({ id: 'ar' }, { id: 'x', seccao: 'consultoria', custoOculto: true, dados: {} }, 70, ''), /—/);
});
