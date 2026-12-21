const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/tempo-real-logica.js');

test('grupoDaTabela: estado principal, CRM e tabelas que não interessam', () => {
  assert.equal(L.grupoDaTabela('projetos'), 'estado');
  assert.equal(L.grupoDaTabela('registos'), 'estado');
  assert.equal(L.grupoDaTabela('crm_oportunidades'), 'crm');
  assert.equal(L.grupoDaTabela('crm_orcamentos'), 'crm');
  assert.equal(L.grupoDaTabela('reunioes'), null);
  assert.equal(L.grupoDaTabela('tarefas'), null); // vem sempre acompanhada de "projetos"
});

test('nenhuma tabela pertence aos dois grupos', () => {
  const comuns = L.TABELAS_ESTADO.filter(t => L.TABELAS_CRM.includes(t));
  assert.deepEqual(comuns, []);
});

test('ehEco: gravação a decorrer conta como eco', () => {
  assert.equal(L.ehEco({ pendentes: 1, fimEm: 0 }, 100000), true);
});

test('ehEco: dentro da janela depois de terminar é eco; depois dela já não', () => {
  const marca = { pendentes: 0, fimEm: 10000 };
  assert.equal(L.ehEco(marca, 10000 + L.JANELA_ECO_MS - 1), true);
  assert.equal(L.ehEco(marca, 10000 + L.JANELA_ECO_MS), false);
});

test('ehEco: sem gravações feitas aqui nunca é eco', () => {
  assert.equal(L.ehEco({ pendentes: 0, fimEm: 0 }, 5), false);
  assert.equal(L.ehEco(undefined, 5), false);
});

const livre = { visivel: true, modalAberto: false, aEscrever: false, ponteiroEmBaixo: false, pendentesSincronizacao: 0, aAtualizar: false, porGuardar: false };

test('motivoParaEsperar: tudo livre → pode atualizar', () => {
  assert.equal(L.motivoParaEsperar(livre), null);
});

test('motivoParaEsperar: cada situação que bloqueia', () => {
  assert.equal(L.motivoParaEsperar({ ...livre, visivel: false }), 'escondido');
  assert.equal(L.motivoParaEsperar({ ...livre, aAtualizar: true }), 'a-atualizar');
  assert.equal(L.motivoParaEsperar({ ...livre, pendentesSincronizacao: 2 }), 'a-gravar');
  assert.equal(L.motivoParaEsperar({ ...livre, modalAberto: true }), 'janela-aberta');
  assert.equal(L.motivoParaEsperar({ ...livre, aEscrever: true }), 'a-escrever');
  assert.equal(L.motivoParaEsperar({ ...livre, ponteiroEmBaixo: true }), 'a-arrastar');
  assert.equal(L.motivoParaEsperar({ ...livre, porGuardar: true }), 'por-guardar');
});

test('esperaPeloIntervalo: respeita o intervalo mínimo entre atualizações', () => {
  assert.equal(L.esperaPeloIntervalo(50000, 0), 0);
  assert.equal(L.esperaPeloIntervalo(50000, 45000, 10000), 5000);
  assert.equal(L.esperaPeloIntervalo(50000, 30000, 10000), 0);
});

test('supabase/tempo_real.sql liga exatamente as tabelas que a app vigia', () => {
  const sql = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'supabase', 'tempo_real.sql'), 'utf8');
  const bloco = sql.slice(sql.indexOf('array['), sql.indexOf('];'));
  const noSql = [...bloco.matchAll(/'([a-z_]+)'/g)].map(m => m[1]).sort();
  assert.deepEqual(noSql, [...L.TABELAS_ESTADO, ...L.TABELAS_CRM].sort());
});
