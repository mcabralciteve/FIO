// O circuito do e-mail aos RH, com a base e o envio passados de fora, para se poder testar.
import { EMAIL, ficheiroMapa, htmlDoTexto, limpar, mesmos, validar, type PedidoEmail } from './logica.ts';

export interface Pessoa { id: string; nome: string; email: string | null; ativo?: boolean | null; data_saida?: string | null }
export interface Base {                            // sempre com a sessão de quem pede: a base decide o que pode ler e marcar
  pedido(id: string): Promise<{ recurso_id: string; processo_id: string | null; estado: string; rh_em: string | null } | null>;
  processo(id: string): Promise<{ departamento_id: string; ano: number } | null>;
  departamento(id: string): Promise<{ nome: string; diretor_id: string | null } | null>;
  lideres(departamento: string): Promise<(string | null)[]>;
  pessoas(ids: string[]): Promise<Pessoa[]>;
  emailRH(): Promise<string>;
  rpc(nome: string, args?: Record<string, unknown>): Promise<unknown>;   // atira erro se falhar
}
export interface Mensagem { para: string[]; cc: string[]; responderPara: string[]; assunto: string; html: string; anexos: { nome: string; tipo: string; base64: string }[] }
export interface Saida { status: number; corpo: Record<string, unknown> }

const erro = (status: number, texto: string): Saida => ({ status, corpo: { erro: texto } });
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export async function executar(p: PedidoEmail, meuEmail: string, hoje: string, base: Base, enviar: (m: Mensagem) => Promise<void>): Promise<Saida> {
  const mau = validar(p);
  if (mau) return erro(400, mau);
  const eu = await base.rpc('ausencias_eu') as string | null, admin = await base.rpc('app_e_admin') === true;
  if (!eu && !admin) return erro(403, 'Sessão sem pessoa ativa associada.');

  let chefias: (string | null)[], assunto: string, marcar: () => Promise<unknown>;
  const anexos: Mensagem['anexos'] = [];
  if (p.tipo === 'pedido') {
    const ped = await base.pedido(p.id);
    if (!ped) return erro(404, 'Não encontrei o pedido.');
    const diretor = await base.rpc('ausencias_diretor', { p_recurso: ped.recurso_id }) as string | null;
    if (!admin && (!eu || eu !== diretor)) return erro(403, 'Só o diretor comunica aos RH.');
    if (ped.estado !== 'aprovado') return erro(409, 'O pedido não está aprovado.');
    if (ped.rh_em) return erro(409, 'Este pedido já foi comunicado aos RH.');
    chefias = [await base.rpc('ausencias_lider', { p_recurso: ped.recurso_id }) as string | null, diretor];
    const [pessoa] = await base.pessoas([ped.recurso_id]);
    assunto = `Ausência aprovada: ${pessoa?.nome ?? ''}`;
    marcar = () => base.rpc('ausencias_marcar_rh', { p_pedido: p.id });
  } else {
    const pr = await base.processo(p.id);
    if (!pr) return erro(404, 'Não encontrei o registo de férias.');
    if (await base.rpc('ausencias_dirijo', { p_departamento: pr.departamento_id }) !== true) return erro(403, 'Só o diretor do departamento submete as férias aos RH.');
    const dep = await base.departamento(pr.departamento_id);
    if (!dep) return erro(404, 'Não encontrei o departamento.');
    chefias = [dep.diretor_id, ...await base.lideres(pr.departamento_id)];
    assunto = `Mapa de férias ${pr.ano}: ${dep.nome}`;
    anexos.push({ nome: ficheiroMapa(dep.nome, pr.ano), tipo: XLSX, base64: p.excelBase64! });
    marcar = () => base.rpc('ferias_marcar_rh', { p_processo: p.id, p_pedidos: p.pedidos });
  }

  // Os destinatários saem sempre da base; o que veio da app só confirma que são os que a pessoa viu.
  const ids = [...new Set(chefias.filter((x): x is string => !!x))];
  const gente = ids.length ? await base.pessoas(ids) : [];
  const para = (await base.emailRH()).trim();
  const cc = limpar(ids.map(id => gente.find(g => g.id === id)).filter(g => g && g.ativo !== false && (!g.data_saida || g.data_saida >= hoje)).map(g => g!.email), [para]);
  if (!para) return erro(400, 'Falta o e-mail dos RH em Configurações → Equipa.');
  const invalido = [para, ...cc].find(x => !EMAIL.test(x));
  if (invalido) return erro(400, `Endereço inválido: ${invalido}`);
  if (!mesmos([para], [p.para]) || !mesmos(cc, limpar(p.cc, [para]))) return erro(409, 'Os destinatários mudaram entretanto. Atualiza a página e confirma de novo.');

  const eleito = EMAIL.test(meuEmail) ? [meuEmail] : [];
  const m: Mensagem = { para: [para], cc, responderPara: eleito, assunto, html: htmlDoTexto(p.corpoTexto), anexos };
  if (p.teste) {
    if (!eleito.length) return erro(400, 'A tua conta não tem e-mail.');
    Object.assign(m, { para: eleito, cc: [], assunto: `[TESTE] ${assunto}` });
  }
  try { await enviar(m); } catch (e) { return erro(502, `Não consegui enviar o e-mail: ${(e as Error).message}`); }
  if (p.teste) return { status: 200, corpo: { ok: true, teste: true, para: m.para } };
  // Já saiu: se a marca falhar, a app fica a saber e tenta de novo só a marca.
  try { await marcar(); } catch (e) { console.error('AUSENCIAS-RH: enviado, por marcar:', (e as Error).message); return { status: 200, corpo: { ok: true, marcado: false } }; }
  return { status: 200, corpo: { ok: true, marcado: true } };
}
