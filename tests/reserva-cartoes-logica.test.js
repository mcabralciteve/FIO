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
