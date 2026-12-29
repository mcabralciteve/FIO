const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/reserva-envio.js');

test('destinatários: viaturas em Para; quem vai, quem pede e quem envia em cópia, sem repetir', () => {
  const recursos = [{ id: 'a', email: 'a@x.pt ' }, { id: 'b', email: '' }, { id: 'c', email: 'V1@x.pt' }, { id: 'd', email: 'd@x.pt', saiu: true }, { id: 'eu', email: 'eu@x.pt' }];
  assert.deepEqual(E.destinatarios([' v1@x.pt', '', 'v1@x.pt'], ['a', 'b', 'c', 'd', 'eu', 'eu', 'z'], recursos, r => r.saiu), { para: ['v1@x.pt'], cc: ['a@x.pt', 'eu@x.pt'] });
  assert.deepEqual(E.destinatarios([], ['a'], recursos), { para: [], cc: ['a@x.pt'] });
});

test('erros: distingue o que falhou do que não se sabe se saiu', () => {
  assert.deepEqual(E.lerErro(409, { erro: 'Mudaram.' }), { erro: 'Mudaram.', semResposta: false });
  assert.equal(E.lerErro(404, { message: 'not found' }).semResposta, false);
  assert.equal(E.lerErro(504, null).semResposta, true);
  assert.equal(E.lerErro(undefined, null).semResposta, true);
});
