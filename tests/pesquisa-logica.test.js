// Testes da pesquisa global — correr com: node --test tests/pesquisa-logica.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/pesquisa-logica.js');

const contas = [
  { id: 'c1', nome: 'Têxtil do Ave, S.A.', nif: '500111222', setor: 'Têxtil', numero_giaf: '1042' },
  { id: 'c2', nome: 'Calçado Norte', nif: '500333444', setor: 'Calçado' },
  { id: 'c3', nome: 'Atelier Lumière', nif: '', setor: 'Moda' },
];
const contactos = [
  { id: 'p1', nome: 'Maria Silva', email: 'maria@ave.pt', cargo: 'Diretora', conta_id: 'c1' },
  { id: 'p2', nome: 'Rui Costa', email: 'rui@norte.pt', cargo: 'Compras', conta_id: 'c2' },
];
const oportunidades = [
  { id: 'o1', titulo: 'Reposição de malhas', conta_id: 'c1', referencia: '2026/041' },
  { id: 'o2', titulo: 'Teste de mercado', conta_id: 'c2' },
];
const destinos = [
  { aba: 'crmContas', rotulo: 'Contas', grupo: 'Comercial' },
  { aba: 'gantt', rotulo: 'Gantt do Projeto', grupo: 'Planeamento' },
  { aba: 'dia', rotulo: 'Dia', grupo: 'Horas' },
];
const dados = { contas, contactos, oportunidades, destinos };
const nomes = g => g.map(x => x.grupo);

test('normalizar: sem acentos, minúsculas e espaços únicos', () => {
  assert.equal(P.normalizar('  Têxtil   DO Ave '), 'textil do ave');
  assert.equal(P.normalizar(null), '');
});

test('texto vazio: só os destinos', () => {
  const r = P.pesquisar(dados, '');
  assert.deepEqual(nomes(r), ['Ir para']);
  assert.equal(r[0].itens.length, 3);
});

test('acha sem acentos e por qualquer ordem das palavras', () => {
  const r = P.pesquisar(dados, 'textil ave');
  const contasR = r.find(g => g.grupo === 'Contas');
  assert.deepEqual(contasR.itens.map(i => i.id), ['c1']);
});

test('contactos e oportunidades também pesquisam pelo nome da conta', () => {
  const r = P.pesquisar(dados, 'norte');
  assert.deepEqual(r.find(g => g.grupo === 'Contactos').itens.map(i => i.id), ['p2']);
  assert.deepEqual(r.find(g => g.grupo === 'Oportunidades').itens.map(i => i.id), ['o2']);
});

test('pesquisa por NIF, Nº GIAF, email e referência', () => {
  assert.equal(P.pesquisar(dados, '500333444').find(g => g.grupo === 'Contas').itens[0].id, 'c2');
  assert.equal(P.pesquisar(dados, '1042').find(g => g.grupo === 'Contas').itens[0].id, 'c1');
  assert.equal(P.pesquisar(dados, 'maria@ave').find(g => g.grupo === 'Contactos').itens[0].id, 'p1');
  assert.equal(P.pesquisar(dados, '2026/041').find(g => g.grupo === 'Oportunidades').itens[0].id, 'o1');
});

test('quem começa pela pesquisa vem primeiro', () => {
  const lista = [{ id: 'a', nome: 'Grupo Cal' }, { id: 'b', nome: 'Cal Norte' }];
  const r = P.pesquisar({ contas: lista }, 'cal');
  assert.deepEqual(r[0].itens.map(i => i.id), ['b', 'a']);
});

test('respeita os limites por grupo e não devolve grupos vazios', () => {
  const muitas = Array.from({ length: 20 }, (_, i) => ({ id: 'x' + i, nome: 'Conta ' + i }));
  const r = P.pesquisar({ contas: muitas }, 'conta', { contas: 3 });
  assert.equal(r[0].itens.length, 3);
  assert.deepEqual(nomes(P.pesquisar(dados, 'zzzz')), []);
});

test('destinos filtram pelo nome e pelo grupo', () => {
  assert.deepEqual(P.pesquisar({ destinos }, 'planeamento')[0].itens.map(i => i.id), ['gantt']);
  assert.deepEqual(P.pesquisar({ destinos }, 'dia')[0].itens.map(i => i.id), ['dia']);
});

test('sem listas (CRM não carregado) só pesquisa destinos e não rebenta', () => {
  assert.deepEqual(nomes(P.pesquisar({ destinos }, 'contas')), ['Ir para']);
  assert.deepEqual(P.pesquisar(undefined, 'x'), []);
});

test('achatar junta os grupos mantendo a ordem e o nome do grupo', () => {
  const plano = P.achatar(P.pesquisar(dados, 'norte'));
  assert.equal(plano[0].grupo, 'Contas');
  assert.ok(plano.every(i => i.grupo && i.tipo));
});
