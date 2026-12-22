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
