const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/reportes-logica.js');

const r = (o) => ({ id: 'x', numero: 1, autor_id: 'eu', tipo: 'erro', texto: 'Falha', gravidade: '', ecra: 'Horas, Dia', contexto: {}, estado: 'novo', resposta: '', criado_em: '2030-01-01T10:00:00Z', tratado_em: null, visto_em: null, ...o });

test('limparErro tira emails, chaves, ids e valores citados pela base', () => {
  const s = L.limparErro('Key (email)=(ana@exemplo.pt) falhou para ze@exemplo.pt com eyJabc.def.ghi em 123e4567-e89b-12d3-a456-426614174000');
  assert.equal(s, 'Key (email)=(…) falhou para [email] com [chave] em [id]');
  assert.equal(L.limparErro('valor "Cliente Inventado com um nome comprido, SA" inválido'), 'valor "…" inválido');
  assert.equal(L.limparErro('em https://a.pt/js/app.js?v=2030#x=1'), 'em https://a.pt/js/app.js');
  assert.equal(L.limparErro(null), '');
  assert.equal(L.limparErro('a'.repeat(900)).length, 300);
});
test('juntarErro guarda só os últimos e não repete o mesmo', () => {
  let l = [];
  for (let i = 0; i < 8; i++) l = L.juntarErro(l, 'erro ' + i, 't' + i);
  assert.deepEqual(l.map(e => e.texto), ['erro 3', 'erro 4', 'erro 5', 'erro 6', 'erro 7']);
  l = L.juntarErro(l, 'erro 4', 't9');
  assert.equal(l.length, 5);
  assert.deepEqual(l[4], { quando: 't9', texto: 'erro 4' });
  assert.equal(L.juntarErro(l, '  ', 't10'), l);
});
test('avisoDeErro distingue falhas de avisos normais', () => {
  assert.ok(L.avisoDeErro('Erro ao guardar na nuvem: x'));
  assert.ok(L.avisoDeErro('Não consegui gerar o Excel.'));
  assert.ok(!L.avisoDeErro('Orçamento guardado.'));
  assert.ok(!L.avisoDeErro('Dados atualizados.'));
});
test('browser reconhece Edge antes de Chrome', () => {
  assert.equal(L.browser('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0'), 'Edge 143, Windows');
  assert.equal(L.browser('Mozilla/5.0 (X11; Linux) Gecko Firefox/140.0'), 'Firefox 140, Linux');
  assert.equal(L.browser(''), 'Browser desconhecido');
});
test('falta exige texto com conteúdo', () => {
  assert.ok(L.falta({ texto: '   ' }));
  assert.ok(L.falta({ texto: 'a'.repeat(4001) }));
  assert.equal(L.falta({ texto: 'Não grava' }), '');
});
test('meus e novidades: só os da pessoa, e só até serem vistos', () => {
  const l = [r({ id: '1' }), r({ id: '2', autor_id: 'outro', tratado_em: '2030-01-02T10:00:00Z' }),
    r({ id: '3', criado_em: '2030-01-03T10:00:00Z', tratado_em: '2030-01-04T10:00:00+00:00' }),
    r({ id: '4', tratado_em: '2030-01-04T10:00:00Z', visto_em: '2030-01-04T11:00:00Z' })];
  assert.deepEqual(L.meus(l, 'eu').map(x => x.id), ['3', '1', '4']);
  assert.equal(L.novidades(l, 'eu'), 1);
  assert.equal(L.novidades(l, null), 0);
});
test('aviso do botão: soma respostas e novos, e diz de que são', () => {
  assert.deepEqual(L.aviso(0, 0), { n: 0, texto: '' });
  assert.deepEqual(L.aviso(1, 0), { n: 1, texto: '1 reporte teu com novidades' });
  assert.deepEqual(L.aviso(2, 3), { n: 5, texto: '2 reportes teus com novidades, 3 reportes por ver no quadro' });
});
test('colunas: parados primeiro, depois os mais antigos; filtro por tipo', () => {
  const l = [r({ id: 'b', criado_em: '2030-01-02T10:00:00Z' }), r({ id: 'a' }), r({ id: 'p', gravidade: 'parado', criado_em: '2030-01-05T10:00:00Z' }), r({ id: 's', tipo: 'sugestao', estado: 'aceite' })];
  assert.deepEqual(L.colunas(l)[0].itens.map(x => x.id), ['p', 'a', 'b']);
  assert.deepEqual(L.colunas(l, { tipo: 'sugestao' }).map(c => c.n), [0, 1, 0, 0]);
  assert.equal(L.porTratar(l), 3);
});
test('podeMover: só para outro estado que exista', () => {
  assert.ok(L.podeMover(r({}), 'em_curso'));
  assert.ok(L.podeMover(r({ estado: 'fechado' }), 'novo'));
  assert.ok(!L.podeMover(r({}), 'novo'));
  assert.ok(!L.podeMover(r({}), 'apagado'));
});
test('colunas: dos fechados mostra os últimos e diz quantos esconde', () => {
  const l = Array.from({ length: 20 }, (_, i) => r({ id: String(i), estado: 'fechado', tratado_em: `2030-01-${String(i + 1).padStart(2, '0')}T10:00:00Z` }));
  const c = L.colunas(l)[3];
  assert.deepEqual([c.n, c.itens.length, c.escondidos, c.itens[0].id], [20, 15, 5, '19']);
  assert.equal(L.colunas(l, { todosFechados: true })[3].itens.length, 20);
});
test('paraClaude leva o contexto e nunca o nome', () => {
  const s = L.paraClaude(r({ numero: 7, autor_nome: 'Pessoa Inventada', gravidade: 'parado', contexto: { versao: 'v.1', browser: 'Edge 143', janela: '1200 × 800', erros: [{ quando: '10:00', texto: 'x falhou' }] }, tem_imagem: true }));
  assert.match(s, /Erro n\.º 7/); assert.match(s, /Não, estou parado/); assert.match(s, /- 10:00: x falhou/); assert.match(s, /imagem/);
  assert.ok(!s.includes('Pessoa Inventada'));
});
