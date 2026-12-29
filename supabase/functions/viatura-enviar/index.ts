// E-mail do pedido de reserva de viatura, com o Mapa de Despesas (Excel) em anexo, para a equipa de viaturas.
// Sai pela caixa do sistema, com quem vai e quem pede em cópia, e "responder para" quem pede.
// Usa sempre a sessão da pessoa, nunca a service role. Variáveis: as do lembrete-horas (MS_*) e as automáticas do Supabase. Ver LEIAME.md.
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
    eu: () => dados(db.rpc('ausencias_eu')),       // de supabase/ausencias_pedidos.sql: a pessoa ativa desta sessão
    reserva: id => dados(db.from('reservas_viatura').select('requisitante_id').eq('id', id).maybeSingle()),
    pessoas: ids => dados(db.from('recursos').select('id,nome,email,ativo,data_saida').in('id', ids)) as Promise<Pessoa[]>,
    emailsViaturas: async () => {
      const c = await dados(db.from('configuracoes').select('email_viaturas_1,email_viaturas_2').eq('id', 1).maybeSingle());
      return [c?.email_viaturas_1 ?? '', c?.email_viaturas_2 ?? ''];
    },
  };
  try {
    const r = await executar(pedido, u.user.email ?? '', hojeLisboaISO(), base, enviarComAnexos);
    return resposta(r.corpo, r.status);
  } catch (e) {
    console.error('VIATURA-ENVIAR:', (e as Error).message);
    return resposta({ erro: `Não consegui preparar o e-mail: ${(e as Error).message}` }, 500);
  }
});
