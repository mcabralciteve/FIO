// Registo comercial (cliente + oportunidade) — correr com: node --test tests/registo-comercial.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../js/registo-comercial.js');

const contas = [{ id: 'c2', nome: 'Zeta, Lda.' }, { id: 'c1', nome: 'Alfa SA' }];
const etapas = new Map([['e1', { categoria: 'aberta' }], ['e2', { categoria: 'ganha' }], ['e3', { categoria: 'perdida' }]]);
const ops = [
  { id: 'o1', conta_id: 'c1', titulo: 'Projeto B', etapa_id: 'e1' }, { id: 'o2', conta_id: 'c1', titulo: 'Auditoria', etapa_id: 'e1' },
  { id: 'o3', conta_id: 'c1', titulo: 'Ganha já', etapa_id: 'e2' }, { id: 'o4', conta_id: 'c1', titulo: 'Perdida', etapa_id: 'e3' },
  { id: 'o5', conta_id: 'c2', titulo: 'Outra conta', etapa_id: 'e1' }, { id: 'o6', conta_id: 'c1', titulo: 'Sem etapa conhecida', etapa_id: 'xx' }
];

test('contas por nome; oportunidades só as abertas da conta (etapa desconhecida conta como aberta)', () => {
  assert.deepEqual(R.contasOrdenadas(contas).map(c => c.nome), ['Alfa SA', 'Zeta, Lda.']);
  assert.deepEqual(R.oportunidadesAbertas('c1', ops, etapas).map(o => o.titulo), ['Auditoria', 'Projeto B', 'Sem etapa conhecida']);
  assert.deepEqual(R.oportunidadesAbertas('c2', ops, etapas).map(o => o.id), ['o5']);
  assert.deepEqual(R.oportunidadesAbertas('zz', ops, etapas), []);
});

test('resolver: sem associação, cliente do CRM, oportunidade do CRM, texto livre', () => {
  const vazio = { crmContaId: null, crmOportunidadeId: null, cliente: '', oportunidadeTexto: '' };
  assert.deepEqual(R.resolver({ conta: '' }, contas, ops), vazio);
  assert.deepEqual(R.resolver({ conta: 'c1', op: '' }, contas, ops), { crmContaId: 'c1', crmOportunidadeId: null, cliente: 'Alfa SA', oportunidadeTexto: '' });
  assert.deepEqual(R.resolver({ conta: 'c1', op: 'o2' }, contas, ops), { crmContaId: 'c1', crmOportunidadeId: 'o2', cliente: 'Alfa SA', oportunidadeTexto: 'Auditoria' });
  assert.deepEqual(R.resolver({ conta: 'c1', op: R.OUTRA, opTxt: '  Nova ideia ' }, contas, ops), { crmContaId: 'c1', crmOportunidadeId: null, cliente: 'Alfa SA', oportunidadeTexto: 'Nova ideia' });
  assert.deepEqual(R.resolver({ conta: R.OUTRO, clienteTxt: ' Cliente Novo ', opTxt: 'Feira' }, contas, ops), { crmContaId: null, crmOportunidadeId: null, cliente: 'Cliente Novo', oportunidadeTexto: 'Feira' });
  // uma oportunidade de OUTRA conta nunca é aceite, nem uma conta que já não existe
  assert.equal(R.resolver({ conta: 'c1', op: 'o5' }, contas, ops).crmOportunidadeId, null);
  assert.deepEqual(R.resolver({ conta: 'apagada' }, contas, ops), vazio);
});

test('estado inicial ao editar: oportunidade, só cliente, ou texto livre', () => {
  assert.deepEqual(R.estadoInicial({}, contas, ops), { conta: '', op: '', clienteTxt: '', opTxt: '' });
  assert.deepEqual(R.estadoInicial({ crmOportunidadeId: 'o2' }, contas, ops), { conta: 'c1', op: 'o2', clienteTxt: '', opTxt: '' });
  assert.deepEqual(R.estadoInicial({ crmContaId: 'c2' }, contas, ops), { conta: 'c2', op: '', clienteTxt: '', opTxt: '' });
  assert.deepEqual(R.estadoInicial({ crmContaId: 'c2', oportunidadeTexto: 'Ideia' }, contas, ops), { conta: 'c2', op: R.OUTRA, clienteTxt: '', opTxt: 'Ideia' });
  // ligações que já não existem (oportunidade apagada) → cai para o texto guardado no registo
  assert.deepEqual(R.estadoInicial({ crmOportunidadeId: 'apagada', cliente: 'Alfa SA', oportunidadeTexto: 'Auditoria' }, contas, ops),
    { conta: R.OUTRO, op: '', clienteTxt: 'Alfa SA', opTxt: 'Auditoria' });
});

test('sem acesso ao CRM: texto livre; se nada mudou, mantém as ligações já existentes', () => {
  const ini = { crmContaId: 'c1', crmOportunidadeId: 'o2', cliente: 'Alfa SA', oportunidadeTexto: 'Auditoria' };
  assert.deepEqual(R.resolverTexto('Alfa SA', 'Auditoria', ini), ini);
  assert.deepEqual(R.resolverTexto('Alfa SA', 'Outra coisa', ini), { crmContaId: null, crmOportunidadeId: null, cliente: 'Alfa SA', oportunidadeTexto: 'Outra coisa' });
  assert.deepEqual(R.resolverTexto('  ', '', {}), { crmContaId: null, crmOportunidadeId: null, cliente: '', oportunidadeTexto: '' });
});

test('rótulo e horas associadas a uma oportunidade / conta', () => {
  assert.equal(R.rotulo({ cliente: 'Alfa', oportunidadeTexto: 'Auditoria' }), 'Alfa — Auditoria');
  assert.equal(R.rotulo({ cliente: 'Alfa' }), 'Alfa'); assert.equal(R.rotulo({}), '');
  const regs = [{ pessoa: 'Ana', horas: 3, crmOportunidadeId: 'o2', crmContaId: 'c1' }, { pessoa: 'Bruno', horas: '1.5', crmOportunidadeId: 'o2', crmContaId: 'c1' },
    { pessoa: 'Ana', horas: 2, crmOportunidadeId: null, crmContaId: 'c1' }, { pessoa: 'Cris', horas: 9, crmOportunidadeId: 'o5', crmContaId: 'c2' }];
  assert.deepEqual(R.horasAssociadas(regs, { oportunidadeId: 'o2' }), { horas: 4.5, pessoas: [{ pessoa: 'Ana', horas: 3 }, { pessoa: 'Bruno', horas: 1.5 }] });
  assert.equal(R.horasAssociadas(regs, { contaId: 'c1' }).horas, 6.5);          // a conta inclui os registos só com o cliente
  assert.equal(R.horasAssociadas(regs, {}).horas, 0);
});

test('sem acesso ao CRM: usa a lista da área e não perde a ligação de um registo que já não vem nela', () => {
  const resposta = { contas: [{ id: 'c1', nome: 'Alfa SA' }], oportunidades: [{ id: 'o1', conta_id: 'c1', titulo: 'Auditoria', etapa: 'Lead' }] };
  const novo = R.dasOpcoes(resposta, {});
  assert.deepEqual(R.oportunidadesAbertas('c1', novo.oportunidades, novo.etapas).map(o => o.id), ['o1']);
  assert.equal(novo.etapas.get(novo.oportunidades[0].etapa_id).nome, 'Lead');
  assert.deepEqual(R.resolver({ conta: 'c1', op: 'o1' }, novo.contas, novo.oportunidades), { crmContaId: 'c1', crmOportunidadeId: 'o1', cliente: 'Alfa SA', oportunidadeTexto: 'Auditoria' });
  // registo antigo com um cliente de outra área e uma oportunidade já fechada
  const reg = { crmContaId: 'c9', crmOportunidadeId: 'o9', cliente: 'Fora SA', oportunidadeTexto: 'Já fechada' };
  const d = R.dasOpcoes(resposta, reg);
  const sel = R.estadoInicial(reg, d.contas, d.oportunidades);
  assert.deepEqual(sel, { conta: 'c9', op: 'o9', clienteTxt: '', opTxt: '' });
  assert.deepEqual(R.resolver(sel, d.contas, d.oportunidades), reg);
  assert.deepEqual(R.oportunidadesAbertas('c9', d.oportunidades, d.etapas).map(o => o.titulo), ['Já fechada']);
  // área sem nada (ou resposta vazia)
  assert.deepEqual(R.dasOpcoes(null, null).contas, []);
});

test('associacaoDoTipo: candidatura, comercial ou nenhuma', () => {
  const L = require('../js/registo-comercial.js');
  assert.equal(L.associacaoDoTipo({ candidatura: true, comercial: true }), 'candidatura');
  assert.equal(L.associacaoDoTipo({ comercial: true }), 'comercial');
  assert.equal(L.associacaoDoTipo({ candidatura: true, criaAusencia: true }), '');
  assert.equal(L.associacaoDoTipo({ candidatura: true, requerProjeto: true }), '');
  assert.equal(L.associacaoDoTipo(null), '');
});
test('candidaturas: só I&D em curso, e a do registo editado nunca se perde', () => {
  const L = require('../js/registo-comercial.js');
  const etapas = new Map([['a', { categoria: 'aberta' }], ['g', { categoria: 'ganha' }]]);
  const ops = [
    { id: '1', titulo: 'Zeta', tipo_id: 'id', etapa_id: 'a', conta_id: 'c1', referencia_candidatura: 'CAND-2026-001' },
    { id: '2', titulo: 'Fechada', tipo_id: 'id', etapa_id: 'g', conta_id: 'c1' },
    { id: '3', titulo: 'Serviço', tipo_id: 's', etapa_id: 'a', conta_id: 'c1' },
    { id: '4', titulo: 'Alfa', tipo_id: 'id', etapa_id: 'a', conta_id: null }
  ];
  const lista = L.candidaturasDoCrm(ops, [{ id: 'c1', nome: 'Cliente X' }], etapas, o => o.tipo_id === 'id');
  assert.deepEqual(L.candidaturasParaEscolher(lista).map(o => o.id), ['4', '1']);
  assert.equal(L.rotuloCandidatura(lista[0]), 'Zeta · Cliente X · CAND-2026-001');
  const reg = { crmOportunidadeId: '2', crmContaId: 'c1', cliente: 'Cliente X', oportunidadeTexto: 'Fechada' };
  const comA = L.candidaturasParaEscolher(lista, reg);
  assert.deepEqual(L.resolverCandidatura('2', comA), reg);
  assert.deepEqual(L.resolverCandidatura('4', comA), { crmContaId: null, crmOportunidadeId: '4', cliente: '', oportunidadeTexto: 'Alfa' });
  assert.equal(L.resolverCandidatura('', comA), null);
  assert.equal(L.resolverCandidatura('1', null), null);
});
