// Entrega a lista dos backups do bucket privado "backups-fio", com um endereço de descarga de 15 minutos para cada um, ao
// script que os copia para o servidor (servidor/backup/copiar_backups.py). Só lê: não grava nem apaga nada.
// Protegida por um segredo PRÓPRIO (BACKUP_COPIA_SECRET, cabeçalho x-backup-secret), diferente do CRON_SECRET: quem o tiver
// só consegue descarregar os backups. Ver LEIAME.md.
import { criarDb, resposta } from '../_shared/comum.ts';
import { Armazem, listarParaCopia } from './executar.ts';
import { BUCKET, segredoCerto, VALIDADE_S } from './logica.ts';

const SEGREDO = Deno.env.get('BACKUP_COPIA_SECRET') ?? '';

Deno.serve(async (req) => {
  if (req.method !== 'GET') return resposta({ erro: 'só GET' }, 405);
  if (!segredoCerto(req.headers.get('x-backup-secret'), SEGREDO)) return resposta({ erro: 'não autorizado' }, 401);
  try {
    const ficheiros = await listarParaCopia(criarDb().storage.from(BUCKET) as unknown as Armazem);
    return resposta({ versao: 1, validade_s: VALIDADE_S, ficheiros });
  } catch (e) {
    console.error('BACKUP-COPIAR:', (e as Error).message);
    return resposta({ erro: (e as Error).message }, 500);
  }
});
