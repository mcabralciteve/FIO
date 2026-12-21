// Ligação direta a uma oportunidade — correr com: node --test tests/crm/crm-ligacao-direta.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../../js/crm/crm-logica.js');

const ID = '791534d8-5599-4dd6-b2e5-15aff000266e';

test('a ligação junta o id ao endereço da app e troca qualquer # anterior', () => {
  assert.equal(C.ligacaoOportunidade('https://x.github.io/GestorProjetos/', ID), `https://x.github.io/GestorProjetos/#oportunidade=${ID}`);
  assert.equal(C.ligacaoOportunidade('https://x.github.io/GestorProjetos/#orcprev=2026-12-11', ID), `https://x.github.io/GestorProjetos/#oportunidade=${ID}`);
  assert.equal(C.ligacaoOportunidade('https://x.github.io/GestorProjetos/', ''), '');
});

test('o id lê-se do # da ligação, com ou sem outros parâmetros', () => {
  assert.equal(C.idDaLigacaoOportunidade(`#oportunidade=${ID}`), ID);
  assert.equal(C.idDaLigacaoOportunidade(`#orcprev=2026-12-11&oportunidade=${ID}`), ID);
  assert.equal(C.idDaLigacaoOportunidade(`#oportunidade=${ID.toUpperCase()}`), ID);
});

test('só se aceita um id com o formato exato; o resto ignora-se', () => {
  assert.equal(C.idDaLigacaoOportunidade(''), null);
  assert.equal(C.idDaLigacaoOportunidade(null), null);
  assert.equal(C.idDaLigacaoOportunidade('#oportunidade=123'), null);
  assert.equal(C.idDaLigacaoOportunidade(`#oportunidade=${ID}extra`), null);
  assert.equal(C.idDaLigacaoOportunidade('#access_token=abc&type=recovery'), null);   // recuperação de password do Supabase
  assert.equal(C.idDaLigacaoOportunidade('#orcprev=2026-12-11'), null);
  assert.equal(C.idDaLigacaoOportunidade(`#x_oportunidade=${ID}`), null);
});
