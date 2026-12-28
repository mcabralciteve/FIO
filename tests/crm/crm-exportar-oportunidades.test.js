// Exportação das oportunidades — correr com: node --test tests/crm-exportar-oportunidades.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../../js/crm/crm-logica.js');

const etapas = [
  { id: 'e1', tipo_id: 't1', nome: 'Lead', categoria: 'aberta', probabilidade: 10, ordem: 1 },
  { id: 'e2', tipo_id: 't1', nome: 'Ganha', categoria: 'ganha', ordem: 5 },
  { id: 'e3', tipo_id: 't1', nome: 'Abandonada', categoria: 'perdida', ordem: 7 }
];
const ctx = () => ({
  contaPorId: new Map([['c1', { nome: 'Têxtil Ave', nif: '500100200' }]]), tipoPorId: new Map([['t1', { nome: 'Serviços' }]]),
  etapaPorId: new Map(etapas.map(e => [e.id, e])), contactoPorId: new Map([['k1', { nome: 'Ana Silva' }]]),
  motivoPorId: new Map([['m1', { nome: 'Preço' }]]), nomeRecurso: () => 'Milton', nomeEquipa: () => 'DCS',
  projetoPorId: () => ({ idInterno: '2026/765', nome: 'IFIC' }), referenciasPropostas: () => ['2026/765-01', '', '2026/765-02']
});

test('linha de exportação: campos principais resolvidos e valores simples', () => {
  const op = { id: 'o1', titulo: 'Gestão IA', conta_id: 'c1', tipo_id: 't1', etapa_id: 'e2', valor_estimado: '12000', data_prevista_fecho: '2026-06-26', data_fecho: '2026-06-20',
    inicio_previsto: '2026-07-01', duracao_meses: 6, equipa_id: 'q1', responsavel_id: 'r1', contacto_id: 'k1', origem: 'Feira', origem_notas: 'Indicada por um parceiro', referencia_giaf: '2026/765', projeto_id: 'p1' };
  const l = L.linhaExportOp(op, ctx());
  assert.equal(l.conta, 'Têxtil Ave'); assert.equal(l.nif, '500100200'); assert.equal(l.etapa, 'Ganha'); assert.equal(l.estado, 'Ganha');
  assert.equal(l.valor, 12000); assert.equal(l.prob, 1); assert.equal(l.inicio, '2026-07'); assert.equal(l.duracao, 6);
  assert.equal(l.area, 'DCS'); assert.equal(l.responsavel, 'Milton'); assert.equal(l.contacto, 'Ana Silva');
  assert.equal(l.origemNotas, 'Indicada por um parceiro');
  assert.equal(l.propostas, '2026/765-01, 2026/765-02'); assert.equal(l.projeto, '2026/765 — IFIC');
});

test('linha de exportação: em curso, abandonada e campos vazios', () => {
  const vazio = { id: 'o2', titulo: 'X', conta_id: 'c1', tipo_id: 't1', etapa_id: 'e1', valor_estimado: null };
  const l = L.linhaExportOp(vazio, ctx());
  assert.equal(l.estado, 'Em curso'); assert.equal(l.valor, 0); assert.equal(l.prob, 0.1);
  assert.equal(l.area, ''); assert.equal(l.responsavel, ''); assert.equal(l.duracao, ''); assert.equal(l.projeto, ''); assert.equal(l.motivo, '');
  const ab = L.linhaExportOp({ id: 'o3', conta_id: 'c1', tipo_id: 't1', etapa_id: 'e3', motivo_perda_id: 'm1', motivo_perda_notas: 'Caro' }, ctx());
  assert.equal(ab.estado, 'Abandonada'); assert.equal(ab.motivo, 'Preço'); assert.equal(ab.notasPerda, 'Caro');
});

test('nome do ficheiro', () => { assert.equal(L.nomeFicheiroExportOps('2026-12-18'), 'Oportunidades_20261218.xlsx'); });
