// E-mail aos recursos humanos com as ausências aprovadas (ou o mapa anual de férias, com o Excel em anexo), depois de o diretor
// o confirmar na app. Sai pela caixa do sistema, com as chefias em cópia e "responder para" quem confirmou.
// Usa sempre a sessão da pessoa, nunca a service role: quem pode ler e marcar é decidido na base (supabase/ausencias_pedidos.sql).
// Variáveis: as do lembrete-horas (MS_*) e as automáticas do Supabase. Ver LEIAME.md.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { enviarComAnexos, hojeLisboaISO } from '../_shared/comum.ts';
import { executar, type Base, type Pessoa } from './executar.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// deno-lint-ignore no-explicit-any
async function dados(q: PromiseLike<{ data: any; error: { message: string } | null }>): Promise<any> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return resposta({ erro: 'Método não suportado.' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false }, global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: u } = await db.auth.getUser();
  if (!u?.user) return resposta({ erro: 'Sessão inválida: volta a entrar na app.' }, 401);
  let pedido;
  try { pedido = await req.json(); } catch { return resposta({ erro: 'Pedido ilegível.' }, 400); }

  const base: Base = {
    pedido: id => dados(db.from('ausencias_pedidos').select('recurso_id,processo_id,estado,rh_em').eq('id', id).maybeSingle()),
    processo: id => dados(db.from('ferias_processos').select('departamento_id,ano').eq('id', id).maybeSingle()),
    departamento: id => dados(db.from('departamentos').select('nome,diretor_id').eq('id', id).maybeSingle()),
    lideres: async id => (await dados(db.from('equipas').select('lider_id').eq('departamento_id', id))).map((e: { lider_id: string | null }) => e.lider_id),
    pessoas: ids => dados(db.from('recursos').select('id,nome,email,ativo,data_saida').in('id', ids)) as Promise<Pessoa[]>,
    emailRH: async () => (await dados(db.from('configuracoes').select('email_rh').eq('id', 1).maybeSingle()))?.email_rh ?? '',
    rpc: (nome, args) => dados(db.rpc(nome, args ?? {})),
  };
  try {
    const r = await executar(pedido, u.user.email ?? '', hojeLisboaISO(), base, enviarComAnexos);
    return resposta(r.corpo, r.status);
  } catch (e) {
    console.error('AUSENCIAS-RH:', (e as Error).message);
    return resposta({ erro: `Não consegui preparar o e-mail: ${(e as Error).message}` }, 500);
  }
});
