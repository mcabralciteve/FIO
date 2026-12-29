import { assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { executar, type Base, type Mensagem } from './executar.ts';
import { ficheiroMapa, htmlDoTexto, validar, type PedidoEmail } from './logica.ts';

const ID = '00000000-0000-4000-8000-000000000001', XL = 'UEsDBAAAAAAA';
const pedido = (x: Partial<PedidoEmail> = {}): PedidoEmail => ({ tipo: 'pedido', id: ID, para: 'rh@x.pt', cc: ['tl@x.pt', 'dir@x.pt'], corpoTexto: 'Bom dia', ...x });
const mapa = (x: Partial<PedidoEmail> = {}) => pedido({ tipo: 'mapa', pedidos: [ID], excelBase64: XL, ...x });

function montar(o: { eu?: string | null; admin?: boolean; estado?: string; rh?: string | null; falhaEnvio?: boolean; falhaMarca?: boolean; tlSaiu?: boolean } = {}) {
  const eu = o.eu === undefined ? 'dir' : o.eu, enviados: Mensagem[] = [], marcas: string[] = [];
  const P = [{ id: 'dir', nome: 'Dina', email: 'dir@x.pt' }, { id: 'tl', nome: 'Tito', email: 'tl@x.pt', data_saida: o.tlSaiu ? '2027-01-01' : null }, { id: 'ana', nome: 'Ana', email: 'ana@x.pt' }];
  const base: Base = {
    pedido: () => Promise.resolve({ recurso_id: 'ana', processo_id: null, estado: o.estado ?? 'aprovado', rh_em: o.rh ?? null }),
    processo: () => Promise.resolve({ departamento_id: 'd', ano: 2027 }),
    departamento: () => Promise.resolve({ nome: 'Têxtil & Cor', diretor_id: 'dir' }),
    lideres: () => Promise.resolve(['tl', 'dir', null]),
    pessoas: ids => Promise.resolve(P.filter(p => ids.includes(p.id))),
    emailRH: () => Promise.resolve(' rh@x.pt '),
    rpc: nome => {
      const r: Record<string, unknown> = { ausencias_eu: eu, app_e_admin: !!o.admin, ausencias_diretor: 'dir', ausencias_lider: 'tl', ausencias_dirijo: !!o.admin || eu === 'dir' };
      if (nome in r) return Promise.resolve(r[nome]);
      if (o.falhaMarca) return Promise.reject(new Error('sem rede'));
      marcas.push(nome); return Promise.resolve(null);
    },
  };
  const correr = (p: PedidoEmail) => executar(p, 'dir@x.pt', '2027-02-01', base, m => { if (o.falhaEnvio) return Promise.reject(new Error('403')); enviados.push(m); return Promise.resolve(); });
  return { correr, enviados, marcas };
}

Deno.test('pedido aprovado: segue para os RH com as chefias em cópia e fica marcado', async () => {
  const t = montar(), r = await t.correr(pedido());
  assertEquals(r, { status: 200, corpo: { ok: true, marcado: true } });
  assertEquals([t.enviados[0].para, t.enviados[0].cc, t.enviados[0].responderPara, t.enviados[0].assunto], [['rh@x.pt'], ['tl@x.pt', 'dir@x.pt'], ['dir@x.pt'], 'Ausência aprovada: Ana']);
  assertEquals(t.marcas, ['ausencias_marcar_rh']);
});

Deno.test('mapa: leva o Excel, com o nome definido no servidor', async () => {
  const t = montar(), r = await t.correr(mapa());
  assertEquals(r.status, 200);
  assertEquals(t.enviados[0].anexos.map(a => a.nome), ['Ferias_TextilCor_2027.xlsx']);
  assertEquals(ficheiroMapa('Têxtil & Cor', 2027), 'Ferias_TextilCor_2027.xlsx');
  assertEquals(t.marcas, ['ferias_marcar_rh']);
});

Deno.test('não envia: sem permissão, por aprovar, repetido ou com outros destinatários', async () => {
  const casos: [Parameters<typeof montar>[0], PedidoEmail, number][] = [
    [{ eu: 'tl' }, pedido(), 403], [{ eu: 'tl' }, mapa(), 403], [{ eu: null }, pedido(), 403],
    [{ estado: 'diretor' }, pedido(), 409], [{ rh: '2027-01-02' }, pedido(), 409],
    [{}, pedido({ para: 'fora@y.com' }), 409], [{}, pedido({ cc: ['dir@x.pt'] }), 409], [{}, pedido({ cc: ['tl@x.pt', 'dir@x.pt', 'fora@y.com'] }), 409],
    [{ tlSaiu: true }, pedido(), 409],
  ];
  for (const [o, p, status] of casos) {
    const t = montar(o);
    assertEquals((await t.correr(p)).status, status);
    assertEquals([t.enviados.length, t.marcas.length], [0, 0]);
  }
  assertEquals((await montar({ eu: 'x', admin: true }).correr(pedido())).status, 200);
  assertEquals((await montar({ tlSaiu: true }).correr(pedido({ cc: ['DIR@x.pt'] }))).status, 200);
});

Deno.test('teste: só para quem pede, sem marcar', async () => {
  const t = montar(), r = await t.correr(mapa({ teste: true }));
  assertEquals(r.corpo.teste, true);
  assertEquals([t.enviados[0].para, t.enviados[0].cc, t.marcas], [['dir@x.pt'], [], []]);
  assertStringIncludes(t.enviados[0].assunto, '[TESTE]');
});

Deno.test('falha no envio não marca; falha na marca diz que já saiu', async () => {
  const a = montar({ falhaEnvio: true });
  assertEquals((await a.correr(pedido())).status, 502);
  assertEquals(a.marcas, []);
  assertEquals((await montar({ falhaMarca: true }).correr(pedido())).corpo, { ok: true, marcado: false });
});

Deno.test('pedidos inválidos e texto sem HTML', () => {
  assertEquals(validar(pedido()), '');
  for (const p of [pedido({ id: 'x' }), pedido({ corpoTexto: ' ' }), mapa({ excelBase64: '' }), mapa({ excelBase64: 'JVBERi0x' }), mapa({ pedidos: ['x'] }), pedido({ tipo: 'outro' as 'mapa' })]) assertEquals(validar(p) === '', false);
  assertEquals(htmlDoTexto('a <b>\r\nc\n\nd'), '<p style="margin:0 0 12px;">a &lt;b&gt;<br>c</p><p style="margin:0 0 12px;">d</p>');
});
