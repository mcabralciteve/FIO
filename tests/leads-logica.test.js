const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/leads-logica.js');

const listas = [
  { lista: 'estado', nome: 'Em análise', ordem: 1, ativo: true },
  { lista: 'estado', nome: 'Por qualificar', ordem: 0, ativo: true },
  { lista: 'estado', nome: 'Antigo', ordem: 2, ativo: false },
  { lista: 'mercado', nome: 'Calçado', ordem: 0, ativo: true }
];

test('código da lead: LEAD-0001', () => {
  assert.equal(L.codigo({ numero: 1 }), 'LEAD-0001');
  assert.equal(L.codigo({ numero: 123 }), 'LEAD-0123');
  assert.equal(L.codigo({ numero: null }), '');
});

test('validar: empresa e data obrigatórias; data sugerida não é anterior', () => {
  assert.match(L.validar(Object.assign(L.novo({ hoje: '2027-01-10' }), { empresa_nome: '  ' })), /empresa/i);
  assert.match(L.validar(Object.assign(L.novo({}), { empresa_nome: 'A' })), /data do contacto/i);
  assert.match(L.validar(Object.assign(L.novo({ hoje: '2027-01-10' }), { empresa_nome: 'A', data_sugerida: '2027-01-01' })), /anterior/);
  assert.equal(L.validar(Object.assign(L.novo({ hoje: '2027-01-10' }), { empresa_nome: 'A' })), '');
});

test('acompanhamento: só "para avaliação" e "qualificada"; recebe o primeiro estado da lista', () => {
  const base = Object.assign(L.novo({ hoje: '2027-01-10' }), { empresa_nome: 'A' });
  assert.equal(L.noAcompanhamento(base), false);
  assert.equal(L.noAcompanhamento({ encaminhamento: 'sem_potencial' }), false);
  assert.equal(L.noAcompanhamento({ encaminhamento: 'para_avaliacao' }), true);
  assert.equal(L.primeiroEstado(listas), 'Por qualificar');
  assert.equal(L.aplicarEstadoInicial(Object.assign({}, base, { encaminhamento: 'qualificada' }), 'Por qualificar').estado, 'Por qualificar');
  assert.equal(L.aplicarEstadoInicial(Object.assign({}, base, { encaminhamento: 'qualificada', estado: 'Em análise' }), 'Por qualificar').estado, 'Em análise');
  assert.equal(L.aplicarEstadoInicial(base, 'Por qualificar').estado, '');
});

test('opções: só as ativas por ordem, mais o valor atual da lead mesmo desativado', () => {
  assert.deepEqual(L.opcoes(listas, 'estado'), ['Por qualificar', 'Em análise']);
  assert.deepEqual(L.opcoes(listas, 'estado', 'Antigo'), ['Por qualificar', 'Em análise', 'Antigo']);
  assert.deepEqual(L.opcoes(listas, 'mercado', 'Calçado'), ['Calçado']);
});

test('prazo em atraso: só em acompanhamento e ainda não fechada', () => {
  const l = { encaminhamento: 'para_avaliacao', prazo: '2027-02-01', estado: 'Em análise' };
  assert.equal(L.atrasada(l, '2027-02-02'), true);
  assert.equal(L.atrasada(l, '2027-02-01'), false);
  assert.equal(L.atrasada(Object.assign({}, l, { estado: 'Encerrada' }), '2027-03-01'), false);
  assert.equal(L.atrasada(Object.assign({}, l, { estado: 'Sem seguimento' }), '2027-03-01'), false);
  assert.equal(L.atrasada(Object.assign({}, l, { encaminhamento: 'sem_potencial' }), '2027-03-01'), false);
});

const dados = [
  { id: '1', numero: 1, empresa_nome: 'A Sampaio', codigo_giaf: '920001', assunto: 'Ensaio novo', encaminhamento: 'qualificada', estado: 'Ganha', mercado: 'Calçado', criado_por: 'p1', responsavel_id: 'p2' },
  { id: '2', numero: 2, empresa_nome: 'Têxteis Ávila', assunto: 'Pedido de informação', encaminhamento: 'sem_potencial', criado_por: 'p1' },
  { id: '3', numero: 3, empresa_nome: 'Outra', encaminhamento: '', criado_por: 'p3' },
  { id: '4', numero: 4, empresa_nome: 'Quarta', encaminhamento: 'para_avaliacao', estado: 'Proposta enviada', oportunidade_id: 'o1' }
];

test('filtrar: texto sem acentos, código, encaminhamento e critérios', () => {
  assert.deepEqual(L.filtrar(dados, { texto: 'avila' }).map(l => l.id), ['2']);
  assert.deepEqual(L.filtrar(dados, { texto: 'lead-0003' }).map(l => l.id), ['3']);
  assert.deepEqual(L.filtrar(dados, { texto: '920001' }).map(l => l.id), ['1']);
  assert.deepEqual(L.filtrar(dados, { encaminhamento: '__acompanhamento' }).map(l => l.id), ['1', '4']);
  assert.deepEqual(L.filtrar(dados, { encaminhamento: '__vazio' }).map(l => l.id), ['3']);
  assert.deepEqual(L.filtrar(dados, { mercado: 'Calçado' }).map(l => l.id), ['1']);
  assert.deepEqual(L.filtrar(dados, { registou: 'p1' }).map(l => l.id), ['1', '2']);
  assert.deepEqual(L.filtrar(dados, { resp: 'p2' }).map(l => l.id), ['1']);
  assert.equal(L.filtrar(dados, {}).length, 4);
});

test('resumo: os indicadores do painel do piloto', () => {
  const r = L.resumo(dados);
  assert.deepEqual([r.registadas, r.semPotencial, r.paraAvaliacao, r.qualificadas, r.porClassificar, r.noAcompanhamento, r.propostasEnviadas, r.ganhas, r.comOportunidade],
    [4, 1, 1, 1, 1, 2, 1, 1, 1]);
});

test('paraGravar: apara textos, datas vazias a null e não envia o número', () => {
  const g = L.paraGravar(Object.assign(L.novo({ hoje: '2027-01-10', criado_por: 'p1' }), { empresa_nome: '  A  ', assunto: ' x ', data_sugerida: '' }));
  assert.equal(g.empresa_nome, 'A'); assert.equal(g.assunto, 'x'); assert.equal(g.data_sugerida, null); assert.equal(g.criado_por, 'p1');
  assert.ok(!('numero' in g) && !('id' in g));
  const e = L.paraGravar({ id: 'z', numero: 5, empresa_nome: 'B', data: '2027-01-10', criado_por: 'p9' });
  assert.equal(e.id, 'z'); assert.ok(!('criado_por' in e) && !('numero' in e));
});

test('rascunho da oportunidade e conta correspondente', () => {
  const l = { numero: 7, empresa_nome: 'A Sampaio', codigo_giaf: '920001', assunto: 'Ensaio novo', necessidade: 'Perceber se fazemos', oferta: 'Não associada', area_tecnica: 'Ensaios', contacto_nome: 'Miguel' };
  const o = L.paraOportunidade(l);
  assert.equal(o.titulo, 'Ensaio novo'); assert.equal(o.origem, 'Lead LEAD-0007');
  assert.ok(o.descricao.includes('Necessidade: Perceber') && o.descricao.includes('Área técnica: Ensaios') && !o.descricao.includes('Oferta BDT'));
  assert.equal(L.paraOportunidade({ empresa_nome: 'Z' }).titulo, 'Lead Z');
  const contas = [{ id: 'c1', nome: 'Outra', numero_giaf: '920001' }, { id: 'c2', nome: 'a sampaio', numero_giaf: '' }];
  assert.equal(L.contaCorrespondente(l, contas).id, 'c1');          // o GIAF ganha ao nome
  assert.equal(L.contaCorrespondente({ empresa_nome: 'A SAMPAIO' }, contas).id, 'c2');
  assert.equal(L.contaCorrespondente({ empresa_nome: 'Nada' }, contas), null);
});

test('Excel: cabeçalho e linhas com o mesmo número de colunas', () => {
  const x = L.paraExcel(dados, id => id || '');
  assert.ok(x.linhas.every(r => r.length === x.cab.length));
  assert.equal(x.linhas[0][0], 'LEAD-0001'); assert.equal(x.linhas[0][14], 'Oportunidade qualificada');
});
