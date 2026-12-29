// Lógica pura do e-mail aos recursos humanos: validar o pedido, juntar os destinatários e montar a mensagem.

export interface PedidoEmail {
  tipo: 'pedido' | 'mapa'; id: string;             // id do pedido de ausência, ou do registo anual de férias
  para: string; cc: string[];                      // os que a pessoa viu na pré-visualização: só servem para confirmar
  corpoTexto: string; teste?: boolean;
  pedidos?: string[]; excelBase64?: string;        // só no mapa
}

export const LIMITE_EXCEL = 3 * 1024 * 1024;       // bytes; o Graph aceita cerca de 4 MB por mensagem
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

export function validar(p: PedidoEmail): string {
  if (!p || typeof p !== 'object' || !['pedido', 'mapa'].includes(p.tipo) || !UUID.test(String(p.id))) return 'Pedido inválido.';
  if (typeof p.para !== 'string' || !Array.isArray(p.cc) || typeof p.corpoTexto !== 'string') return 'Pedido inválido.';
  if (!p.corpoTexto.trim()) return 'Falta o texto do e-mail.';
  if (p.corpoTexto.length > 20000) return 'O texto do e-mail é demasiado longo.';
  if (p.tipo === 'mapa') {
    if (!Array.isArray(p.pedidos) || p.pedidos.length > 2000 || !p.pedidos.every(x => UUID.test(String(x)))) return 'Pedido inválido.';
    const b = String(p.excelBase64 ?? '');
    // "UEsDB" = assinatura de um ficheiro .xlsx (zip)
    if (!b.startsWith('UEsDB') || !/^[A-Za-z0-9+/]+={0,2}$/.test(b)) return 'Falta o Excel do mapa de férias.';
    if (b.length * 3 / 4 > LIMITE_EXCEL) return 'O Excel é demasiado grande para enviar por e-mail.';
  }
  return '';
}

// Endereços limpos, sem repetidos e sem os que já estão em "excepto".
export function limpar(l: (string | null | undefined)[], excepto: string[] = []): string[] {
  const vistos = new Set(excepto.map(x => x.trim().toLowerCase())), r: string[] = [];
  for (const x of l) {
    const e = String(x ?? '').trim();
    if (!e || vistos.has(e.toLowerCase())) continue;
    vistos.add(e.toLowerCase()); r.push(e);
  }
  return r;
}

export function mesmos(a: string[], b: string[]): boolean {
  const n = (l: string[]) => limpar(l).map(x => x.toLowerCase()).sort().join('|');
  return n(a) === n(b);
}

const escapar = (t: string) => t.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
// O e-mail sai de um endereço oficial: o texto do browser nunca é tratado como HTML.
export function htmlDoTexto(t: string): string {
  return t.replace(/\r\n/g, '\n').trim().split(/\n{2,}/).map(p => `<p style="margin:0 0 12px;">${escapar(p.trim()).replace(/\n/g, '<br>')}</p>`).join('');
}

// Igual ao nome que a app mostra (AusPedidosLogica.ficheiroMapa).
export const ficheiroMapa = (dep: string, ano: number) => `Ferias_${dep.normalize('NFD').replace(/[^A-Za-z0-9]+/g, '')}_${ano}.xlsx`;
