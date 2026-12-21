// Lógica pura (sem rede nem base de dados) da função backup-copiar: que ficheiros do bucket se entregam e a verificação do
// segredo. Os nomes e as pastas são os mesmos do backup-automatico (importados de lá, para nunca divergirem).
import { BUCKET, dataDoNome, nomeDaParte, nomeDoDia, Parte, PASTA } from '../backup-automatico/logica.ts';

export { BUCKET };
export const PASTAS = [PASTA, 'estrutura', 'contas', 'codigo'] as const;
export type Pasta = typeof PASTAS[number];
export const VALIDADE_S = 900;     // cada endereço de descarga vale 15 minutos
export const SEGREDO_MINIMO = 32;  // um segredo curto demais é recusado: a função não entrega nada

// A data do ficheiro, se o nome for exatamente o que o backup-automatico escreve nessa pasta; senão null.
export function nomeValido(pasta: Pasta, nome: string): string | null {
  const data = dataDoNome(nome);
  if (!data) return null;
  const esperado = pasta === PASTA ? nomeDoDia(data) : nomeDaParte(pasta as Parte, data);
  return esperado === nome ? data : null;
}

// Compara o segredo recebido sem revelar, pelo tempo de resposta, quantos carateres acertou.
export function segredoCerto(recebido: string | null, esperado: string): boolean {
  if (esperado.length < SEGREDO_MINIMO || !recebido) return false;
  const a = new TextEncoder().encode(recebido);
  const b = new TextEncoder().encode(esperado);
  let diferenca = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diferenca |= (a[i] ?? 0) ^ b[i];
  return diferenca === 0;
}
