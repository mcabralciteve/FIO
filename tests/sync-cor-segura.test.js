// Sync.corSegura: as cores vêm da base de dados e entram em atributos HTML (style="background:..."). Na app só se
// escolhem com <input type="color">, mas a base aceita qualquer texto — por isso só passa uma cor hexadecimal.
// Correr com: node --test tests/sync-cor-segura.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function carregarSync() {
  const ctx = { supabaseClient: {}, App: {}, console };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'sync.js'), 'utf8'), ctx);
  return vm.runInContext('Sync', ctx);
}
const Sync = carregarSync();

test('cores hexadecimais válidas passam tal como vêm', () => {
  for (const c of ['#64748b', '#FFF', '#12222f', '#AbCdEf', '#11223344', '#abcd']) {
    assert.equal(Sync.corSegura(c, '#000000'), c);
  }
});

test('espaços à volta são ignorados', () => {
  assert.equal(Sync.corSegura('  #64748b ', '#000000'), '#64748b');
});

test('vazio ou nulo dá a cor por omissão (que pode ser null)', () => {
  assert.equal(Sync.corSegura('', '#64748b'), '#64748b');
  assert.equal(Sync.corSegura(null, '#64748b'), '#64748b');
  assert.equal(Sync.corSegura(undefined, null), null);
});

test('texto que tenta sair do atributo é recusado', () => {
  assert.equal(Sync.corSegura('red"><img src=x onerror=alert(1)>', '#64748b'), '#64748b');
  assert.equal(Sync.corSegura('#fff" onmouseover="alert(1)', '#64748b'), '#64748b');
});

test('CSS que não é uma cor simples é recusado', () => {
  for (const c of ['red', 'url(https://x.pt/a.png)', '#fff;background:url(x)', 'expression(alert(1))', '#ggg', '#12345', 'rgb(0,0,0)']) {
    assert.equal(Sync.corSegura(c, null), null, c);
  }
});

test('valores que não são texto dão a cor por omissão', () => {
  assert.equal(Sync.corSegura(123, '#64748b'), '#64748b');
  assert.equal(Sync.corSegura({ toString: () => '#fff' }, '#64748b'), '#64748b');
});
