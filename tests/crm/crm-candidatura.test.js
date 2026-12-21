const test = require('node:test');
const assert = require('node:assert');
const C = require('../../js/crm/crm-logica.js');

test('I&D reconhece-se pelo nome do tipo', () => {
  assert.ok(C.ehTipoID('Projetos de I&D'));
  assert.ok(C.ehTipoID('Investigação'));
  assert.ok(!C.ehTipoID('Serviços'));
  assert.ok(!C.ehTipoID(''));
});

test('referência da candidatura: base da oportunidade + versão', () => {
  assert.strictEqual(C.baseRefCandidatura('CAND-2026-001'), 'CAND-2026-001');
  assert.strictEqual(C.baseRefCandidatura('CAND-2026-001-02'), 'CAND-2026-001');
  assert.strictEqual(C.baseRefCandidatura('2026/829-01'), '');
  assert.strictEqual(C.referenciaCandidatura('CAND-2026-001', 3), 'CAND-2026-001-03');
  assert.strictEqual(C.referenciaCandidatura(null, 1), '');
});

test('a referência de candidatura não passa por referência GIAF', () => {
  assert.strictEqual(C.baseRefProposta('CAND-2026-001-01'), '');
});
