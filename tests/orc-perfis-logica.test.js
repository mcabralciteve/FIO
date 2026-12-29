// Perfis de orçamento — correr com: node --test tests/orc-perfis-logica.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/orc-perfis-logica.js');
const O = require('../js/orcamento-logica.js');
const S = require('../js/sugestao-gantt-logica.js');

const linhas = [
  { id: 'c', nome: 'Consultor', senioridade: 'Sénior', preco_venda: '65', ordem: 2, ativo: true },
  { id: 't', nome: 'Técnico', senioridade: 'Júnior', preco_venda: 38, ordem: 1, ativo: true },
  { id: 't2', nome: 'Técnico', senioridade: 'Sénior', preco_venda: 46, ordem: 9, ativo: false }
];
const lista = () => P.normalizar(linhas, [{ perfil_id: 'c', preco_custo: '32' }, { perfil_id: 't', preco_custo: 0 }]);

test('normalizar: custo só para quem o vê, e as senioridades do mesmo perfil ficam juntas', () => {
  const l = lista();
  assert.deepEqual(l.map(P.rotulo, P), ['Técnico Júnior', 'Técnico Sénior', 'Consultor Sénior']);
  assert.deepEqual(l.map(p => [p.precoCusto, p.custoOculto]), [[0, false], [0, true], [32, false]]);
  assert.equal(P.margemPct(l[1]), null);
  assert.ok(Math.abs(P.margemPct(l[2]) - 33 / 65) < 1e-9);
});

test('escolhíveis: só os ativos, mais o que a linha já tem', () => {
  assert.deepEqual(P.escolhiveis(lista(), null).map(p => p.id), ['t', 'c']);
  assert.deepEqual(P.escolhiveis(lista(), 't2').map(p => p.id), ['t', 't2', 'c']);
});

test('alterar: recusa nome vazio, repetidos e valores negativos; não mexe na lista original', () => {
  const l = lista();
  assert.match(P.alterar(l, 'c', 'nome', '  ').erro, /precisa de um nome/);
  assert.match(P.alterar(l, 't2', 'senioridade', ' júnior ').erro, /Já existe/);
  assert.match(P.alterar(l, 'c', 'precoVenda', '-1').erro, /igual ou superior/);
  assert.equal(P.alterar(l, 'c', 'precoVenda', '70,5').perfil.precoVenda, 70.5);
  assert.equal(P.alterar(l, 'c', 'precoCusto', '').perfil.precoCusto, 0);
  assert.equal(P.alterar(l, 'c', 'ativo', false).perfil.ativo, false);
  assert.equal(l.find(p => p.id === 'c').precoVenda, 65);
});

test('novo: nome livre e no fim da lista', () => {
  const l = lista().concat(P.novo(lista(), 'n1')), n = P.novo(l, 'n2');
  assert.equal(n.nome, 'Novo perfil 2'); assert.equal(n.ordem, 11);
});

test('linha com perfil: copia custo, venda e nome; escolher uma pessoa ou a média da equipa tira o nome', () => {
  const l = { seccao: 'consultoria', recurso_id: 'r1', dados: { horas: 10 } };
  O.aplicarPerfil(l, 'c', { nome: 'Consultor Sénior', precoVenda: 65, precoCusto: 32 }, false);
  assert.deepEqual([l.recurso_id, l.dados], [null, { horas: 10, valor_hora: 65, custo_hora: 32, perfil: 'c', perfil_nome: 'Consultor Sénior' }]);
  assert.equal(O.calcLinha(l, {}).margem, 330);
  O.aplicarPerfil(l, 'c', { nome: 'Consultor Sénior', precoVenda: 65, precoCusto: 32 }, true);
  assert.equal(l.dados.valor_hora, 32);                                   // candidatura de I&D: ao custo
  O.aplicarPerfil(l, 'equipa', { precoVenda: 50, precoCusto: 25 }, false);
  assert.equal(l.dados.perfil, 'equipa'); assert.ok(!('perfil_nome' in l.dados));
  O.aplicarPerfil(l, 'c', { nome: 'X', precoVenda: 65, custoOculto: true }, false);
  assert.ok(l.custoOculto && !('custo_hora' in l.dados));
  O.aplicarConsultor(l, { id: 'r2', precoVenda: 60, precoCusto: 30 }, false);
  assert.ok(!('perfil' in l.dados) && !('perfil_nome' in l.dados));
});

test('horas do projeto: o nome do perfil acompanha a linha sem pessoa e chega ao pedido do Gantt', () => {
  const o = S.orcamentoDaCopia({ linhas: [{ descricao: 'A', recurso_id: null, horas: 8, perfil: 'Consultor Sénior' }, { descricao: 'B', recurso_id: 'r1', horas: 4, perfil: 'não conta' }, { descricao: 'C', recurso_id: null, horas: 2 }] });
  assert.deepEqual(o.linhas.map(l => l.perfil), ['Consultor Sénior', undefined, undefined]);
  assert.ok(!('perfil' in o.linhas[2]));
  assert.match(S.montarPedido({ projeto: { nome: 'P', inicio: '2027-01-04' }, linhas: o.linhas }), /A — sem pessoa atribuída \(perfil: Consultor Sénior\) — 8 h/);
  const d = S.linhasDoOrcamento({ areas: [{ linhas: [{ seccao: 'consultoria', descricao: 'A', dados: { horas: 8, perfil_nome: 'Gestor' } }] }] });
  assert.equal(d[0].perfil, 'Gestor');
});

test('o perfil manda: a pessoa fica com os valores dele; o que o perfil não tem, ou não se vê, não se copia', () => {
  const p = { id: 'p', precoCusto: 30, precoVenda: 60, custoOculto: false }, r = { id: 'a', precoCusto: 25, precoVenda: 0 };
  P.atribuir(r, p);
  assert.deepEqual(r, { id: 'a', precoCusto: 30, precoVenda: 60, perfilOrcamentoId: 'p' });
  P.atribuir(r, null);
  assert.deepEqual(r, { id: 'a', precoCusto: 30, precoVenda: 60, perfilOrcamentoId: null });
  assert.deepEqual(P.valoresPara({ precoCusto: 0, precoVenda: 70 }, r), { precoCusto: 30, precoVenda: 70 });
  assert.deepEqual(P.valoresPara({ precoCusto: 0, precoVenda: 70, custoOculto: true }, r), { precoCusto: 30, precoVenda: 70 });
});

test('mudar um perfil só mexe nas pessoas que o têm e que estão diferentes', () => {
  const perfis = [{ id: 'p', precoCusto: 30, precoVenda: 60 }, { id: 'q', precoCusto: 0, precoVenda: 0 }];
  const rs = [{ id: 'a', perfilOrcamentoId: 'p', precoCusto: 20, precoVenda: 60 }, { id: 'b', perfilOrcamentoId: 'p', precoCusto: 30, precoVenda: 60 }, { id: 'c', precoCusto: 9, precoVenda: 9 },
    { id: 'd', perfilOrcamentoId: 'q', precoCusto: 8, precoVenda: 8 }, { id: 'e', perfilOrcamentoId: 'p', precoCusto: 0, precoVenda: 60, custoOculto: true }, { id: 'f', perfilOrcamentoId: 'apagado', precoCusto: 7, precoVenda: 7 }];
  assert.deepEqual(P.desalinhadas(perfis, rs).map(r => r.id), ['a']);
  assert.equal(P.pessoasDe(perfis[0], rs).length, 3);
  assert.equal(P.alinhar(perfis, rs), 1);
  assert.deepEqual(rs.map(r => r.precoCusto), [30, 30, 9, 8, 0, 7]);
  assert.equal(P.alinhar(perfis, rs), 0);
});
