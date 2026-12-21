// Acessos por módulo (fase 1: só mostra o que cada pessoa já tem) — correr com: node --test tests/acessos-logica.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/pessoas-logica.js');
const A = require('../js/acessos-logica.js');

const HOJE = '2026-12-21';
const estado = () => ({
  departamentos: [{ id: 'd1', nome: 'DTD', diretorId: 'dir' }],
  equipas: [{ id: 'e1', nome: 'DCS', departamentoId: 'd1', liderId: 'lid' }, { id: 'e2', nome: 'RPA', departamentoId: 'd1', liderId: null }],
  utilizadores: [{ id: 'u-adm', recursoId: 'adm', papel: 'admin' }],
  projetos: { p1: { id: 'p1', gestorIds: ['ges'] } },
  recursos: [
    { id: 'adm', nome: 'Ana Admin', authUserId: 'u-adm', equipaId: 'e1' },
    { id: 'dir', nome: 'Diogo Diretor', authUserId: 'u1', equipaId: 'e1', acesso: 'user' },
    { id: 'lid', nome: 'Lia Líder', authUserId: 'u2', equipaId: 'e1', acesso: 'user' },
    { id: 'ges', nome: 'Gil Gestor', authUserId: 'u3', equipaId: 'e2', acesso: 'user' },
    { id: 'crm', nome: 'Carla CRM', authUserId: 'u4', equipaId: 'e2', acesso: 'user', crmAcesso: true },
    { id: 'crmv', nome: 'Célia SóVer', authUserId: 'u5', equipaId: 'e2', acesso: 'user', crmAcesso: true, crmSoVer: true },
    { id: 'bru', nome: 'Bruno Consultor', authUserId: 'u6', equipaId: 'e2', acesso: 'user' },
    { id: 'con', nome: 'Rui Consultor', authUserId: 'u7', equipaId: 'e2', acesso: 'user' },
    { id: 'sai', nome: 'Saiu Já', authUserId: 'u8', equipaId: 'e2', acesso: 'user', ativo: false, crmAcesso: true },
    { id: 'sem', nome: 'Sem Conta', authUserId: null, equipaId: null, acesso: 'user' }
  ]
});
const nivel = (e, id, m) => A.nivelDe(m, e.recursos.find(r => r.id === id), e, P);
const n = (e, id, m) => nivel(e, id, m).nivel;

test('catálogo: os 9 módulos, pela ordem do menu (o Observatório I&D logo a seguir ao Comercial)', () => {
  assert.deepEqual(A.MODULOS.map(m => m.id), ['comercial', 'observatorio', 'planeamento', 'equipa', 'horas', 'financeiro', 'viaturas', 'ativos', 'configuracoes']);
  assert.equal(A.nomeModulo('planeamento'), 'Projetos');   // o módulo Planeamento chama-se Projetos no ecrã
  assert.equal(A.nomeModulo('ativos'), 'Ativos');
});

test('o Administrador gere tudo', () => {
  const e = estado();
  A.MODULOS.forEach(m => assert.equal(n(e, 'adm', m.id), 'gerir', m.id));
  assert.equal(nivel(e, 'adm', 'comercial').via, 'Administrador');
});

test('consultor: vê Planeamento, edita Horas e Viaturas, não entra em Equipa nem no resto', () => {
  const e = estado();
  const esperado = { comercial: 'nao', planeamento: 'ver', equipa: 'nao', horas: 'editar', financeiro: 'nao', viaturas: 'editar', ativos: 'nao', configuracoes: 'nao' };
  Object.entries(esperado).forEach(([m, v]) => assert.equal(n(e, 'con', m), v, m));
});

test('diretor: Comercial, Ativos e Projetos a editar, Financeiro e Equipa a ver; Configurações não', () => {
  const e = estado();
  ['comercial', 'planeamento', 'ativos'].forEach(m => assert.equal(n(e, 'dir', m), 'editar', m));
  assert.equal(n(e, 'dir', 'equipa'), 'ver');
  assert.equal(n(e, 'dir', 'financeiro'), 'ver');
  assert.equal(n(e, 'dir', 'configuracoes'), 'nao');
  assert.equal(nivel(e, 'dir', 'comercial').via, 'diretor');
});

test('líder de equipa: Comercial editar, Equipa ver, Financeiro só ver (Previsão), sem Ativos', () => {
  const e = estado();
  assert.equal(n(e, 'lid', 'comercial'), 'editar');
  assert.equal(n(e, 'lid', 'equipa'), 'ver');
  assert.equal(n(e, 'lid', 'financeiro'), 'ver');
  assert.equal(n(e, 'lid', 'ativos'), 'nao');
  assert.equal(n(e, 'lid', 'planeamento'), 'ver');
});

test('gestor de projeto: Projetos a editar (com a Faturação), Equipa a ver; sem Comercial nem Financeiro', () => {
  const e = estado();
  assert.equal(n(e, 'ges', 'planeamento'), 'editar');
  assert.equal(n(e, 'ges', 'financeiro'), 'nao');   // a Faturação está em Projetos; o Financeiro é Acompanhamento e Previsão
  assert.equal(n(e, 'ges', 'equipa'), 'ver');
  assert.equal(n(e, 'ges', 'comercial'), 'nao');
});

test('Comercial: acesso atribuído edita, "Só ver" vê, e a origem aparece', () => {
  const e = estado();
  assert.deepEqual([n(e, 'crm', 'comercial'), nivel(e, 'crm', 'comercial').via, nivel(e, 'crm', 'comercial').editavel], ['editar', 'atribuído', true]);
  assert.equal(n(e, 'crmv', 'comercial'), 'ver');
});

test('matriz: quem saiu da empresa fica sem acesso a tudo; sem conta fica marcado', () => {
  const e = estado();
  const m = A.matriz(e, P, HOJE);
  const sai = m.find(l => l.recurso.id === 'sai');
  assert.equal(sai.inativa, true);
  A.MODULOS.forEach(x => assert.equal(sai.niveis[x.id].nivel, 'nao'));
  assert.equal(m.find(l => l.recurso.id === 'sem').semConta, true);
  assert.equal(m.find(l => l.recurso.id === 'con').semConta, false);
});

test('resumo conta só quem ainda está na empresa e tem conta', () => {
  const e = estado();
  const r = A.resumo(A.matriz(e, P, HOJE));
  // Comercial: admin (gerir), diretor+líder+crm (editar), sóVer (ver); o que saiu não conta.
  assert.deepEqual([r.comercial.gerir, r.comercial.editar, r.comercial.ver, r.comercial.total], [1, 3, 1, 5]);
  assert.equal(r.horas.total, 8);            // 10 pessoas − 1 que saiu − 1 sem conta
  assert.equal(r.configuracoes.total, 1);
});

test('filtros: pesquisa, departamento, equipa, e "quem tem acesso ao módulo" (com ou sem nível)', () => {
  const e = estado();
  const m = A.matriz(e, P, HOJE);
  const ids = f => A.filtrar(m, e, f, P).map(l => l.recurso.id);
  assert.ok(!ids({}).includes('sai'));
  assert.ok(ids({ estado: 'todos' }).includes('sai'));
  assert.deepEqual(ids({ texto: 'CÉLIA' }), ['crmv']);
  assert.deepEqual(ids({ equipaId: '__sem' }), ['sem']);
  assert.deepEqual(ids({ modulo: 'ativos' }).sort(), ['adm', 'dir']);
  assert.deepEqual(ids({ modulo: 'comercial', nivel: 'ver' }), ['crmv']);
  assert.ok(!ids({ departamentoId: 'd1' }).includes('sem'));
});

test('marcas do Comercial ao escolher um nível', () => {
  const e = estado();
  const get = id => e.recursos.find(r => r.id === id);
  assert.deepEqual(A.marcasComercial(get('con'), e, P, 'editar'), { acesso: true, soVer: false });
  assert.deepEqual(A.marcasComercial(get('con'), e, P, 'ver'), { acesso: true, soVer: true });
  assert.deepEqual(A.marcasComercial(get('crm'), e, P, 'nao'), { acesso: false, soVer: false });
  assert.deepEqual(A.marcasComercial(get('lid'), e, P, 'ver'), { acesso: false, soVer: true });   // por cargo: não se mexe na marca de acesso
  assert.ok(A.marcasComercial(get('lid'), e, P, 'nao').erro);                                     // líder tem sempre acesso
  assert.ok(A.marcasComercial(get('adm'), e, P, 'ver').erro);
});

test('Ativos: exceção dá, limita ou retira o acesso; sem exceção vale o cargo', () => {
  const e = estado();
  assert.equal(n(e, 'con', 'ativos'), 'nao');
  e.acessosModulo = [
    { recursoId: 'con', modulo: 'ativos', nivel: 'ver' },        // consultor passa a ver
    { recursoId: 'dir', modulo: 'ativos', nivel: 'nao' },        // diretor perde o acesso
    { recursoId: 'lid', modulo: 'ativos', nivel: 'editar' },
    { recursoId: 'adm', modulo: 'ativos', nivel: 'nao' }         // o Administrador nunca perde acesso
  ];
  assert.deepEqual([n(e, 'con', 'ativos'), nivel(e, 'con', 'ativos').via], ['ver', 'atribuído']);
  assert.equal(n(e, 'dir', 'ativos'), 'nao');
  assert.equal(n(e, 'lid', 'ativos'), 'editar');
  assert.equal(n(e, 'adm', 'ativos'), 'gerir');
  assert.equal(nivel(e, 'con', 'ativos').editavel, true);
  const r = A.resumo(A.matriz(e, P, HOJE));
  assert.equal(r.ativos.total, 3);   // adm, con, lid (dir ficou sem acesso)
});

test('Observatório I&D: por omissão só o Administrador; qualquer pessoa pode receber Ver, Editar ou Gerir', () => {
  const e = estado();
  assert.equal(n(e, 'adm', 'observatorio'), 'gerir');
  // nem diretores, líderes, gestores, nem quem tem o Comercial o têm por cargo
  ['dir', 'lid', 'ges', 'crm', 'crmv', 'con'].forEach(id => assert.equal(n(e, id, 'observatorio'), 'nao', id));
  assert.equal(nivel(e, 'con', 'observatorio').editavel, true);
  e.acessosModulo = [
    { recursoId: 'con', modulo: 'observatorio', nivel: 'ver' },
    { recursoId: 'bru', modulo: 'observatorio', nivel: 'editar' },
    { recursoId: 'ges', modulo: 'observatorio', nivel: 'gerir' },
    { recursoId: 'adm', modulo: 'observatorio', nivel: 'nao' }    // o Administrador nunca perde o acesso
  ];
  assert.deepEqual([n(e, 'con', 'observatorio'), nivel(e, 'con', 'observatorio').via], ['ver', 'atribuído']);
  assert.equal(n(e, 'bru', 'observatorio'), 'editar');
  assert.equal(n(e, 'ges', 'observatorio'), 'gerir');
  assert.equal(n(e, 'adm', 'observatorio'), 'gerir');
  assert.equal(n(e, 'dir', 'observatorio'), 'nao');
  assert.equal(A.resumo(A.matriz(e, P, HOJE)).observatorio.total, 4);   // adm, con, bru, ges
});

test('Observatório I&D: o que gravar ao escolher um nível (sem acesso apaga a exceção)', () => {
  const e = estado(), get = id => e.recursos.find(r => r.id === id);
  assert.deepEqual(A.excecaoParaGravar('observatorio', get('con'), e, P, 'editar'), { nivel: 'editar' });
  assert.deepEqual(A.excecaoParaGravar('observatorio', get('con'), e, P, 'nao'), { nivel: null });
  assert.ok(A.excecaoParaGravar('observatorio', get('adm'), e, P, 'ver').erro);
});

test('Ativos: o que gravar ao escolher um nível (exceção, ou apagar a exceção quando iguala o cargo)', () => {
  const e = estado();
  const get = id => e.recursos.find(r => r.id === id);
  assert.deepEqual(A.excecaoParaGravar('ativos', get('con'), e, P, 'editar'), { nivel: 'editar' });
  assert.deepEqual(A.excecaoParaGravar('ativos', get('con'), e, P, 'nao'), { nivel: null });     // igual ao cargo → apaga
  assert.deepEqual(A.excecaoParaGravar('ativos', get('dir'), e, P, 'editar'), { nivel: null });   // diretor já tem editar
  assert.deepEqual(A.excecaoParaGravar('ativos', get('dir'), e, P, 'nao'), { nivel: 'nao' });
  assert.ok(A.excecaoParaGravar('ativos', get('adm'), e, P, 'ver').erro);
  assert.ok(A.excecaoParaGravar('configuracoes', get('con'), e, P, 'ver').erro);
  assert.ok(A.excecaoParaGravar('ativos', get('con'), e, P, 'xpto').erro);
});

test('Financeiro: exceção dá, limita ou retira o acesso; sem exceção vale o cargo', () => {
  const e = estado();
  // por omissão: diretor, líder de área e quem tem Comercial; gestor de projeto e consultor não
  assert.deepEqual(['dir', 'lid', 'crm', 'crmv', 'ges', 'con'].map(id => n(e, id, 'financeiro')), ['ver', 'ver', 'ver', 'ver', 'nao', 'nao']);
  assert.equal(nivel(e, 'crm', 'financeiro').via, 'comercial');
  assert.equal(nivel(e, 'con', 'financeiro').editavel, true);
  e.acessosModulo = [
    { recursoId: 'con', modulo: 'financeiro', nivel: 'gerir' },   // pessoa da área financeira, sem cargo
    { recursoId: 'lid', modulo: 'financeiro', nivel: 'nao' },     // líder deixa de ver custos/margens
    { recursoId: 'ges', modulo: 'financeiro', nivel: 'ver' },     // gestor só consulta
    { recursoId: 'adm', modulo: 'financeiro', nivel: 'nao' }      // o Administrador nunca perde acesso
  ];
  assert.deepEqual(['con', 'lid', 'ges', 'adm'].map(id => n(e, id, 'financeiro')), ['gerir', 'nao', 'ver', 'gerir']);
  assert.equal(nivel(e, 'con', 'financeiro').via, 'atribuído');
});

test('Financeiro: o que gravar (apaga a exceção quando iguala o cargo; admin não se altera)', () => {
  const e = estado();
  const get = id => e.recursos.find(r => r.id === id);
  assert.deepEqual(A.excecaoParaGravar('financeiro', get('lid'), e, P, 'ver'), { nivel: null });       // líder já tem ver
  assert.deepEqual(A.excecaoParaGravar('financeiro', get('ges'), e, P, 'ver'), { nivel: 'ver' });      // gestor passa a ter
  assert.deepEqual(A.excecaoParaGravar('financeiro', get('lid'), e, P, 'nao'), { nivel: 'nao' });
  assert.deepEqual(A.excecaoParaGravar('financeiro', get('con'), e, P, 'gerir'), { nivel: 'gerir' });
  assert.ok(A.excecaoParaGravar('financeiro', get('adm'), e, P, 'ver').erro);
  assert.ok(A.excecaoParaGravar('configuracoes', get('con'), e, P, 'ver').erro);
});

test('Gerir por exceção em Equipa, Horas, Planeamento e Viaturas (configurar o módulo)', () => {
  const e = estado();
  assert.deepEqual(['planeamento', 'equipa', 'horas', 'viaturas'].map(m => n(e, 'con', m)), ['ver', 'nao', 'editar', 'editar']);
  e.acessosModulo = [{ recursoId: 'con', modulo: 'horas', nivel: 'gerir' }, { recursoId: 'con', modulo: 'viaturas', nivel: 'gerir' }];
  assert.deepEqual(['horas', 'viaturas', 'equipa'].map(m => n(e, 'con', m)), ['gerir', 'gerir', 'nao']);
  assert.equal(nivel(e, 'con', 'horas').via, 'atribuído');
  const get = id => e.recursos.find(r => r.id === id);
  assert.deepEqual(A.excecaoParaGravar('horas', get('con'), e, P, 'gerir'), { nivel: 'gerir' });
  assert.deepEqual(A.excecaoParaGravar('horas', get('con'), e, P, 'editar'), { nivel: null });   // igual ao normal → apaga
  assert.deepEqual(A.excecaoParaGravar('equipa', get('con'), e, P, 'ver'), { nivel: 'ver' });   // consultor não tem Equipa por omissão
  assert.deepEqual(A.excecaoParaGravar('equipa', get('lid'), e, P, 'ver'), { nivel: null });    // líder já tem
  assert.ok(A.excecaoParaGravar('configuracoes', get('con'), e, P, 'gerir').erro);
});

test('Comercial: só a exceção «Gerir» conta; ver/editar continuam a vir das marcas da ficha', () => {
  const e = estado();
  const get = id => e.recursos.find(r => r.id === id);
  e.acessosModulo = [{ recursoId: 'crm', modulo: 'comercial', nivel: 'gerir' }, { recursoId: 'con', modulo: 'comercial', nivel: 'ver' }];
  assert.equal(n(e, 'crm', 'comercial'), 'gerir');
  assert.equal(n(e, 'con', 'comercial'), 'nao');                       // exceção que não é «Gerir» é ignorada
  assert.deepEqual(A.excecaoParaGravar('comercial', get('crm'), e, P, 'gerir'), { nivel: 'gerir' });
  assert.deepEqual(A.excecaoParaGravar('comercial', get('crm'), e, P, 'editar'), { nivel: null });
});
