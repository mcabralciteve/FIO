// EstadoLocal: a cópia dos dados no browser (localStorage) só existe sem sessão. Com sessão, os dados vêm sempre do Supabase
// e não ficam no computador (custos, horas…) depois de sair — importa em computadores partilhados.
// Correr com: node --test tests/estado-local-logica.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const EstadoLocal = require('../js/estado-local-logica.js');

function armazenamento(inicial) {
  const dados = new Map(Object.entries(inicial || {}));
  return {
    getItem: k => (dados.has(k) ? dados.get(k) : null),
    setItem: (k, v) => dados.set(k, String(v)),
    removeItem: k => dados.delete(k),
    dados,
  };
}
const vazio = { recursos: [], projetos: {} };
const comDados = { recursos: [{ id: 'r1' }], projetos: { p1: {} } };

test('a chave é a mesma de sempre (os browsers que já têm dados guardados continuam a ser encontrados)', () => {
  assert.equal(EstadoLocal.CHAVE, 'gp_state_v2');
});

test('sem sessão guarda a cópia local; com sessão não guarda nada', () => {
  const s = armazenamento();
  assert.equal(EstadoLocal.guardar(s, '{"a":1}', false), true);
  assert.equal(s.getItem('gp_state_v2'), '{"a":1}');
  const s2 = armazenamento();
  assert.equal(EstadoLocal.guardar(s2, '{"custos":1}', true), false);
  assert.equal(s2.getItem('gp_state_v2'), null);
});

test('com sessão não reescreve uma cópia antiga (nem a atualiza com dados da nuvem)', () => {
  const s = armazenamento({ gp_state_v2: '{"antigo":true}' });
  EstadoLocal.guardar(s, '{"nuvem":true}', true);
  assert.equal(s.getItem('gp_state_v2'), '{"antigo":true}');
});

test('limpar apaga só a cópia dos dados; as preferências (tema, menu…) ficam', () => {
  const s = armazenamento({ gp_state_v2: '{"custos":1}', gp_ui_prefs: '{"tema":"escuro"}' });
  EstadoLocal.limpar(s);
  assert.equal(s.getItem('gp_state_v2'), null);
  assert.equal(s.getItem('gp_ui_prefs'), '{"tema":"escuro"}');
});

test('ao entrar apaga a cópia antiga, exceto no caso da migração (dados locais por subir e nuvem vazia)', () => {
  assert.equal(EstadoLocal.deveLimparAoEntrar(comDados, comDados), true);   // nuvem já tem dados: a cópia é só uma fotografia antiga
  assert.equal(EstadoLocal.deveLimparAoEntrar(null, comDados), true);
  assert.equal(EstadoLocal.deveLimparAoEntrar(vazio, vazio), true);         // nada local para subir
  assert.equal(EstadoLocal.deveLimparAoEntrar(comDados, vazio), false);     // botão "Carregar dados locais para a nuvem"
  assert.equal(EstadoLocal.deveLimparAoEntrar({ recursos: [], projetos: { p1: {} } }, vazio), false);
});

test('tolera estados incompletos', () => {
  assert.equal(EstadoLocal.deveLimparAoEntrar({}, {}), true);
  assert.equal(EstadoLocal.deveLimparAoEntrar(comDados, null), false);
  assert.doesNotThrow(() => EstadoLocal.limpar(null));
  assert.equal(EstadoLocal.guardar(null, 'x', false), false);
});
