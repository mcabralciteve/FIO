const { test } = require('node:test');
const assert = require('node:assert/strict');
const L = require('../../js/crm/crm-propostas-logica.js');

const prop = (estado, extra) => Object.assign({ id: 'p1', estado, data_envio: null, criado_em: '2026-01-01T00:00:00Z' }, extra);
const acao = (p, para, ctx) => (L.aoLargar(p, para, ctx) || {}).acao;

test('colunas: todos os estados, pela ordem, com total e as mais recentes primeiro', () => {
  const c = L.colunas([
    prop('enviada', { id: 'a', data_envio: '2026-02-01', v: 100 }), prop('enviada', { id: 'b', data_envio: '2026-03-01', v: 50 }), prop('rascunho', { id: 'c', v: 0 })
  ], p => p.v);
  assert.deepEqual(c.map(x => x.estado), ['rascunho', 'enviada', 'aceite', 'rejeitada', 'expirada', 'anulada']);
  assert.deepEqual(c[1].propostas.map(p => p.id), ['b', 'a']);
  assert.equal(c[1].total, 150);
  assert.deepEqual(c[2], { estado: 'aceite', propostas: [], total: 0 });
});

test('largar na mesma coluna, ou numa que não existe, não faz nada', () => {
  assert.equal(L.aoLargar(prop('enviada'), 'enviada'), null);
  assert.equal(L.aoLargar(prop('enviada'), 'xpto'), null);
  assert.equal(L.aoLargar(null, 'enviada'), null);
});

test('rascunho → enviada abre a ação, mas só para a proposta em vigor', () => {
  assert.equal(acao(prop('rascunho'), 'enviada', { vigenteEnvioId: 'p1' }), 'enviar');
  assert.equal(acao(prop('rascunho'), 'enviada', { vigenteEnvioId: 'p2' }), 'recusar');
});

test('voltar a enviada só se já tinha sido enviada, com orçamento enviado', () => {
  const ja = { data_envio: '2026-02-01' };
  assert.equal(acao(prop('rejeitada', ja), 'enviada', { orcamentoEnviado: true }), 'gravar');
  assert.equal(acao(prop('rejeitada', ja), 'enviada', { orcamentoEnviado: false }), 'recusar');
  assert.equal(acao(prop('aceite'), 'enviada', { orcamentoEnviado: true }), 'recusar');
  assert.equal(acao(prop('anulada', ja), 'enviada', { orcamentoEnviado: true }), 'recusar');
});

test('aceite, rejeitada e expirada só depois de enviada', () => {
  for (const para of ['aceite', 'rejeitada', 'expirada']) {
    assert.equal(acao(prop('enviada'), para), 'gravar');
    assert.equal(acao(prop('rascunho'), para), 'recusar');
    assert.equal(acao(prop('anulada'), para), 'recusar');
  }
});

test('a rascunho voltam as rejeitadas, expiradas e anuladas; as enviadas e aceites não', () => {
  for (const de of ['rejeitada', 'expirada', 'anulada']) assert.equal(acao(prop(de), 'rascunho'), 'gravar');
  for (const de of ['enviada', 'aceite']) assert.equal(acao(prop(de), 'rascunho'), 'recusar');
});

test('anulada nunca se escolhe à mão, e a recusa usa o nome certo', () => {
  for (const de of ['rascunho', 'enviada', 'aceite']) assert.equal(acao(prop(de), 'anulada'), 'recusar');
  assert.match(L.aoLargar(prop('enviada'), 'anulada', { nome: 'candidatura' }).texto, /candidatura/);
});
