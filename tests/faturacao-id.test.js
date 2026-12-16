// Os projetos de I&D não têm faturação: o valor reconhece-se pela execução. Correr com: node --test tests/faturacao-id.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/previsao-logica.js');

test('sem faturação: os de I&D sempre; os outros só quando marcados', () => {
  assert.equal(L.semFaturacao({ tipoProjeto: 'id' }), true);
  assert.equal(L.semFaturacao({ tipoProjeto: 'id', semFaturacao: false, faturas: [{ valor: 1 }] }), true);
  assert.equal(L.semFaturacao({ tipoProjeto: 'servicos' }), false);
  assert.equal(L.semFaturacao({ tipoProjeto: 'servicos', semFaturacao: true }), true);
  assert.equal(L.semFaturacao({ tipoProjeto: '' }), false);
  assert.equal(L.semFaturacao(null), false);
});
