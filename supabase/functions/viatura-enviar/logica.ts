// Lógica pura do e-mail do pedido de reserva de viatura: validar o pedido e montar a mensagem.
// Endereços e texto usam as regras da ausencias-rh (o texto do browser nunca é tratado como HTML).
import { EMAIL, htmlDoTexto, limpar, mesmos } from '../ausencias-rh/logica.ts';
export { EMAIL, htmlDoTexto, limpar, mesmos };

export interface PedidoViatura {
  reservaId?: string | null;                 // só quando altera um pedido já enviado
  projeto: string; dataInicio: string;       // para o assunto e o nome do ficheiro
  participantes: string[];                   // ids das outras pessoas que vão
  para: string[]; cc: string[];              // os que a pessoa viu no resumo: só servem para confirmar
  corpoTexto: string; excelBase64: string; teste?: boolean;
}

export const LIMITE_EXCEL = 2 * 1024 * 1024;   // bytes; o modelo tem menos de 100 KB
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validar(p: PedidoViatura): string {
  const textos = (l: unknown) => Array.isArray(l) && l.length <= 30 && l.every(x => typeof x === 'string');
  if (!p || typeof p !== 'object' || (p.reservaId && !UUID.test(String(p.reservaId)))) return 'Pedido inválido.';
  if (!textos(p.para) || !textos(p.cc) || !textos(p.participantes) || !p.participantes.every(x => UUID.test(x))) return 'Pedido inválido.';
  if (typeof p.projeto !== 'string' || !p.projeto.trim() || p.projeto.length > 300) return 'Falta o projeto ou a atividade.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.dataInicio))) return 'Falta a data de início.';
  if (typeof p.corpoTexto !== 'string' || !p.corpoTexto.trim()) return 'Falta o texto do e-mail.';
  if (p.corpoTexto.length > 20000) return 'O texto do e-mail é demasiado longo.';
  const b = String(p.excelBase64 ?? '');
  // "UEsDB" = assinatura de um ficheiro .xlsx (zip)
  if (!b.startsWith('UEsDB') || !/^[A-Za-z0-9+/]+={0,2}$/.test(b)) return 'Falta o Excel do pedido.';
  if (b.length * 3 / 4 > LIMITE_EXCEL) return 'O Excel é demasiado grande para enviar por e-mail.';
  return '';
}

// Iguais aos da app (App.mensagemReservaViatura e ReservaViatura.nomeFicheiro).
export function assunto(projeto: string, dataInicio: string, alteracao: boolean): string {
  const [, m, d] = dataInicio.split('-');
  return `${alteracao ? 'ALTERAÇÃO — ' : ''}Reserva de Viatura — ${projeto.replace(/\s+/g, ' ').trim()} — ${d}/${m}`;
}
export function ficheiro(dataInicio: string): string {
  const [a, m, d] = dataInicio.split('-');
  return `DFRH008_rev12_Mapa_despesas_${d}${m}${a}.xlsx`;
}
