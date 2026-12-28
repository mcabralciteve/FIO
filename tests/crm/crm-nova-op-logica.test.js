const { test } = require('node:test');
const assert = require('node:assert/strict');
const L = require('../../js/crm/crm-nova-op-logica.js');
const CC = require('../../js/crm/crm-catalogos-logica.js');

const ETAPAS = [
  { id: 'e1', tipo_id: 't1', nome: 'Lead', ordem: 0, categoria: 'aberta', marco: null },
  { id: 'e2', tipo_id: 't1', nome: 'Enviada', ordem: 1, categoria: 'aberta', marco: 'proposta_enviada' },
  { id: 'e3', tipo_id: 't1', nome: 'Perdida', ordem: 2, categoria: 'perdida', marco: null }
];
const CTX = { etapas: ETAPAS, hojeISO: '2026-12-28' };
const OK = { titulo: 'Ensaio', contaId: 'c1', tipoId: 't1', etapaId: 'e1', fecho: '2027-02-01', responsavelId: 'p1', refGiaf: '2026/', erroEstimativa: '' };
const textos = d => L.faltas(Object.assign({}, OK, d), CTX).map(f => `${f.cartao}: ${f.texto}`);

test('com o obrigatório preenchido não falta nada, mesmo sem abrir os cartões opcionais', () => {
  assert.deepEqual(textos({}), []);
});
test('diz o que falta e em que cartão, pela ordem dos cartões', () => {
  assert.deepEqual(textos({ titulo: '  ', contaId: '', erroEstimativa: 'Escolhe o mercado.' }),
    ['oportunidade: Título', 'oportunidade: Conta', 'estimativa: Escolhe o mercado']);
});
test('tipo, etapa, data prevista de fecho e responsável são obrigatórios', () => {
  assert.deepEqual(textos({ tipoId: '', etapaId: '', fecho: '', responsavelId: '' }),
    ['oportunidade: Tipo', 'oportunidade: Etapa', 'oportunidade: Data prevista de fecho', 'oportunidade: Responsável']);
});
test('numa oportunidade existente, o fecho e o responsável não se apagam; as antigas sem eles continuam a gravar-se', () => {
  const cheia = { data_prevista_fecho: '2027-02-01', responsavel_id: 'p1' }, vazia = { data_prevista_fecho: null, responsavel_id: null };
  assert.equal(L.erroAoLimpar(cheia, Object.assign({}, cheia, { data_prevista_fecho: null })), 'A data prevista de fecho é obrigatória.');
  assert.equal(L.erroAoLimpar(cheia, Object.assign({}, cheia, { responsavel_id: null })), 'O responsável comercial é obrigatório.');
  assert.equal(L.erroAoLimpar(cheia, Object.assign({}, cheia, { responsavel_id: 'p2' })), '');
  assert.equal(L.erroAoLimpar(vazia, vazia), '');
});
test('etapa: tem de ser do tipo, anterior à proposta enviada, e a perda pede motivo', () => {
  assert.deepEqual(textos({ tipoId: 't2' }), ['oportunidade: Etapa']);
  assert.deepEqual(textos({ etapaId: 'e2' }), ['oportunidade: Etapa anterior a «Enviada»']);
  assert.deepEqual(textos({ etapaId: 'e3' }), ['oportunidade: Motivo da perda']);
  assert.deepEqual(textos({ etapaId: 'e3', motivoId: 'm1' }), []);
});
test('referência GIAF, data do contacto e próximo passo: opcionais, mas têm de fazer sentido', () => {
  assert.deepEqual(textos({ refGiaf: '2026/829', dataContacto: '2026-12-28', proximo: 'Ligar', proximoData: '2027-01-04' }), []);
  assert.deepEqual(textos({ refGiaf: 'abc' }), ['oportunidade: Referência GIAF no formato AAAA/NNN']);
  assert.deepEqual(textos({ dataContacto: '2026-12-29' }), ['origem: A data do contacto não pode ser no futuro']);
  assert.deepEqual(textos({ proximoData: '2027-01-04' }), ['proximo: Indica o próximo passo, ou limpa a data']);
});
test('vizinho percorre os cartões e para nas pontas', () => {
  assert.equal(L.vizinho('oportunidade', 1), 'origem');
  assert.equal(L.vizinho('oportunidade', -1), '');
  assert.equal(L.vizinho('proximo', 1), '');
});

test('primeiro contacto: só existe com data; leva a origem no resumo', () => {
  const op = { id: 'o1', conta_id: 'c1', contacto_id: '', titulo: 'Ensaio', descricao: '', origem: 'Parceiro' };
  assert.equal(L.primeiroContacto(op, ''), null);
  assert.deepEqual(L.primeiroContacto(op, '2026-12-20'),
    { conta_id: 'c1', contacto_id: null, oportunidade_id: 'o1', tipo: 'outro', data: '2026-12-20', resumo: 'Primeiro contacto (origem: Parceiro): Ensaio' });
  assert.equal(L.primeiroContacto(Object.assign({}, op, { origem: '', descricao: 'Pediu preço' }), '2026-12-20').resumo, 'Primeiro contacto: Pediu preço');
});

const EQUIPAS = [{ id: 'q1', nome: 'Têxtil', departamentoId: 'd1', liderId: 'p1' }, { id: 'q2', nome: 'Digital', departamentoId: 'd2' }];
const DEPS = [{ id: 'd1', nome: 'Laboratórios' }, { id: 'd2', nome: 'Inovação' }];
const PESSOAS = [{ id: 'p1', nome: 'Pessoa Um', equipaId: 'q1', deptIds: ['d1'] }, { id: 'p2', nome: 'Pessoa Dois', equipaId: 'q2', deptIds: ['d2', 'd1'] }];
const procura = f => L.filtrarPessoas(PESSOAS, f, EQUIPAS, DEPS).map(p => p.id);
test('procurar responsável por nome, área ou departamento, sem acentos', () => {
  assert.deepEqual(procura({}), ['p1', 'p2']);
  assert.deepEqual(procura({ texto: 'textil pessoa' }), ['p1']);
  assert.deepEqual(procura({ texto: 'inovacao' }), ['p2']);
  assert.deepEqual(procura({ departamentoId: 'd1' }), ['p1', 'p2']);
  assert.deepEqual(procura({ departamentoId: 'd1', equipaId: 'q2' }), ['p2']);
  assert.deepEqual(procura({ texto: 'ninguém' }), []);
});
test('avisa quem deixa de poder alterar: nem o próprio, nem o superior, nem o administrador', () => {
  const ctx = { podeEditar: true, admin: false, meuId: 'p2', recursos: [{ id: 'p1', equipaId: 'q1' }, { id: 'p2', equipaId: 'q2' }], equipas: EQUIPAS, departamentos: DEPS, agora: Date.now() };
  assert.equal(L.perdeEdicao(null, 'p1', ctx), true);
  assert.equal(L.perdeEdicao(null, 'p2', ctx), false);
  assert.equal(L.perdeEdicao(null, '', ctx), false);
  assert.equal(L.perdeEdicao({ id: 'o1', criado_por_id: 'p1' }, '', ctx), true);
  assert.equal(L.perdeEdicao(null, 'p1', Object.assign({}, ctx, { admin: true })), false);
  assert.equal(L.perdeEdicao(null, 'p2', Object.assign({}, ctx, { meuId: 'p1' })), true);
  assert.equal(L.perdeEdicao(null, 'p1', Object.assign({}, ctx, { meuId: 'p3', departamentos: [{ id: 'd1', diretorId: 'p3' }] })), false);
});

test('valor escrito na lista: passa para a única linha da estimativa; com várias (ou nenhuma) não há onde o pôr', () => {
  const a = { id: 'l1', departamento_id: 'd1', equipa_id: 'q1', valor: 10 }, b = { id: 'l2', departamento_id: 'd2', equipa_id: 'q2', valor: 5 };
  assert.deepEqual(CC.linhasComValor([a], 25), [Object.assign({}, a, { valor: 25 })]);
  assert.equal(CC.linhasComValor([a, b], 25), null);
  assert.equal(CC.linhasComValor([], 25), null);
});
