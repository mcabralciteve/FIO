import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { Armazem, listarParaCopia } from './executar.ts';
import { nomeValido, segredoCerto } from './logica.ts';

const SEGREDO = 'x'.repeat(40);

Deno.test('segredo: só o certo passa; vazio ou curto demais nunca passa', () => {
  assertEquals(segredoCerto(SEGREDO, SEGREDO), true);
  assertEquals(segredoCerto(SEGREDO + 'y', SEGREDO), false);
  assertEquals(segredoCerto(SEGREDO.slice(1), SEGREDO), false);
  assertEquals(segredoCerto(null, SEGREDO), false);
  assertEquals(segredoCerto('', ''), false);
  assertEquals(segredoCerto('curto', 'curto'), false); // segredo configurado com menos de 32 carateres: recusa tudo
});

Deno.test('nomes: cada pasta só aceita os seus próprios ficheiros', () => {
  assertEquals(nomeValido('diario', 'fio_2026-12-20.sql'), '2026-12-20');
  assertEquals(nomeValido('estrutura', 'fio_estrutura_2026-12-20.sql'), '2026-12-20');
  assertEquals(nomeValido('contas', 'fio_contas_2026-12-20.sql'), '2026-12-20');
  assertEquals(nomeValido('codigo', 'fio_codigo_2026-12-20.zip'), '2026-12-20');
  assertEquals(nomeValido('diario', 'fio_contas_2026-12-20.sql'), null);
  assertEquals(nomeValido('contas', 'fio_2026-12-20.sql'), null);
  assertEquals(nomeValido('codigo', 'fio_codigo_2026-12-20.sql'), null);
  assertEquals(nomeValido('diario', '../fio_2026-12-20.sql'), null);
  assertEquals(nomeValido('diario', 'notas.txt'), null);
});

function armazem(ficheiros: Record<string, number | undefined>, op: { falhaLista?: boolean; semUrl?: string } = {}) {
  const pedidos: string[] = [];
  const a: Armazem = {
    list: (pasta) => {
      pedidos.push('list ' + pasta);
      if (op.falhaLista) return Promise.resolve({ data: null, error: { message: 'em baixo' } });
      const nomes = Object.keys(ficheiros).filter(c => c.startsWith(pasta + '/'));
      return Promise.resolve({ data: nomes.map(c => ({ name: c.slice(pasta.length + 1), metadata: { size: ficheiros[c] } })), error: null });
    },
    createSignedUrls: (caminhos, segundos) => {
      pedidos.push(`assinar ${caminhos.length} ${segundos}`);
      return Promise.resolve({ data: caminhos.filter(c => c !== op.semUrl).map(c => ({ path: c, signedUrl: 'https://ref.supabase.co/x/' + c, error: null })), error: null });
    },
  };
  return { a, pedidos };
}

Deno.test('lista as quatro pastas, só os ficheiros nossos, com tamanho e endereço de 15 minutos', async () => {
  const { a, pedidos } = armazem({
    'diario/fio_2026-12-20.sql': 1300, 'diario/fio_2026-12-21.sql': 1310, 'diario/.emptyFolderPlaceholder': 0,
    'estrutura/fio_estrutura_2026-12-21.sql': 90, 'contas/fio_contas_2026-12-21.sql': 4,
    'codigo/fio_codigo_2026-12-21.zip': undefined,
  });
  const r = await listarParaCopia(a);
  assertEquals(r.map(f => `${f.pasta}/${f.nome} ${f.bytes}`), [
    'codigo/fio_codigo_2026-12-21.zip null', 'contas/fio_contas_2026-12-21.sql 4', 'diario/fio_2026-12-20.sql 1300',
    'diario/fio_2026-12-21.sql 1310', 'estrutura/fio_estrutura_2026-12-21.sql 90',
  ]);
  assertEquals(r[0].url, 'https://ref.supabase.co/x/codigo/fio_codigo_2026-12-21.zip');
  assertEquals(r[0].data, '2026-12-21');
  assertEquals(pedidos, ['list diario', 'assinar 2 900', 'list estrutura', 'assinar 1 900', 'list contas', 'assinar 1 900', 'list codigo', 'assinar 1 900']);
});

Deno.test('falhas: lista que não responde ou ficheiro sem endereço dão erro (nunca uma lista parcial)', async () => {
  await assertRejects(() => listarParaCopia(armazem({ 'diario/fio_2026-12-21.sql': 1 }, { falhaLista: true }).a), Error, 'não foi possível listar diario');
  await assertRejects(() => listarParaCopia(armazem({ 'diario/fio_2026-12-21.sql': 1 }, { semUrl: 'diario/fio_2026-12-21.sql' }).a), Error, 'sem endereço');
});
