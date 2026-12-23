const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../js/vista-preferida.js');

const armazem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };

test('sem escolha guardada abre nas minhas, exceto se não houver nada meu', () => {
  const a = armazem();
  assert.equal(V.soMinhas('eu', 'contas', true, a), true);
  assert.equal(V.soMinhas('eu', 'contas', false, a), false);
});
test('a escolha fica, por vista e por conta', () => {
  const a = armazem();
  V.guardar('eu', 'contas', false, a);
  assert.equal(V.soMinhas('eu', 'contas', true, a), false);
  assert.equal(V.soMinhas('eu', 'oportunidades', true, a), true);
  assert.equal(V.soMinhas('outra', 'contas', true, a), true);
  V.guardar('eu', 'contas', true, a);
  assert.equal(V.soMinhas('eu', 'contas', false, a), true);   // quem escolheu «as minhas» fica assim mesmo sem nenhuma
});
test('num seletor de pessoa só «Todos» e eu próprio mudam a preferência', () => {
  const a = armazem();
  V.escolhaDoSeletor('eu', 'gantt', '', 'r1', a);
  assert.equal(V.soMinhas('eu', 'gantt', true, a), false);
  V.escolhaDoSeletor('eu', 'gantt', 'r2', 'r1', a);
  assert.equal(V.soMinhas('eu', 'gantt', true, a), false);
  V.escolhaDoSeletor('eu', 'gantt', 'r1', 'r1', a);
  assert.equal(V.soMinhas('eu', 'gantt', true, a), true);
});
test('sem armazenamento ou com lixo guardado não rebenta', () => {
  V.guardar('eu', 'contas', false, null);
  assert.equal(V.soMinhas('eu', 'contas', true, null), true);
  assert.equal(V.soMinhas('eu', 'contas', true, { getItem: () => '{lixo', setItem() {} }), true);
});
