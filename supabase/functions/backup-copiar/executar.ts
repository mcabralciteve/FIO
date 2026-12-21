// Lista os backups do bucket e cria um endereço de descarga temporário para cada um. Só LÊ: não grava nem apaga nada.
// O armazenamento é passado de fora, para se poder testar.
import { nomeValido, Pasta, PASTAS, VALIDADE_S } from './logica.ts';

type Resultado<T> = PromiseLike<{ data: T | null; error: { message: string } | null }>;
export interface Armazem {
  list(pasta: string, opcoes: { limit: number }): Resultado<{ name: string; metadata?: { size?: number } | null }[]>;
  createSignedUrls(caminhos: string[], segundos: number): Resultado<{ path: string | null; signedUrl: string; error: string | null }[]>;
}
export interface Ficheiro { pasta: Pasta; nome: string; data: string; bytes: number | null; url: string }

export async function listarParaCopia(armazem: Armazem, segundos = VALIDADE_S): Promise<Ficheiro[]> {
  const todos: Ficheiro[] = [];
  for (const pasta of PASTAS) {
    const { data, error } = await armazem.list(pasta, { limit: 1000 });
    if (error) throw new Error(`não foi possível listar ${pasta}: ${error.message}`);
    const nossos = (data ?? []).flatMap(f => {
      const d = nomeValido(pasta, f.name);
      const tamanho = Number(f.metadata?.size);
      return d ? [{ pasta, nome: f.name, data: d, bytes: Number.isFinite(tamanho) && tamanho >= 0 ? tamanho : null }] : [];
    });
    if (!nossos.length) continue;
    const { data: urls, error: erroUrls } = await armazem.createSignedUrls(nossos.map(f => `${pasta}/${f.nome}`), segundos);
    if (erroUrls || !urls) throw new Error(`não foi possível criar os endereços de ${pasta}: ${erroUrls?.message ?? 'resposta vazia'}`);
    const porCaminho = new Map(urls.filter(u => u.path && u.signedUrl && !u.error).map(u => [u.path as string, u.signedUrl]));
    for (const f of nossos) {
      const url = porCaminho.get(`${pasta}/${f.nome}`);
      if (!url) throw new Error(`sem endereço para ${pasta}/${f.nome}`);
      todos.push({ ...f, url });
    }
  }
  return todos.sort((a, b) => a.pasta.localeCompare(b.pasta) || a.nome.localeCompare(b.nome));
}
