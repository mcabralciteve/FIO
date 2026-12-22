const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../../js/crm/crm-catalogos-logica.js');

const servicos = [
  { id: 's1', departamento_id: 'dtd', nome: 'Ensaios', ordem: 1, ativo: true },
  { id: 's2', departamento_id: 'dtd', nome: 'Desenvolvimento de produto', ordem: 0, ativo: true },
  { id: 's3', departamento_id: 'dtd', nome: 'Antigo', ordem: 2, ativo: false },
  { id: 's4', departamento_id: 'aca', nome: 'Formação à medida', ordem: 0, ativo: true }
];
const mercados = [
  { id: 'm1', nome: 'Têxtil / moda', ordem: 0, ativo: true },
  { id: 'm2', nome: 'Calçado', ordem: 1, ativo: true },
  { id: 'm3', nome: 'Extinto', ordem: 2, ativo: false }
];
const equipas = [{ id: 'e1', nome: 'DCS', departamentoId: 'dtd' }, { id: 'e2', nome: 'ACA', departamentoId: 'aca' }, { id: 'e3', nome: 'Sem dep.', departamentoId: null }];

test('serviços: só os do departamento, ativos, por ordem; o já escolhido mantém-se mesmo desativado', () => {
  assert.deepEqual(C.servicosEscolhiveis(servicos, 'dtd').map(s => s.id), ['s2', 's1']);
  assert.deepEqual(C.servicosEscolhiveis(servicos, 'dtd', 's3').map(s => s.id), ['s2', 's1', 's3']);
  assert.deepEqual(C.servicosEscolhiveis(servicos, 'aca').map(s => s.id), ['s4']);
  assert.deepEqual(C.servicosEscolhiveis(servicos, ''), []);
  assert.deepEqual(C.servicosDoDepartamento(servicos, 'dtd').map(s => s.id), ['s2', 's1', 's3']);
});

test('mercados: ativos por ordem; o já escolhido mantém-se mesmo desativado', () => {
  assert.deepEqual(C.mercadosEscolhiveis(mercados).map(m => m.id), ['m1', 'm2']);
  assert.deepEqual(C.mercadosEscolhiveis(mercados, 'm3').map(m => m.id), ['m1', 'm2', 'm3']);
});

test('departamento da oportunidade: o escolhido, senão o da área (equipa), senão nenhum', () => {
  assert.equal(C.departamentoDaOp({ departamento_id: 'aca', equipa_id: 'e1' }, equipas), 'aca');
  assert.equal(C.departamentoDaOp({ equipa_id: 'e1' }, equipas), 'dtd');
  assert.equal(C.departamentoDaOp({ equipa_id: 'e3' }, equipas), '');
  assert.equal(C.departamentoDaOp({}, equipas), '');
  assert.equal(C.departamentoDaOp(null, equipas), '');
});

test('mudar de departamento limpa o serviço que não lhe pertence', () => {
  assert.equal(C.servicoAposMudarDepartamento(servicos, 's1', 'dtd'), 's1');
  assert.equal(C.servicoAposMudarDepartamento(servicos, 's1', 'aca'), '');
  assert.equal(C.servicoAposMudarDepartamento(servicos, 'nao-existe', 'dtd'), '');
});

test('áreas do departamento: só as dele (todas sem departamento); a já escolhida mantém-se', () => {
  assert.deepEqual(C.areasDoDepartamento(equipas, 'dtd').map(e => e.id), ['e1']);
  assert.deepEqual(C.areasDoDepartamento(equipas, 'dtd', 'e2').map(e => e.id), ['e2', 'e1']);
  assert.equal(C.areasDoDepartamento(equipas, '').length, 3);
});

test('validar: nas oportunidades novas exige departamento, serviço e mercado', () => {
  const ok = { departamentoId: 'dtd', servicoId: 's1', mercadoId: 'm1' };
  assert.equal(C.validar(ok, servicos, mercados, true), '');
  assert.equal(C.validar({ servicoId: '', mercadoId: '' }, servicos, mercados, true), 'Escolhe o departamento.');
  assert.equal(C.validar({ departamentoId: 'dtd', servicoId: '', mercadoId: 'm1' }, servicos, mercados, true), 'Escolhe pelo menos um serviço.');
  assert.equal(C.validar({ departamentoId: 'dtd', servicoId: 's1', mercadoId: '' }, servicos, mercados, true), 'Escolhe o mercado.');
});

test('validar: sem o que escolher, o campo não é obrigatório', () => {
  // departamento sem serviços ativos
  assert.equal(C.validar({ departamentoId: 'lab', servicoId: '', mercadoId: 'm1' }, servicos, mercados, true), '');
  // nenhum mercado ativo
  assert.equal(C.validar({ departamentoId: 'dtd', servicoId: 's1', mercadoId: '' }, servicos, [mercados[2]], true), '');
});

test('validar: as oportunidades antigas guardam-se sem estes campos, mas o que lá estiver tem de ser coerente', () => {
  assert.equal(C.validar({ departamentoId: '', servicoId: '', mercadoId: '' }, servicos, mercados, false), '');
  assert.match(C.validar({ departamentoId: 'aca', servicoId: 's1', mercadoId: '' }, servicos, mercados, false), /do departamento/);
  assert.match(C.validar({ departamentoId: 'dtd', servicoId: 'x', mercadoId: '' }, servicos, mercados, false), /já não existe/);
  assert.match(C.validar({ departamentoId: 'dtd', servicoId: '', mercadoId: 'x' }, servicos, mercados, false), /já não existe/);
});

test('serviços múltiplos: validar, ligações, diferença e mercado herdado da conta', () => {
  assert.equal(C.validar({ departamentoId: 'dtd', servicoIds: ['s1', 's2'], mercadoId: 'm1' }, servicos, mercados, true), '');
  assert.match(C.validar({ departamentoId: 'dtd', servicoIds: ['s1', 's4'], mercadoId: 'm1' }, servicos, mercados, true), /do departamento/);
  assert.equal(C.validar({ departamentoId: 'dtd', servicoIds: [], mercadoId: 'm1' }, servicos, mercados, true), 'Escolhe pelo menos um serviço.');
  const lig = [{ oportunidade_id: 'o1', servico_id: 's1' }, { oportunidade_id: 'o1', servico_id: 's2' }, { oportunidade_id: 'o2', servico_id: 's1' }];
  assert.deepEqual(C.servicosDaOp(lig, { id: 'o1' }), ['s1', 's2']);
  assert.deepEqual(C.servicosDaOp([], { id: 'o9', servico_id: 's4' }), ['s4']);   // antiga, só com o campo único
  assert.deepEqual(C.diferencaServicos(['s1', 's2'], ['s2', 's3']), { adicionar: ['s3'], remover: ['s1'] });
  assert.equal(C.usosServico([{ id: 'o1' }, { id: 'o2' }, { id: 'o3', servico_id: 's1' }], lig, 's1'), 3);
  assert.equal(C.mercadoHerdado({ mercado_id: 'm2' }, mercados), 'm2');
  assert.equal(C.mercadoHerdado({ mercado_id: 'xx' }, mercados), '');
  assert.equal(C.nomeMercado({ mercado_id: 'm2' }, mercados), 'Calçado');
  assert.equal(C.rotulo({ departamento_id: 'dtd', mercado_id: 'm2' }, [{ id: 'dtd', nome: 'DTD' }], servicos, mercados, equipas, ['s1', 's2']), 'DTD · Ensaios, Desenvolvimento de produto · Calçado');
});

test('usos e nome válido (vazio ou repetido não passa; maiúsculas e espaços não contam)', () => {
  const ops = [{ servico_id: 's1' }, { servico_id: 's1' }, { servico_id: 's2' }, {}];
  assert.equal(C.usos(ops, 'servico_id', 's1'), 2);
  assert.equal(C.usos(ops, 'servico_id', 's9'), 0);
  assert.equal(C.nomeValido('  ', mercados).ok, false);
  assert.equal(C.nomeValido(' calçado ', mercados).ok, false);
  assert.equal(C.nomeValido('calçado', mercados, 'm2').ok, true);   // o próprio, ao renomear
  assert.deepEqual(C.nomeValido('  Saúde  ', mercados), { ok: true, nome: 'Saúde' });
});

test('ordem: próxima ordem e mover (só devolve as linhas que mudaram)', () => {
  assert.equal(C.proximaOrdem(mercados), 3);
  assert.equal(C.proximaOrdem([]), 0);
  const subir = C.mover(mercados, 'm2', -1);
  assert.deepEqual(subir.map(x => [x.id, x.ordem]).sort(), [['m1', 1], ['m2', 0]]);
  assert.deepEqual(C.mover(mercados, 'm1', -1), []);      // já é o primeiro
  assert.deepEqual(C.mover(mercados, 'm3', 1), []);       // já é o último
  assert.deepEqual(C.mover(mercados, 'nao', 1), []);
});

test('rótulo: Departamento · Serviço · Mercado, saltando o que falta', () => {
  const deps = [{ id: 'dtd', nome: 'DTD' }, { id: 'aca', nome: 'ACA' }];
  assert.equal(C.rotulo({ departamento_id: 'dtd', servico_id: 's1', mercado_id: 'm2' }, deps, servicos, mercados, equipas), 'DTD · Ensaios · Calçado');
  assert.equal(C.rotulo({ equipa_id: 'e1' }, deps, servicos, mercados, equipas), 'DTD');
  assert.equal(C.rotulo({}, deps, servicos, mercados, equipas), '');
});

test('ao escolher a Área sem departamento, o departamento passa a ser o da área; se já havia, mantém-se', () => {
  const equipas = [{ id: 'a1', departamentoId: 'd1' }, { id: 'a2', departamentoId: 'd2' }, { id: 'a3' }];
  assert.equal(C.departamentoAoEscolherArea('', 'a1', equipas), 'd1');
  assert.equal(C.departamentoAoEscolherArea('d2', 'a1', equipas), 'd2');
  assert.equal(C.departamentoAoEscolherArea('', 'a3', equipas), '');
  assert.equal(C.departamentoAoEscolherArea('', '', equipas), '');
});

test('mudar de departamento: a Área (opcional) só se mantém se pertencer ao novo', () => {
  assert.equal(C.areaAposMudarDepartamento(equipas, 'e1', 'dtd'), 'e1');
  assert.equal(C.areaAposMudarDepartamento(equipas, 'e1', 'aca'), '');
  assert.equal(C.areaAposMudarDepartamento(equipas, 'e1', ''), 'e1');
  assert.equal(C.areaAposMudarDepartamento(equipas, '', 'dtd'), '');
  assert.equal(C.areaAposMudarDepartamento(equipas, 'nao-existe', 'dtd'), '');
});

// ---------- Estimativa: departamentos/áreas afetados e valor por linha ----------
const L = (id, dep, eq, valor, ordem) => ({ id, oportunidade_id: 'op1', departamento_id: dep, equipa_id: eq, valor, ordem });

test('estimativa: linhas da oportunidade por ordem; sem linhas, uma vinda do que a oportunidade já tinha', () => {
  const linhas = [L('b', 'aca', 'e2', 300, 1), L('a', 'dtd', 'e1', 1000, 0), { ...L('x', 'dtd', null, 5, 0), oportunidade_id: 'outra' }];
  assert.deepEqual(C.linhasDaOp(linhas, { id: 'op1' }, equipas).map(l => l.id), ['a', 'b']);
  assert.deepEqual(C.linhasDaOp([], { id: 'op2', equipa_id: 'e1', valor_estimado: 700 }, equipas), [{ id: null, departamento_id: 'dtd', equipa_id: 'e1', valor: 700, ordem: 0 }]);
  assert.deepEqual(C.linhasDaOp([], { id: 'op3', departamento_id: 'aca', valor_estimado: 0 }, equipas), [{ id: null, departamento_id: 'aca', equipa_id: null, valor: 0, ordem: 0 }]);
  assert.deepEqual(C.linhasDaOp([], { id: 'op4', valor_estimado: 50 }, equipas), []);
});

test('estimativa: total em cêntimos e departamento/área principais (linha de maior valor)', () => {
  assert.equal(C.totalEstimativa([{ valor: 0.1 }, { valor: 0.2 }, { valor: '1000.5' }]), 1000.8);
  assert.equal(C.totalEstimativa([]), 0);
  const linhas = [L('a', 'aca', 'e2', 300, 0), L('b', 'dtd', 'e1', 1000, 1), L('c', 'dtd', null, 1000, 2)];
  assert.deepEqual(C.principal(linhas), { departamentoId: 'dtd', equipaId: 'e1' });
  assert.deepEqual(C.principal([L('a', 'aca', null, 0, 0), L('b', 'dtd', 'e1', 0, 1)]), { departamentoId: 'aca', equipaId: '' });
  assert.deepEqual(C.principal([]), { departamentoId: '', equipaId: '' });
  assert.deepEqual(C.departamentosDe(linhas), ['aca', 'dtd']);
});

test('estimativa: serviços de vários departamentos, e só se mantêm os de um dos departamentos', () => {
  assert.deepEqual(C.servicosEscolhiveisDeps(servicos, ['aca', 'dtd']).map(s => s.id), ['s4', 's2', 's1']);
  assert.deepEqual(C.servicosEscolhiveisDeps(servicos, []), []);
  assert.deepEqual(C.servicosAposMudarDepartamentos(servicos, ['s1', 's4', 'nao-existe'], ['dtd']), ['s1']);
  assert.deepEqual(C.servicosAposMudarDepartamentos(servicos, ['s1', 's4'], ['dtd', 'aca']), ['s1', 's4']);
});

test('estimativa: o que mudar na tabela (adicionar, atualizar, remover)', () => {
  const atuais = [L('a', 'dtd', 'e1', 1000, 0), L('b', 'aca', null, 300, 1), L('c', 'aca', 'e2', 50, 2)];
  const novas = [{ id: 'b', departamento_id: 'aca', equipa_id: null, valor: 300 }, { id: 'a', departamento_id: 'dtd', equipa_id: 'e1', valor: '1200' }, { id: null, departamento_id: 'dtd', equipa_id: null, valor: 10 }];
  const d = C.diferencaEstimativa(atuais, novas);
  assert.deepEqual(d.remover, ['c']);
  assert.deepEqual(d.adicionar, [{ id: null, departamento_id: 'dtd', equipa_id: null, valor: 10, ordem: 2 }]);
  assert.deepEqual(d.atualizar.map(l => [l.id, l.valor, l.ordem]), [['b', 300, 0], ['a', 1200, 1]]);
  const igual = C.diferencaEstimativa(atuais, atuais.map(l => ({ ...l })));
  assert.deepEqual(igual, { adicionar: [], atualizar: [], remover: [] });
});

test('estimativa: validar — linhas completas, sem repetidas, áreas do departamento, serviços dos departamentos', () => {
  const ok = { linhas: [L(null, 'dtd', 'e1', 100), L(null, 'aca', 'e2', 0)], servicoIds: ['s1', 's4'], mercadoId: 'm1' };
  assert.equal(C.validarEstimativa(ok, servicos, mercados, equipas, true), '');
  assert.match(C.validarEstimativa({ ...ok, linhas: [L(null, '', 'e1', 100)] }, servicos, mercados, equipas, true), /departamento em cada linha/);
  assert.match(C.validarEstimativa({ ...ok, linhas: [L(null, 'dtd', 'e1', 1), L(null, 'dtd', 'e1', 2)] }, servicos, mercados, equipas, true), /repetidas/);
  assert.match(C.validarEstimativa({ ...ok, linhas: [L(null, 'dtd', 'e2', 1)] }, servicos, mercados, equipas, true), /não pertence/);
  assert.match(C.validarEstimativa({ ...ok, linhas: [L(null, 'dtd', 'e1', -5)] }, servicos, mercados, equipas, true), /zero ou mais/);
  assert.match(C.validarEstimativa({ ...ok, servicoIds: ['s4'], linhas: [L(null, 'dtd', 'e1', 1)] }, servicos, mercados, equipas, true), /serviços têm de ser/);
  assert.match(C.validarEstimativa({ ...ok, mercadoId: 'nao-existe' }, servicos, mercados, equipas, false), /mercado/);
});

test('estimativa: validar — nas novas exige departamento, serviço e mercado; as antigas guardam-se sem eles', () => {
  assert.match(C.validarEstimativa({ linhas: [], servicoIds: [], mercadoId: 'm1' }, servicos, mercados, equipas, true), /pelo menos um departamento/);
  assert.match(C.validarEstimativa({ linhas: [L(null, 'dtd', 'e1', 0)], servicoIds: [], mercadoId: 'm1' }, servicos, mercados, equipas, true), /pelo menos um serviço/);
  assert.match(C.validarEstimativa({ linhas: [L(null, 'dtd', 'e1', 0)], servicoIds: ['s1'], mercadoId: '' }, servicos, mercados, equipas, true), /mercado/);
  // a área é obrigatória em cada linha das oportunidades novas; nas antigas, as linhas só com departamento guardam-se como estão
  assert.match(C.validarEstimativa({ linhas: [L(null, 'dtd', 'e1', 0), L(null, 'aca', null, 0)], servicoIds: ['s1', 's4'], mercadoId: 'm1' }, servicos, mercados, equipas, true), /área em cada linha/);
  assert.equal(C.validarEstimativa({ linhas: [L(null, 'dtd', null, 0)], servicoIds: [], mercadoId: '' }, servicos, mercados, equipas, false), '');
  assert.equal(C.validarEstimativa({ linhas: [], servicoIds: [], mercadoId: '' }, servicos, mercados, equipas, false), '');
  // departamento sem serviços ativos: não se exige serviço
  assert.match(C.validarEstimativa({ linhas: [L(null, 'novo', null, 0)], servicoIds: [], mercadoId: 'm1' }, servicos, mercados, equipas, true), /área em cada linha/);
  const eqNovo = [{ id: 'en', nome: 'Nova', departamentoId: 'novo' }];
  assert.equal(C.validarEstimativa({ linhas: [L(null, 'novo', 'en', 0)], servicoIds: [], mercadoId: 'm1' }, servicos, mercados, eqNovo, true), '');
});

test('estimativa: áreas para pré-preencher o orçamento (sem repetir nem as linhas só com departamento)', () => {
  assert.deepEqual(C.areasParaOrcamento([L('a', 'dtd', 'e1', 1, 0), L('b', 'aca', null, 1, 1), L('c', 'aca', 'e2', 1, 2), L('d', 'dtd', 'e1', 1, 3)]), ['e1', 'e2']);
  assert.deepEqual(C.areasParaOrcamento([]), []);
});

test('rótulo: com a estimativa mostra todos os departamentos', () => {
  const deps = [{ id: 'dtd', nome: 'DTD' }, { id: 'aca', nome: 'ACA' }];
  const op = { id: 'op1', equipa_id: 'e1', mercado_id: 'm1' };
  assert.equal(C.rotulo(op, deps, servicos, mercados, equipas, ['s1']), 'DTD · Ensaios · Têxtil / moda');
  assert.equal(C.rotulo(op, deps, servicos, mercados, equipas, ['s1', 's4'], [L('a', 'dtd', 'e1', 1, 0), L('b', 'aca', null, 1, 1)]), 'DTD + ACA · Ensaios, Formação à medida · Têxtil / moda');
});

test('partes da oportunidade: uma por área da Estimativa, na proporção dos valores (soma 1)', () => {
  const op = { id: 'op1' };
  const linhas = [L('a', 'dtd', 'e1', 600, 0), L('b', 'aca', 'e2', 300, 1), L('c', 'dtd', 'e1', 100, 2)];
  const p = C.partesDaOp(linhas, op, equipas);
  assert.deepEqual(p.map(x => [x.equipaId, x.deptId, x.fracao]), [['e1', 'dtd', 0.7], ['e2', 'aca', 0.3]]);
  assert.ok(Math.abs(p.reduce((s, x) => s + x.fracao, 0) - 1) < 1e-9);
});

test('partes da oportunidade: valores a zero repartem-se em partes iguais; linha só com departamento fica «por atribuir»', () => {
  const op = { id: 'op1' };
  const p = C.partesDaOp([L('a', 'dtd', 'e1', 0, 0), L('b', 'aca', null, 0, 1)], op, equipas);
  assert.deepEqual(p, [{ equipaId: 'e1', deptId: 'dtd', fracao: 0.5 }, { equipaId: '', deptId: 'aca', fracao: 0.5 }]);
});

test('partes da oportunidade: sem Estimativa, uma só parte com a área e o departamento que já tinha', () => {
  assert.deepEqual(C.partesDaOp([], { id: 'x', equipa_id: 'e1', valor_estimado: 10 }, equipas), [{ equipaId: 'e1', deptId: 'dtd', fracao: 1 }]);
  assert.deepEqual(C.partesDaOp([], { id: 'x' }, equipas), [{ equipaId: '', deptId: '', fracao: 1 }]);
});

test('partes da oportunidade: com orçamento (preço de todas as áreas) vale o orçamento, não a Estimativa', () => {
  const op = { id: 'op1' };
  const linhas = [L('a', 'dtd', 'e1', 1000, 0)];
  const areasOrc = [{ equipa_id: 'e1', valor: 600 }, { equipa_id: 'e2', valor: 200 }, { equipa_id: 'e1', valor: 200 }];
  const p = C.partesDaOp(linhas, op, equipas, areasOrc);
  assert.deepEqual(p.map(x => [x.equipaId, x.deptId, x.fracao]), [['e1', 'dtd', 0.8], ['e2', 'aca', 0.2]]);
  // alguma área sem preço calculado, ou tudo a zero: volta à Estimativa
  assert.deepEqual(C.partesDaOp(linhas, op, equipas, [{ equipa_id: 'e1', valor: 600 }, { equipa_id: 'e2', valor: null }]).map(x => x.equipaId), ['e1']);
  assert.deepEqual(C.partesDaOp(linhas, op, equipas, [{ equipa_id: 'e2', valor: 0 }]).map(x => x.equipaId), ['e1']);
  assert.deepEqual(C.partesDaOp(linhas, op, equipas, []).map(x => x.equipaId), ['e1']);
});
