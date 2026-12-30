// Pedidos de ausência em dois passos e registo anual de férias. Correr com: node --test tests/ausencias-pedidos-logica.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/ausencias-pedidos-logica.js');
const Cal = require('../js/ausencias-calendario.js');

const HOJE = '2027-01-10';
const bloq = d => [0, 6].includes(Cal._data(d).getUTCDay());
const estado = (extra) => Object.assign({
  departamentos: [{ id: 'D', nome: 'Dep', diretorId: 'dir' }, { id: 'V', nome: 'Vazio', diretorId: null }],
  equipas: [{ id: 'A', nome: 'Alfa', liderId: 'tl', departamentoId: 'D' }, { id: 'B', nome: 'Beta', liderId: 'dir', departamentoId: 'D' }, { id: 'C', nome: 'Gama', liderId: 'foi', departamentoId: 'D' }, { id: 'Z', nome: 'Zeta', liderId: null, departamentoId: 'V' }],
  recursos: [{ id: 'dir', nome: 'Dina', email: 'dina@x.pt' }, { id: 'tl', nome: 'Tito', equipaId: 'A', email: 'tito@x.pt' }, { id: 'ana', nome: 'Ana', equipaId: 'A' }, { id: 'eva', nome: 'Eva', equipaId: 'A' },
    { id: 'rui', nome: 'Rui', equipaId: 'B' }, { id: 'gil', nome: 'Gil', equipaId: 'C' }, { id: 'foi', nome: 'Foi', equipaId: 'C', ativo: false }, { id: 'sem', nome: 'Sem', departamentoId: 'D' }, { id: 'zed', nome: 'Zed', equipaId: 'Z' }],
  ausencias: [], configuracoes: { emailRH: 'rh@x.pt' }
}, extra);
const l = (acao, tipo, dataInicio, dataFim) => ({ acao, tipo, dataInicio, dataFim: dataFim || dataInicio });
const ped = (recursoId, est, x) => Object.assign({ id: recursoId + est, recursoId, processoId: null, estado: est, linhas: [], criadas: [], retiradas: [], criadoEm: '2027-01-05', tlPor: null, decididoPor: null, recusadoEm: '', motivo: '', rhEm: null }, x);
const eu = (recursoId, admin) => ({ recursoId, admin: !!admin });

test('team leader decide primeiro; o diretor só depois', () => {
  const E = estado(), p = ped('ana', 'team_leader');
  assert.equal(L.possoDecidir(p, E, eu('tl'), HOJE), true);
  assert.equal(L.possoDecidir(p, E, eu('dir'), HOJE), false);
  assert.equal(L.possoDecidir(p, E, eu('ana'), HOJE), false);
  p.estado = 'diretor';
  assert.equal(L.possoDecidir(p, E, eu('tl'), HOJE), false);
  assert.equal(L.possoDecidir(p, E, eu('dir'), HOJE), true);
});

test('salta o team leader: é a própria pessoa, é o diretor, saiu, ou não há equipa', () => {
  const E = estado();
  assert.equal(L.temPassoLider(E, 'ana', HOJE), true);
  ['tl', 'rui', 'gil', 'sem', 'dir'].forEach(id => assert.equal(L.temPassoLider(E, id, HOJE), false, id));
  assert.equal(L.decisor(ped('gil', 'team_leader'), E, HOJE), 'dir');   // o líder saiu depois de submeter
});

test('Administrador pode decidir tudo, mas só lhe cabe o que não tem diretor', () => {
  const E = estado(), a = ped('ana', 'team_leader'), z = ped('zed', 'diretor');
  assert.equal(L.possoDecidir(a, E, eu('adm', true), HOJE), true);
  assert.equal(L.esperaPorMim(a, E, eu('adm', true), HOJE), false);
  assert.equal(L.esperaPorMim(z, E, eu('adm', true), HOJE), true);
  assert.equal(L.rotulo(z, E, [], HOJE).texto, 'Aguarda Administrador');
});

test('RH: falta nos avulsos e nos de um registo fechado; num registo aberto segue no mapa', () => {
  const pr = [{ id: 'P', fechadoEm: null }];
  assert.equal(L.faltaRH(ped('ana', 'aprovado'), pr), true);
  assert.equal(L.faltaRH(ped('ana', 'aprovado', { rhEm: 'x' }), pr), false);
  assert.equal(L.faltaRH(ped('ana', 'aprovado', { processoId: 'P' }), pr), false);
  assert.equal(L.faltaRH(ped('ana', 'aprovado', { processoId: 'P' }), [{ id: 'P', fechadoEm: 'x' }]), true);
  assert.equal(L.faltaRH(ped('ana', 'diretor'), pr), false);
  assert.equal(L.rhCabeMe(ped('dir', 'aprovado'), pr, estado(), eu('dir'), HOJE), true);
});

test('as linhas mostram só o que muda', () => {
  const r = L.liquidas([l('retirar', 'Formação', '2027-02-15', '2027-02-17'), l('marcar', 'Formação', '2027-02-16', '2027-02-17')], bloq);
  assert.deepEqual(r, [l('retirar', 'Formação', '2027-02-15')]);
  const t = L.liquidas([l('retirar', 'Férias', '2027-02-15', '2027-02-19'), l('marcar', 'Férias', '2027-02-15', '2027-02-16'), l('marcar', 'Outro', '2027-02-17')], bloq);
  assert.deepEqual(t, [l('retirar', 'Férias', '2027-02-17', '2027-02-19'), l('marcar', 'Outro', '2027-02-17')]);
});

test('passos da barra de acompanhamento', () => {
  const E = estado(), de = p => L.passos(p, E, [], HOJE).map(x => x.estado);
  assert.deepEqual(de(ped('ana', 'team_leader')), ['feito', 'agora', '', '']);
  assert.deepEqual(de(ped('ana', 'diretor', { tlPor: 'tl' })), ['feito', 'feito', 'agora', '']);
  assert.deepEqual(de(ped('rui', 'diretor')), ['feito', 'saltado', 'agora', '']);
  assert.deepEqual(de(ped('ana', 'recusado', { recusadoEm: 'team_leader' })), ['feito', 'recusado', '', '']);
  assert.deepEqual(de(ped('ana', 'recusado', { recusadoEm: 'diretor', tlPor: 'tl' })), ['feito', 'feito', 'recusado', '']);
  assert.deepEqual(de(ped('ana', 'aprovado', { tlPor: 'tl' })), ['feito', 'feito', 'feito', 'agora']);
  assert.deepEqual(de(ped('ana', 'aprovado', { tlPor: 'tl', rhEm: 'x' })), ['feito', 'feito', 'feito', 'feito']);
});

test('colegas da equipa ausentes nos mesmos dias úteis', () => {
  const a = (recursoId, i, f, est) => ({ id: recursoId + i, recursoId, tipo: 'Férias', dataInicio: i, dataFim: f, estado: est || 'aprovada' });
  const E = estado({ ausencias: [a('eva', '2027-08-06', '2027-08-09'), a('tl', '2027-08-02', '2027-08-03', 'rejeitada'), a('rui', '2027-08-02', '2027-08-13')] });
  assert.deepEqual(L.tambemAusentes(ped('ana', 'diretor', { linhas: [l('marcar', 'Férias', '2027-08-02', '2027-08-06')] }), E, bloq), ['eva']);
  assert.deepEqual(L.tambemAusentes(ped('ana', 'diretor', { linhas: [l('marcar', 'Férias', '2027-08-07', '2027-08-08')] }), E, bloq), []);
});

test('registo anual: situação de cada pessoa e mapa só com o aprovado', () => {
  const f = (id, recursoId, i, fim, est) => ({ id, recursoId, tipo: 'Férias', dataInicio: i, dataFim: fim, estado: est });
  const E = estado({ ausencias: [f('1', 'ana', '2027-08-02', '2027-08-06', 'pendente'), f('2', 'rui', '2026-12-28', '2027-01-05', 'aprovada'), f('3', 'eva', '2027-07-05', '2027-07-09', 'rejeitada'), f('4', 'sem', '2027-07-05', '2027-07-06', 'aprovada'), { ...f('5', 'gil', '2027-07-05', '2027-07-06', 'aprovada'), tipo: 'Baixa' }] });
  const P = { id: 'P', departamentoId: 'D', ano: 2027 };
  const pedidos = [ped('ana', 'team_leader', { processoId: 'P' }), ped('eva', 'recusado', { processoId: 'P' }), ped('sem', 'aprovado', { processoId: 'P' }), ped('gil', 'cancelado', { processoId: 'P' })];
  const q = Object.fromEntries(L.quadro(P, pedidos, E, bloq, HOJE).map(x => [x.recurso.id, [x.situacao, x.dias]]));
  assert.deepEqual(q, { ana: ['team_leader', 5], dir: ['por_submeter', 0], eva: ['recusado', 0], gil: ['por_submeter', 0], rui: ['aprovado', 3], sem: ['aprovado', 2], tl: ['por_submeter', 0] });
  const m = L.linhasMapa(P, E, bloq, HOJE);
  assert.deepEqual(m.map(x => [x.nome, x.dataInicio, x.dataFim, x.dias]), [['Rui', '2027-01-01', '2027-01-05', 3], ['Sem', '2027-07-05', '2027-07-06', 2]]);
  assert.deepEqual(L.pedidosParaRH(P, pedidos).map(p => p.recursoId), ['sem']);
  const x = L.folhaExcel({ ano: 2027, departamento: 'Dep', linhas: m, geradoEm: HOJE });
  assert.equal(x.linhas.length, 6);
  assert.equal(x.linhas[4].celulas[5].v, 3);
});

test('uma recusa seguida de novo pedido deixa de contar como recusado', () => {
  const P = { id: 'P', departamentoId: 'D', ano: 2027 };
  const a = ped('ana', 'recusado', { processoId: 'P', criadoEm: '2027-01-05' }), b = ped('ana', 'diretor', { processoId: 'P', criadoEm: '2027-01-06', tlPor: 'tl' });
  assert.equal(L.situacao('ana', P, [b, a], estado(), HOJE), 'diretor');
});

test('e-mail para os RH, com conhecimento das chefias sem repetir', () => {
  const E = estado(), p = ped('ana', 'aprovado', { tlPor: 'tl', decididoPor: 'dir', linhas: [l('marcar', 'Férias', '2027-08-02', '2027-08-06')] });
  const m = L.emailPedido(p, E, bloq, 'Olá & até já', HOJE);
  assert.equal(m.para, 'rh@x.pt');
  assert.deepEqual(m.cc, ['tito@x.pt', 'dina@x.pt']);
  assert.match(m.corpo, /- Férias: 02\/08\/2027 a 06\/08\/2027 \(5 dias úteis\)/);
  assert.match(m.corpo, /Tito \(team leader\) e Dina \(direção\)/);
  assert.deepEqual(L.emailPedido(ped('rui', 'aprovado', { decididoPor: 'dir' }), E, bloq, '', HOJE).cc, ['dina@x.pt']);
  assert.match(L.mailto(m), /^mailto:rh%40x\.pt\?cc=tito%40x\.pt,dina%40x\.pt&subject=.*&body=.*Ol%C3%A1%20%26%20at/);
});

test('mapa anual: e-mail para os RH com o diretor e os team leaders ativos do departamento', () => {
  const E = estado(), pr = { id: 'x', departamentoId: E.departamentos[0].id, ano: 2027 };
  const m = L.emailMapa(pr, E, 'Nota', HOJE);
  assert.equal(m.para, 'rh@x.pt');
  assert.ok(m.cc.includes('dina@x.pt') && m.cc.includes('tito@x.pt'));
  assert.equal(new Set(m.cc).size, m.cc.length);
  assert.match(m.corpo, /^Bom dia,\n\nNota\n\nSegue em anexo o mapa de férias de 2027/);
  E.recursos.find(r => r.id === 'tl').dataSaida = '2020-01-01';
  assert.ok(!L.emailMapa(pr, E, '', HOJE).cc.includes('tito@x.pt'));
  assert.equal(L.ficheiroMapa('Têxtil & Cor', 2027), 'Ferias_TextilCor_2027.xlsx');     // igual em supabase/functions/ausencias-rh
});

test('férias só em anos abertos no departamento da pessoa', () => {
  const pr = [{ id: 'p', departamentoId: 'D', ano: 2027, fechadoEm: null }, { id: 'q', departamentoId: 'V', ano: 2028, fechadoEm: null }, { id: 'r', departamentoId: 'D', ano: 2026, fechadoEm: '2026-05-01' }];
  const anos = (linhas, quem, eu, ausencias) => L.anosPorAbrir(linhas, quem || 'ana', pr, estado({ ausencias: ausencias || [] }), eu || { recursoId: 'ana' }, bloq);
  assert.deepEqual(anos([l('marcar', 'Férias', '2027-08-02', '2027-08-06')]), []);
  assert.deepEqual(anos([l('marcar', 'Férias', '2026-08-03')]), [2026], 'um registo fechado também bloqueia');
  assert.deepEqual(anos([l('marcar', 'Férias', '2027-12-30', '2028-01-04')]), [2028], 'o registo de outro departamento não conta');
  assert.deepEqual(anos([l('marcar', 'Baixa', '2028-02-01')]), [], 'só férias');
  assert.deepEqual(anos([l('marcar', 'Férias', '2028-02-01')], 'ana', { recursoId: 'tl' }), [2028], 'o team leader também não');
  assert.deepEqual(anos([l('marcar', 'Férias', '2028-02-01')], 'ana', { recursoId: 'dir' }), []);
  assert.deepEqual(anos([l('marcar', 'Férias', '2028-02-01')], 'zed', { recursoId: 'dir' }), [], 'V tem 2028 aberto');
  assert.deepEqual(anos([l('marcar', 'Férias', '2027-02-01')], 'zed', { recursoId: 'dir' }), [2027], 'diretor de outro departamento');
  assert.deepEqual(anos([l('marcar', 'Férias', '2028-02-01')], 'ana', { admin: true }), []);
});

test('num ano fechado pode-se encurtar umas férias, mas não acrescentar dias', () => {
  const ausencias = [{ id: 'a', recursoId: 'ana', tipo: 'Férias', estado: 'aprovada', dataInicio: '2027-08-02', dataFim: '2027-08-06' }];
  const anos = (...p) => L.anosPorAbrir(p, 'ana', [], estado({ ausencias }), { recursoId: 'ana' }, bloq);
  assert.deepEqual(anos(l('marcar', 'Férias', '2027-08-02', '2027-08-03'), l('marcar', 'Férias', '2027-08-05', '2027-08-06')), []);
  assert.deepEqual(anos(l('marcar', 'Férias', '2027-08-02', '2027-08-08')), [], 'o fim de semana não conta');
  assert.deepEqual(anos(l('marcar', 'Férias', '2027-08-02', '2027-08-09')), [2027]);
  assert.equal(L.textoPorAbrir([]), '');
  assert.match(L.textoPorAbrir([2027, 2028]), /2027 e 2028 não está aberto/);
});
