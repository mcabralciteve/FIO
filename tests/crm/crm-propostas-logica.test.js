const { test } = require('node:test');
const assert = require('node:assert/strict');
const L = require('../../js/crm/crm-propostas-logica.js');

const prop = (estado, extra) => Object.assign({ id: 'p1', estado, data_envio: null, criado_em: '2026-01-01T00:00:00Z' }, extra);
const acao = (p, para, ctx) => (L.aoLargar(p, para, ctx) || {}).acao;

test('colunas: todos os estados, pela ordem, com total e as mais recentes primeiro', () => {
  const c = L.colunas([
    prop('enviada', { id: 'a', data_envio: '2026-02-01', v: 100 }), prop('enviada', { id: 'b', data_envio: '2026-03-01', v: 50 }), prop('rascunho', { id: 'c', v: 0 })
  ], p => p.v);
  assert.deepEqual(c.map(x => x.estado), ['rascunho', 'enviada', 'aceite', 'rejeitada', 'expirada', 'anulada']);
  assert.deepEqual(c[1].propostas.map(p => p.id), ['b', 'a']);
  assert.equal(c[1].total, 150);
  assert.deepEqual(c[2], { estado: 'aceite', propostas: [], total: 0 });
});

test('largar na mesma coluna, ou numa que não existe, não faz nada', () => {
  assert.equal(L.aoLargar(prop('enviada'), 'enviada'), null);
  assert.equal(L.aoLargar(prop('enviada'), 'xpto'), null);
  assert.equal(L.aoLargar(null, 'enviada'), null);
});

test('rascunho → enviada abre a ação, mas só para a proposta em vigor', () => {
  assert.equal(acao(prop('rascunho'), 'enviada', { vigenteEnvioId: 'p1' }), 'enviar');
  assert.equal(acao(prop('rascunho'), 'enviada', { vigenteEnvioId: 'p2' }), 'recusar');
});

test('voltar a enviada só se já tinha sido enviada, com orçamento enviado', () => {
  const ja = { data_envio: '2026-02-01' };
  assert.equal(acao(prop('rejeitada', ja), 'enviada', { orcamentoEnviado: true }), 'gravar');
  assert.equal(acao(prop('rejeitada', ja), 'enviada', { orcamentoEnviado: false }), 'recusar');
  assert.equal(acao(prop('aceite'), 'enviada', { orcamentoEnviado: true }), 'recusar');
  assert.equal(acao(prop('anulada', ja), 'enviada', { orcamentoEnviado: true }), 'recusar');
});

test('aceite, rejeitada e expirada só depois de enviada', () => {
  for (const para of ['aceite', 'rejeitada', 'expirada']) {
    assert.equal(acao(prop('enviada'), para), 'gravar');
    assert.equal(acao(prop('rascunho'), para), 'recusar');
    assert.equal(acao(prop('anulada'), para), 'recusar');
  }
});

test('a rascunho voltam as rejeitadas, expiradas e anuladas; as enviadas e aceites não', () => {
  for (const de of ['rejeitada', 'expirada', 'anulada']) assert.equal(acao(prop(de), 'rascunho'), 'gravar');
  for (const de of ['enviada', 'aceite']) assert.equal(acao(prop(de), 'rascunho'), 'recusar');
});

test('anulada nunca se escolhe à mão, e a recusa usa o nome certo', () => {
  for (const de of ['rascunho', 'enviada', 'aceite']) assert.equal(acao(prop(de), 'anulada'), 'recusar');
  assert.match(L.aoLargar(prop('enviada'), 'anulada', { nome: 'candidatura' }).texto, /candidatura/);
});

test('cartões: cliente, oportunidade e diretório são obrigatórios; a faturação só se estiver mal preenchida', () => {
  assert.deepEqual(L.faltasNova({}).map(f => f.texto), ['Cliente', 'Oportunidade', 'Diretório']);
  assert.deepEqual(L.faltasNova({ contaId: 'c', oportunidadeId: 'o', caminho: '  ' }).map(f => f.cartao), ['documento']);
  assert.deepEqual(L.faltasNova({ contaId: 'c', oportunidadeId: 'o', caminho: 'https://x' }), []);
  assert.deepEqual(L.faltasNova({ contaId: 'c', oportunidadeId: 'o', caminho: 'x', erroPlano: 'Soma 120%.' }), [{ cartao: 'faturacao', texto: 'Soma 120%' }]);
  assert.equal(L.vizinho('oportunidade', 1), 'documento');
  assert.equal(L.vizinho('faturacao', 1), '');
});

test('enviar ou aceitar exige nº GIAF e faturação a 100%', () => {
  const ok = { refGiaf: '2026/1-01', plano: [{ pct: 33.3 }, { pct: 66.7 }] };
  assert.deepEqual(L.faltasParaAvancar(ok), []);
  assert.match(L.faltasParaAvancar(Object.assign({}, ok, { refGiaf: ' ' })).join(), /GIAF/);
  assert.match(L.faltasParaAvancar(Object.assign({}, ok, { plano: [] })).join(), /definir a faturação/);
  assert.match(L.faltasParaAvancar(Object.assign({}, ok, { plano: [{ pct: 50 }] })).join(), /soma 50%/);
  assert.equal(L.faltasParaAvancar({ plano: [] }).length, 2);
  assert.deepEqual(L.faltasParaAvancar({ refGiaf: 'x', semPlano: true }), []);
  assert.deepEqual(L.faltasParaAvancar({ candidatura: true }), []);
});

test('a ficha só impede ao mudar para enviada/aceite, ou ao estragar uma que estava completa', () => {
  assert.equal(L.impedeGravar('enviada', 'aceite', ['x'], ['x']), true);
  assert.equal(L.impedeGravar('enviada', 'enviada', ['x'], ['x']), false);   // antiga incompleta
  assert.equal(L.impedeGravar('enviada', 'enviada', [], ['x']), true);
  assert.equal(L.impedeGravar('enviada', 'aceite', ['x'], []), false);
  assert.equal(L.impedeGravar('enviada', 'rejeitada', ['x'], ['x']), false);
  assert.equal(L.impedeGravar('rascunho', 'rascunho', [], ['x']), false);
});

test('estados na ficha: os que o quadro deixa gravar; sem etapa de envio (I&D) a resposta regista-se do rascunho', () => {
  assert.deepEqual(L.estadosNaFicha(prop('rascunho'), {}), ['rascunho']);
  assert.deepEqual(L.estadosNaFicha(prop('enviada'), {}), ['enviada', 'aceite', 'rejeitada', 'expirada']);
  assert.deepEqual(L.estadosNaFicha(prop('rascunho'), { semEtapaEnvio: true }), ['rascunho', 'aceite', 'rejeitada', 'expirada']);
  assert.equal(acao(prop('rascunho'), 'enviada', { semEtapaEnvio: true, vigenteEnvioId: 'p1' }), 'recusar');
});

test('passar a ganha: a enviada passa a aceite; rascunho, falta de proposta ou o que falta à proposta bloqueiam', () => {
  const g = (l, ctx) => L.aoGanhar(l, Object.assign({ faltasDe: () => [] }, ctx));
  const env = prop('enviada', { id: 'e', versao: 1 }), ras = prop('rascunho', { id: 'r', versao: 2 }), ace = prop('aceite', { id: 'a', versao: 1 });
  let r = g([env]);
  assert.deepEqual([r.ok, r.aceitar, r.proposta.id], [true, true, 'e']);
  r = g([ace, prop('anulada', { id: 'x', versao: 3 })]);
  assert.deepEqual([r.ok, r.aceitar, r.proposta.id], [true, false, 'a']);
  assert.match(g([ras]).erros.join(), /ainda está em rascunho/);
  assert.match(g([env, ras]).erros.join(), /outra proposta em rascunho \(v2\)/);
  assert.match(g([ace, ras]).erros.join(), /outra proposta em rascunho/);
  assert.match(g([]).erros.join(), /Falta uma proposta/);
  assert.equal(g([prop('rejeitada')]).ok, false);
  assert.deepEqual(g([env], { faltasDe: () => ['Falta o nº GIAF'] }).erros, ['Falta o nº GIAF']);
  assert.equal(g([ace], { faltasDe: () => ['x'] }).ok, true);
  r = g([ras], { semEtapaEnvio: true });
  assert.deepEqual([r.ok, r.aceitar], [true, true]);
});

test('ganhas por regularizar: diz o que falta', () => {
  const f = (...e) => L.porRegularizar(e.map(x => prop(x)));
  assert.equal(f('aceite', 'rejeitada'), '');
  assert.equal(f('rascunho'), 'Proposta em rascunho');
  assert.equal(f('enviada'), 'Proposta enviada, por aceitar');
  assert.equal(f('aceite', 'rascunho'), 'Outra proposta em rascunho');
  assert.equal(f('rejeitada'), 'Sem proposta aceite');
  assert.equal(f(), 'Sem proposta');
});

test('numa ganha com proposta aceite não se tira a aceite nem se reativam rascunhos', () => {
  const ctx = { ganhaComAceite: true };
  assert.equal(acao(prop('aceite'), 'rejeitada', ctx), 'recusar');
  assert.equal(acao(prop('anulada'), 'rascunho', ctx), 'recusar');
  assert.equal(acao(prop('enviada'), 'rejeitada', ctx), 'gravar');
});
