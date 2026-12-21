const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../../js/crm/observatorio-logica.js');

test('Sem acesso: não vê, não edita, não gere', () => {
  assert.deepEqual(O.permissoes('nao'), { ver: false, editar: false, gerir: false });
});
test('Ver: só consulta', () => {
  assert.deepEqual(O.permissoes('ver'), { ver: true, editar: false, gerir: false });
});
test('Editar: regista, altera e apaga, mas não configura', () => {
  assert.deepEqual(O.permissoes('editar'), { ver: true, editar: true, gerir: false });
});
test('Gerir: tudo, incluindo configurar os temas', () => {
  assert.deepEqual(O.permissoes('gerir'), { ver: true, editar: true, gerir: true });
});
test('Nível desconhecido ou vazio não dá acesso a nada', () => {
  [undefined, null, '', 'admin', 'xpto'].forEach(n => assert.deepEqual(O.permissoes(n), { ver: false, editar: false, gerir: false }));
});
