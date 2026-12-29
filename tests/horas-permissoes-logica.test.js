const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../js/horas-permissoes-logica.js');
const PessoasLogica = require('../js/pessoas-logica.js');

// Departamento D1 (diretor "dir") com as equipas E1 (líder "tl") e E2; D2 com a equipa E3.
const estado = {
  departamentos: [{ id: 'D1', nome: 'Um', diretorId: 'dir' }, { id: 'D2', nome: 'Dois', diretorId: null }],
  equipas: [{ id: 'E1', departamentoId: 'D1', liderId: 'tl' }, { id: 'E2', departamentoId: 'D1', liderId: null }, { id: 'E3', departamentoId: 'D2', liderId: null }],
  recursos: [
    { id: 'dir', equipaId: null }, { id: 'tl', equipaId: 'E1' }, { id: 'a', equipaId: 'E1' }, { id: 'b', equipaId: 'E2' },
    { id: 'semEquipa', equipaId: null, departamentoId: 'D1' }, { id: 'gp', equipaId: 'E3' }, { id: 'c', equipaId: 'E3' }
  ],
  projetos: {
    P1: { id: 'P1', gestorId: 'gp', tarefas: [{ recursoIds: ['a'] }, { recursoIds: ['a', 'b'] }] },
    P2: { id: 'P2', gestorId: 'outro', tarefas: [{ recursoIds: ['a', 'gp'] }] }
  }
};
const amb = (meuRecursoId, admin) => H.ambito(estado, { meuRecursoId, admin }, PessoasLogica);
const nomes = a => H.pessoas(a, estado.recursos).map(r => r.id).sort();

test('o próprio vê e regista só as suas horas', () => {
  const a = amb('c');
  assert.deepEqual(nomes(a), ['c']);
  assert.ok(H.podeVer(a, 'c', 'P1') && H.podeVer(a, 'c', null) && H.podeRegistar(a, 'c', null));
  assert.ok(!H.podeVer(a, 'gp', null) && !H.podeRegistar(a, 'a', 'P1'));
});
test('team leader: toda a equipa, em qualquer projeto, e mais ninguém', () => {
  const a = amb('tl');
  assert.deepEqual(nomes(a), ['a', 'tl']);
  assert.ok(H.podeRegistar(a, 'a', 'P1') && H.podeRegistar(a, 'a', null) && H.podeVer(a, 'a', 'P2'));
  assert.ok(!H.podeVer(a, 'b', 'P1') && !H.podeRegistar(a, 'b', null));
});
test('diretor: todo o departamento, também quem não tem equipa', () => {
  const a = amb('dir');
  assert.deepEqual(nomes(a), ['a', 'b', 'dir', 'semEquipa', 'tl']);
  assert.ok(H.podeRegistar(a, 'semEquipa', null) && !H.podeVer(a, 'c', null));
});
test('gestor de projeto: só as horas dos projetos que gere', () => {
  const a = amb('gp');
  assert.deepEqual(nomes(a), ['a', 'b', 'gp']);
  assert.ok(H.podeVer(a, 'a', 'P1') && H.podeRegistar(a, 'b', 'P1'));
  assert.ok(!H.podeVer(a, 'a', null) && !H.podeRegistar(a, 'a', null), 'férias e formação ficam de fora');
  assert.ok(!H.podeVer(a, 'a', 'P2') && !H.podeRegistar(a, 'a', 'P2'), 'projeto alheio, mesmo participando nele');
  assert.ok(H.podeVer(a, 'c', 'P1'), 'horas no projeto de quem já não está nas tarefas');
  assert.ok(!H.podeRegistar(a, 'c', 'P1'), 'mas não se registam novas');
  assert.ok(H.podeVer(a, 'gp', 'P2') && H.podeRegistar(a, 'gp', null), 'as suas próprias, todas');
});
test('gestor adicional do projeto conta como gestor', () => {
  const e = { ...estado, projetos: { P3: { id: 'P3', gestorId: 'x', gestorIds: ['x', 'c'], tarefas: [{ recursoIds: ['b'] }] } } };
  assert.ok(H.podeRegistar(H.ambito(e, { meuRecursoId: 'c' }, PessoasLogica), 'b', 'P3'));
});
test('papéis somam-se', () => {
  const e = { ...estado, projetos: { P1: { ...estado.projetos.P1, gestorId: 'tl' } } };
  const a = H.ambito(e, { meuRecursoId: 'tl' }, PessoasLogica);
  assert.ok(H.podeVer(a, 'a', null) && H.podeVer(a, 'b', 'P1') && !H.podeVer(a, 'b', null));
});
test('administrador tudo; conta sem pessoa associada nada', () => {
  const adm = amb(null, true), nada = amb(null, false);
  assert.equal(H.pessoas(adm, estado.recursos).length, estado.recursos.length);
  assert.ok(H.podeVer(adm, undefined, null) && H.podeRegistar(adm, 'c', 'P2'));
  assert.deepEqual(nomes(nada), []);
  assert.ok(!H.podeVer(nada, undefined, null) && !H.podeRegistar(nada, undefined, 'P1'));
});
