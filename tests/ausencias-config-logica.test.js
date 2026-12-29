const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/ausencias-config-logica.js');
const C = require('../js/ausencias-calendario.js');
const T = (id, nome, o) => Object.assign({ id, nome, cor: '#0f766e', ativo: true, criaAusencia: true, ordem: 5 }, o);
const F = (data, descricao) => ({ id: data, data, descricao });

test('Páscoa', () => {
  assert.deepEqual([2024, 2025, 2026, 2027, 2028, 2038].map(a => L.pascoa(a)), ['2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28', '2028-04-16', '2038-04-25']);
});

test('proposta de feriados: nacionais, os que andam com a Páscoa e as datas próprias do ano anterior', () => {
  const p = L.proposta(2027, [F('2026-01-01', 'Ano Novo'), F('2026-02-17', 'Carnaval'), F('2026-04-03', 'Sexta-feira Santa'), F('2026-04-05', 'Páscoa'), F('2026-06-04', 'Corpo de Deus'), F('2026-12-24', 'Véspera de Natal')]);
  const de = d => p.find(x => x.descricao === d);
  assert.equal(p.length, 14);      // 10 fixos + 2 móveis + Carnaval + 24 de dezembro
  assert.deepEqual(de('Sexta-feira Santa'), { data: '2027-03-26', descricao: 'Sexta-feira Santa', origem: 'calculada' });
  assert.deepEqual(de('Corpo de Deus'), { data: '2027-05-27', descricao: 'Corpo de Deus', origem: 'calculada' });
  assert.deepEqual(de('Carnaval'), { data: '2027-02-09', descricao: 'Carnaval', origem: 'calculada' });
  assert.deepEqual(de('Véspera de Natal'), { data: '2027-12-24', descricao: 'Véspera de Natal', origem: 'anterior' });
  assert.equal(de('Páscoa'), undefined);
  assert.deepEqual(p.map(x => x.data), p.map(x => x.data).slice().sort());
});

test('proposta: o que já está no ano não se repete, mesmo com outra descrição', () => {
  const p = L.proposta(2027, [F('2027-01-01', 'Dia 1'), F('2027-03-26', 'Santa')]);
  assert.equal(p.length, 10);
  assert.ok(!p.some(x => ['2027-01-01', '2027-03-26'].includes(x.data)));
  const tudo = p.map(x => F(x.data, x.descricao)).concat(F('2027-01-01', ''), F('2027-03-26', ''));
  assert.deepEqual(L.proposta(2027, tudo), []);
  assert.deepEqual(L.anos([F('2025-12-25', '')], 2026), [2025, 2026, 2027]);
});

test('tipos: Férias fixas, os três de origem e os criados; uma linha com o mesmo nome substitui o de origem', () => {
  assert.deepEqual(L.tipos([]).map(t => [t.nome, t.id, t.ativo]), [['Férias', null, true], ['Baixa', null, true], ['Formação', null, true], ['Outro', null, true]]);
  const l = L.tipos([T('f', 'Férias'), T('l', 'Licença parental'), T('b', 'BAIXA', { cor: '#111111', ativo: false }), T('x', 'Reuniões', { criaAusencia: false }), T('d', 'licença Parental ', { ordem: 9 })]);
  assert.deepEqual(l.map(t => [t.nome, t.id, t.cor, t.ativo]), [['Férias', null, '', true], ['BAIXA', 'b', '#111111', false], ['Formação', null, '#c2410c', true], ['Outro', null, '#64748b', true], ['Licença parental', 'l', '#0f766e', true]]);
});

test('tipo de uma ausência: pelo nome, e os nomes antigos pela palavra', () => {
  const l = L.tipos([T('l', 'Licença parental'), T('m', 'Baixa Médica')]);
  assert.deepEqual(['Férias', 'férias 2025', 'Baixa Médica', 'Baixa longa', 'Formação interna', 'Licença parental', 'Casamento', ''].map(n => L.tipoDe(n, l).nome),
    ['Férias', 'Férias', 'Baixa Médica', 'Baixa', 'Formação', 'Licença parental', 'Outro', 'Outro']);
});

test('nome de um tipo: obrigatório, sem repetidos e sem férias; em uso por ausências ou horas', () => {
  const l = L.tipos([T('l', 'Licença')]);
  assert.match(L.erroNome('  ', l), /Indica/);
  assert.match(L.erroNome('Ferias extra', l), /fixas/);
  assert.match(L.erroNome('licenca', l), /Já existe/);
  assert.equal(L.erroNome('Licença', l, 'l'), '');
  assert.equal(L.erroNome('Luto', l), '');
  assert.equal(L.emUso({ id: 'l', nome: 'Licença' }, [{ tipo: 'licença', estado: 'rejeitada' }], []), true);
  assert.equal(L.emUso({ id: 'l', nome: 'Licença' }, [], [{ tipoTrabalhoId: 'l' }]), true);
  assert.equal(L.emUso({ id: null, nome: 'Baixa' }, [{ tipo: 'Baixa Médica' }], [{ tipoTrabalhoId: null }]), false);
});

test('texto legível por cima da cor', () => {
  assert.deepEqual(['#7c3aed', '#64748b', '#fde047', '#ffffff', ''].map(c => L.corTexto(c)), ['#ffffff', '#ffffff', '#1b2733', '#1b2733', '#ffffff']);
});

test('calendário: com a lista de tipos, o filtro e o resumo usam os tipos configurados', () => {
  const l = L.tipos([T('l', 'Licença parental')]), nada = () => false;
  const a = [{ id: 1, tipo: 'Licença parental', estado: 'aprovada', dataInicio: '2027-02-01', dataFim: '2027-02-02' }, { id: 2, tipo: 'Baixa Médica', estado: 'pendente', dataInicio: '2027-02-03', dataFim: '2027-02-03' }];
  assert.deepEqual(C.resumo(a, 2027, nada, null, l).linhas, [{ categoria: 'Férias', aprovados: 0, pendentes: 0 }, { categoria: 'Baixa', aprovados: 0, pendentes: 1 }, { categoria: 'Licença parental', aprovados: 2, pendentes: 0 }]);
  assert.ok(C.passaFiltro('Licença parental', 'aprovada', { tipo: 'Licença parental' }, l));
  assert.ok(!C.passaFiltro('Licença parental', 'aprovada', { tipo: 'Outro' }, l));
});
