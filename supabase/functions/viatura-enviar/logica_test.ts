import { assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { executar, type Base, type Mensagem } from './executar.ts';
import { assunto, ficheiro, validar, type PedidoViatura } from './logica.ts';

const U = (n: number) => `00000000-0000-4000-8000-00000000000${n}`, EU = U(1), COL = U(2), REQ = U(3), RES = U(9);
const pedido = (x: Partial<PedidoViatura> = {}): PedidoViatura => ({
  projeto: 'EX-1 - Exemplo', dataInicio: '2027-01-12', participantes: [COL], para: ['v1@x.pt', 'v2@x.pt'], cc: ['col@x.pt', 'eu@x.pt'],
  corpoTexto: 'Pedido <b>x</b>', excelBase64: 'UEsDBAAAAAAA', ...x,
});
function montar(o: { eu?: string | null; semViaturas?: boolean; colSaiu?: boolean; falha?: boolean } = {}) {
  const enviados: Mensagem[] = [];
  const P = [{ id: EU, nome: 'Eu', email: 'eu@x.pt' }, { id: COL, nome: 'Col', email: 'col@x.pt', data_saida: o.colSaiu ? '2026-01-01' : null }, { id: REQ, nome: 'Req', email: 'req@x.pt' }];
  const base: Base = {
    eu: () => Promise.resolve(o.eu === undefined ? EU : o.eu),
    reserva: id => Promise.resolve(id === RES ? { requisitante_id: REQ } : null),
    pessoas: ids => Promise.resolve(P.filter(p => ids.includes(p.id))),
    emailsViaturas: () => Promise.resolve(o.semViaturas ? ['', ''] : [' v1@x.pt ', 'v2@x.pt']),
  };
  const correr = (p: PedidoViatura) => executar(p, 'conta@x.pt', '2026-12-29', base, m => { if (o.falha) return Promise.reject(new Error('403')); enviados.push(m); return Promise.resolve(); });
  return { correr, enviados };
}

Deno.test('pedido novo: vai para as viaturas, com quem vai e quem pede em cópia, e com o Excel', async () => {
  const t = montar(), r = await t.correr(pedido()), m = t.enviados[0];
  assertEquals(r.status, 200);
  assertEquals([m.para, m.cc, m.responderPara], [['v1@x.pt', 'v2@x.pt'], ['col@x.pt', 'eu@x.pt'], ['eu@x.pt']]);
  assertEquals(m.assunto, 'Reserva de Viatura — EX-1 - Exemplo — 12/01');
  assertEquals(m.anexos.map(a => a.nome), ['DFRH008_rev12_Mapa_despesas_12012027.xlsx']);
  assertStringIncludes(m.html, '&lt;b&gt;');
});

Deno.test('alteração feita por outra pessoa: o requisitante fica em cópia e recebe as respostas', async () => {
  const t = montar(), r = await t.correr(pedido({ reservaId: RES, cc: ['eu@x.pt', 'req@x.pt', 'col@x.pt'] }));
  assertEquals(r.status, 200);
  assertEquals(t.enviados[0].responderPara, ['req@x.pt', 'eu@x.pt']);
  assertStringIncludes(t.enviados[0].assunto, 'ALTERAÇÃO — ');
});

Deno.test('teste: só para quem pede', async () => {
  const t = montar(), r = await t.correr(pedido({ teste: true }));
  assertEquals(r.corpo, { ok: true, teste: true, para: ['conta@x.pt'] });
  assertEquals([t.enviados[0].cc, t.enviados[0].assunto.startsWith('[TESTE] ')], [[], true]);
});

Deno.test('não envia: sem pessoa, sem viaturas, pedido desaparecido ou com outros destinatários', async () => {
  const casos: [Parameters<typeof montar>[0], Partial<PedidoViatura>, number][] = [
    [{ eu: null }, {}, 403], [{ semViaturas: true }, {}, 400], [{}, { reservaId: U(8) }, 404],
    [{}, { cc: ['fora@y.pt'] }, 409], [{}, { para: ['fora@y.pt'] }, 409], [{ colSaiu: true }, {}, 409],
  ];
  for (const [o, x, status] of casos) {
    const t = montar(o), r = await t.correr(pedido(x));
    assertEquals([r.status, t.enviados.length], [status, 0]);
  }
});

Deno.test('se o envio falhar, diz porquê', async () => {
  const r = await montar({ falha: true }).correr(pedido());
  assertEquals([r.status, r.corpo.erro], [502, 'Não consegui enviar o e-mail: 403']);
});

Deno.test('valida o pedido', () => {
  assertEquals(validar(pedido()), '');
  for (const x of [{ excelBase64: 'abc' }, { excelBase64: 'UEsDB' + 'A'.repeat(3 * 1024 * 1024) }, { corpoTexto: ' ' }, { projeto: '' }, { dataInicio: '12/01' }, { participantes: ['x'] }, { reservaId: 'x' }]) assertEquals(validar(pedido(x)) !== '', true);
  assertEquals(assunto('A\nB', '2027-01-12', false), 'Reserva de Viatura — A B — 12/01');
  assertEquals(ficheiro('2027-01-12'), 'DFRH008_rev12_Mapa_despesas_12012027.xlsx');
});
