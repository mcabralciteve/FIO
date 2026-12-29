const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/reserva-cartoes-logica.js');

const completo = {
  tipo: 'projeto', projetoId: 'p1', projetoOutro: false, nomeProjeto: '', justificacao: 'Reunião', empresa: 'Empresa Exemplo', localidade: 'Porto',
  dataInicio: '2027-01-12', horaInicio: '09:00', dataFim: '2027-01-12', horaFim: '13:00', distanciaKm: '70', numPessoas: '1', dataPedido: '2026-12-29'
};
const textos = d => L.faltas({ ...completo, ...d }).map(f => `${f.cartao}: ${f.texto}`);

test('os cartões percorrem-se por ordem', () => {
  assert.equal(L.vizinho('motivo', 1), 'destino');
  assert.equal(L.vizinho('motivo', -1), '');
  assert.equal(L.vizinho('conferir', 1), '');
});

test('com o obrigatório preenchido não falta nada', () => assert.deepEqual(textos({}), []));

test('num pedido novo, as pessoas e a data do pedido já vêm preenchidas', () => {
  const f = L.faltas({ numPessoas: '1', dataPedido: '2026-12-29' });
  assert.deepEqual([...new Set(f.map(x => x.cartao))], ['motivo', 'destino']);
  assert.equal(f.length, 9);
});

test('o projeto só é preciso quando se associa a um projeto', () => {
  assert.deepEqual(textos({ projetoId: '' }), ['motivo: Projeto']);
  assert.deepEqual(textos({ projetoId: '__outro__', projetoOutro: true }), ['motivo: Nome do projeto']);
  assert.deepEqual(textos({ projetoId: '__outro__', projetoOutro: true, nomeProjeto: 'Novo' }), []);
  assert.deepEqual(textos({ tipo: 'interna', projetoId: '' }), []);
});

test('o fim tem de ser depois do início', () => {
  const erro = ['destino: O fim tem de ser depois do início'];
  assert.deepEqual(textos({ horaFim: '09:00' }), erro);
  assert.deepEqual(textos({ dataFim: '2027-01-11' }), erro);
  assert.deepEqual(textos({ dataFim: '2027-01-13', horaFim: '08:00' }), []);
});

test('a distância é um número inteiro e as pessoas vão de 1 a 9', () => {
  assert.deepEqual(textos({ distanciaKm: '-5' }), ['destino: Distância em km, sem casas decimais']);
  assert.deepEqual(textos({ distanciaKm: '0' }), []);
  ['', '0', '10', '1.5'].forEach(n => assert.deepEqual(textos({ numPessoas: n }), ['pessoas: Nº de pessoas (de 1 a 9)']));
});

test('datas por defeito: 09:00, o mesmo dia e 4 horas depois', () => {
  const vazio = { dataInicio: '2027-01-12', horaInicio: '', dataFim: '', horaFim: '' };
  const r = L.preencherDatas(vazio, {}, 'data');
  assert.deepEqual(r.valores, { dataInicio: '2027-01-12', horaInicio: '09:00', dataFim: '2027-01-12', horaFim: '13:00' });
  // o que a app pôs acompanha as mudanças do início
  assert.deepEqual(L.preencherDatas({ ...r.valores, dataInicio: '2027-01-20' }, r.auto, 'data').valores, { dataInicio: '2027-01-20', horaInicio: '09:00', dataFim: '2027-01-20', horaFim: '13:00' });
  assert.equal(L.preencherDatas({ ...r.valores, horaInicio: '14:30' }, r.auto, 'hora').valores.horaFim, '18:30');
  const noite = L.preencherDatas({ ...r.valores, horaInicio: '22:00' }, r.auto, 'hora').valores;
  assert.deepEqual([noite.dataFim, noite.horaFim], ['2027-01-13', '02:00']);
});

test('datas por defeito: o que a pessoa escreveu fica, salvo um fim anterior ao início', () => {
  const auto = { horaInicio: '09:00', dataFim: '2027-01-12', horaFim: '13:00' };
  const d = { dataInicio: '2027-01-14', horaInicio: '08:00', dataFim: '2027-01-15', horaFim: '18:00' };
  assert.deepEqual(L.preencherDatas(d, auto, 'data').valores, d);
  assert.deepEqual(L.preencherDatas({ ...d, dataInicio: '2027-01-20' }, auto, 'data').valores, { ...d, dataInicio: '2027-01-20', dataFim: '2027-01-20' });
  const semData = { dataInicio: '', horaInicio: '10:00', dataFim: '', horaFim: '' };
  assert.deepEqual(L.preencherDatas(semData, {}, 'hora').valores, semData);
  assert.equal(L.preencherDatas({ ...d, horaInicio: '' }, auto, 'hora').valores.horaInicio, '');
});
