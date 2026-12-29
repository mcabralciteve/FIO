const test = require('node:test');
const assert = require('node:assert/strict');
const MenuLateral = require('../js/menu-lateral.js');

test('todos os contadores do menu têm texto para o balão', () => {
  assert.deepEqual(Object.keys(MenuLateral.TEXTOS_CONTADORES).sort(), Object.keys(MenuLateral.MAPA_CONTADORES).sort());
});

test('o balão diz a que se refere o número, no singular e no plural', () => {
  assert.equal(MenuLateral.textoContador('crmFollowups', 1), '1 follow-up teu em atraso');
  assert.equal(MenuLateral.textoContador('crmFollowups', 2), '2 follow-ups teus em atraso');
  const c = MenuLateral.contadoresPorAba([{ key: 'faturacaoAVencer', n: 5 }, { key: 'backup', texto: 'sem contador' }]);
  assert.deepEqual(c, { faturacao: { n: 5, urgente: false, motivos: ['5 faturas por emitir, com data prevista já passada ou nos próximos 30 dias'] } });
});

test('o grupo soma os separadores e junta um motivo por linha', () => {
  const c = MenuLateral.contadoresPorAba([{ key: 'meusDiasIncompletos', n: 3 }, { key: 'ausenciasParaAprovar', n: 1 }]);
  assert.deepEqual(MenuLateral.somarContadores([c.dia, c.ausencias]), {
    n: 4, urgente: true,
    motivos: ['3 dias teus por preencher, nos últimos 10 dias úteis', '1 pedido de ausência para aprovares'],
  });
  assert.equal(MenuLateral.somarContadores([]).n, 0);
});
