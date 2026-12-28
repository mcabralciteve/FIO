// O valor de uma proposta é o reflexo dos seus orçamentos — correr com: node --test tests/orcamento-valor-proposta.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../js/orcamento-logica.js');

const o = (versao, estado, total) => ({ versao, estado, total });

test('sem orçamentos a proposta não tem valor', () => {
  assert.deepEqual(O.valorDaProposta([]), { valor: 0, versao: null, estado: null });
  assert.deepEqual(O.valorDaProposta(undefined), { valor: 0, versao: null, estado: null });
});

test('com um validado, vale o validado (mesmo que haja versões mais recentes)', () => {
  const r = O.valorDaProposta([o(1, 'enviado', 1000), o(2, 'validado', 2000), o(3, 'rascunho', 9999)]);
  assert.deepEqual(r, { valor: 2000, versao: 2, estado: 'validado' });
});

test('sem validado, vale a versão mais recente que não esteja rejeitada', () => {
  assert.equal(O.valorDaProposta([o(1, 'enviado', 1000), o(2, 'rascunho', 1500)]).valor, 1500);
  assert.equal(O.valorDaProposta([o(1, 'enviado', 1000), o(2, 'rejeitado', 1500)]).valor, 1000);
  assert.equal(O.valorDaProposta([o(1, 'rejeitado', 1000)]).valor, 0);          // só rejeitados: sem valor
});

test('totais em texto também se leem (vêm da base de dados como string)', () => {
  assert.equal(O.valorDaProposta([o(1, 'validado', '1234.5')]).valor, 1234.5);
});

test('orcamentoDaProposta: o validado, senão a versão mais recente não rejeitada, senão null (e valorDaProposta continua igual)', () => {
  const r = (v, estado, total) => ({ versao: v, estado, total });
  assert.equal(O.orcamentoDaProposta([r(1, 'enviado', 1), r(2, 'validado', 2), r(3, 'rascunho', 3)]).versao, 2);
  assert.equal(O.orcamentoDaProposta([r(1, 'enviado', 1), r(2, 'rejeitado', 2), r(3, 'rascunho', 3)]).versao, 3);
  assert.equal(O.orcamentoDaProposta([r(1, 'rejeitado', 1)]), null);
  assert.equal(O.orcamentoDaProposta([]), null);
});

test('um orçamento anulado não dá valor à proposta (só o histórico)', () => {
  assert.equal(O.orcamentoDaProposta([o(1, 'anulado', 900)]), null);
  assert.equal(O.orcamentoDaProposta([o(1, 'enviado', 500), o(2, 'anulado', 900)]).versao, 1);
  assert.deepEqual(O.valorDaProposta([o(1, 'anulado', 900)]), { valor: 0, versao: null, estado: null });
});

const a = (id, versao, estado, ativo) => ({ id, versao, estado, total: versao * 100, ativo: !!ativo });
test('Ativo: vale antes da versão mais recente, mas depois do validado; rejeitado ou anulado não conta', () => {
  assert.equal(O.orcamentoDaProposta([a('x', 1, 'rascunho', true), a('y', 2, 'enviado')]).id, 'x');
  assert.equal(O.orcamentoDaProposta([a('x', 1, 'rascunho', true), a('y', 2, 'validado')]).id, 'y');
  assert.equal(O.orcamentoDaProposta([a('x', 1, 'anulado', true), a('y', 2, 'rascunho'), a('z', 3, 'rascunho')]).id, 'z');
});

test('Ativo: quando se mostra e quando se pode marcar', () => {
  const x = a('x', 1, 'rascunho', true), y = a('y', 2, 'rascunho'), v = a('v', 3, 'validado'), r = a('r', 4, 'rejeitado');
  assert.equal(O.ehAtivo(x, [x, y]), true);
  assert.equal(O.ehAtivo(x, [x, y, v]), false);   // o validado manda
  assert.equal(O.podeAtivar(y, [x, y]), true);
  assert.equal(O.podeAtivar(x, [x, y]), false);   // já é
  assert.equal(O.podeAtivar(y, [x, y, v]), false);
  assert.equal(O.podeAtivar(v, [x, y, v]), true);
  assert.equal(O.podeAtivar(r, [x, r]), false);
});

test('só se envia o orçamento que vale: diz qual está à frente', () => {
  const x = a('x', 1, 'rascunho', true), y = a('y', 2, 'rascunho');
  assert.equal(O.outroAFrente(y, [x, y]).id, 'x');
  assert.equal(O.outroAFrente(x, [x, y]), null);
  assert.equal(O.outroAFrente({ id: 'n', versao: 3, estado: 'rascunho' }, [y]), null);   // ainda por guardar, sem Ativo: é a versão mais alta
  assert.equal(O.outroAFrente({ id: 'x', versao: 1, estado: 'rascunho' }, [x, y]), null); // o do editor não traz a marca: vem da lista
});

test('quadro dos orçamentos: uma coluna por estado, com o total', () => {
  const c = O.colunas([a('x', 1, 'rascunho'), a('y', 2, 'rascunho'), a('v', 3, 'validado')]);
  assert.deepEqual(c.map(k => [k.estado, k.orcamentos.length, k.total]), [['rascunho', 2, 300], ['enviado', 0, 0], ['validado', 1, 300], ['rejeitado', 0, 0], ['anulado', 0, 0]]);
});
