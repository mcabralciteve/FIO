// O circuito do e-mail do pedido de viatura, com a base e o envio passados de fora, para se poder testar.
import { assunto, EMAIL, ficheiro, htmlDoTexto, limpar, mesmos, validar, type PedidoViatura } from './logica.ts';

export interface Pessoa { id: string; nome: string; email: string | null; ativo?: boolean | null; data_saida?: string | null }
export interface Base {                            // sempre com a sessão de quem pede
  eu(): Promise<string | null>;                    // a pessoa ativa desta conta
  reserva(id: string): Promise<{ requisitante_id: string | null } | null>;
  pessoas(ids: string[]): Promise<Pessoa[]>;
  emailsViaturas(): Promise<string[]>;
}
export interface Mensagem { para: string[]; cc: string[]; responderPara: string[]; assunto: string; html: string; anexos: { nome: string; tipo: string; base64: string }[] }
export interface Saida { status: number; corpo: Record<string, unknown> }

const erro = (status: number, texto: string): Saida => ({ status, corpo: { erro: texto } });
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export async function executar(p: PedidoViatura, meuEmail: string, hoje: string, base: Base, enviar: (m: Mensagem) => Promise<void>): Promise<Saida> {
  const mau = validar(p);
  if (mau) return erro(400, mau);
  const eu = await base.eu();
  if (!eu) return erro(403, 'Sessão sem pessoa ativa associada.');
  // Um pedido novo é sempre de quem o envia; ao alterar, o requisitante continua a ser o do pedido.
  let requisitante = eu;
  if (p.reservaId) {
    const r = await base.reserva(p.reservaId);
    if (!r) return erro(404, 'O pedido que estavas a alterar já não existe.');
    requisitante = r.requisitante_id ?? eu;
  }

  // Os destinatários saem sempre da base; o que veio da app só confirma que são os que a pessoa viu.
  const ids = [...new Set([...p.participantes, requisitante, eu])];
  const gente = (await base.pessoas(ids)).filter(g => g.ativo !== false && (!g.data_saida || g.data_saida >= hoje));
  const emailDe = (id: string) => gente.find(g => g.id === id)?.email;
  const para = limpar(await base.emailsViaturas()), cc = limpar(ids.map(emailDe), para);
  if (!para.length) return erro(400, 'Faltam os e-mails da equipa de viaturas em Configurações → Viaturas.');
  const invalido = [...para, ...cc].find(x => !EMAIL.test(x));
  if (invalido) return erro(400, `Endereço inválido: ${invalido}`);
  if (!mesmos(para, p.para) || !mesmos(cc, p.cc)) return erro(409, 'Os destinatários mudaram entretanto. Atualiza a página e confirma de novo.');

  const conta = EMAIL.test(meuEmail) ? [meuEmail] : [], respostas = limpar([emailDe(requisitante), emailDe(eu)]);
  const m: Mensagem = {
    para, cc, responderPara: respostas.length ? respostas : conta, assunto: assunto(p.projeto, p.dataInicio, !!p.reservaId),
    html: htmlDoTexto(p.corpoTexto), anexos: [{ nome: ficheiro(p.dataInicio), tipo: XLSX, base64: p.excelBase64 }],
  };
  if (p.teste) {
    if (!conta.length) return erro(400, 'A tua conta não tem e-mail.');
    Object.assign(m, { para: conta, cc: [], responderPara: conta, assunto: `[TESTE] ${m.assunto}` });
  }
  try { await enviar(m); } catch (e) { return erro(502, `Não consegui enviar o e-mail: ${(e as Error).message}`); }
  return { status: 200, corpo: { ok: true, teste: !!p.teste, para: m.para } };
}
