# Cópia dos backups para fora do Supabase

A função `backup-copiar` entrega a lista dos backups do bucket privado `backups-fio` (as quatro pastas: `diario`, `estrutura`,
`contas`, `codigo`), com o tamanho de cada ficheiro e um endereço de descarga válido por **15 minutos**. Quem a chama é o
script do servidor, `servidor/backup/copiar_backups.py` (instalação e `cron`: [../../../servidor/backup/LEIAME.md](../../../servidor/backup/LEIAME.md)).

- **Só lê.** Lista e cria endereços de descarga; não grava, não substitui e não apaga nada.
- **Segredo próprio:** `BACKUP_COPIA_SECRET` (cabeçalho `x-backup-secret`), diferente do `CRON_SECRET`. Quem o tiver
  consegue descarregar os backups (incluindo as contas, com as passwords cifradas), mas não alterar nada. Com menos de 32
  carateres a função recusa todos os pedidos.
- Só `GET`. Só entrega ficheiros com os nomes exatos que o `backup-automatico` escreve em cada pasta.

## Instalação (uma vez)

1. Gerar o segredo (64 carateres): `openssl rand -hex 32`. Guardá-lo no gestor de passwords.
2. Painel do Supabase → Edge Functions → Secrets → `BACKUP_COPIA_SECRET` = esse valor.
3. Publicar:
   ```bash
   supabase functions deploy backup-copiar --no-verify-jwt
   ```
4. Testar a partir do servidor, com o próprio script (ver o LEIAME do servidor). Não escrever o segredo na linha de comandos:
   fica no histórico da shell.

Se o segredo for exposto: gerar um novo, trocá-lo no painel e no `config.env` do servidor.
