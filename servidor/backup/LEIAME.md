# Cópia diária dos backups para o servidor (Linux)

O `backup-automatico` guarda os backups no Supabase. Se o projeto Supabase se perder, perdem-se também. Este script copia-os
todas as madrugadas para uma pasta do servidor, fora do Git, e vai apagando os antigos com a **mesma regra** do Supabase:
os últimos 30 dias + o primeiro de cada mês durante 12 meses.

```
/srv/fio-backups/
  diario/     fio_AAAA-MM-DD.sql             dados
  estrutura/  fio_estrutura_AAAA-MM-DD.sql   tabelas, funções, regras de acesso
  contas/     fio_contas_AAAA-MM-DD.sql      contas de login, COM as passwords cifradas (confidencial)
  codigo/     fio_codigo_AAAA-MM-DD.zip      código (ramo main)
```

## Como funciona

1. Pede a lista à Edge Function `backup-copiar` (só lê; ver [o LEIAME dela](../../supabase/functions/backup-copiar/LEIAME.md)).
2. Descarrega só o que ainda não tem (ou o que mudou de tamanho).
3. Confere cada ficheiro **antes** de o guardar: o tamanho anunciado, a marca de fim de cada `.sql` e a integridade do `.zip`.
   Grava primeiro num `.parcial` e só no fim o põe no lugar: nunca fica um ficheiro a meio.
4. Aplica a retenção em cada pasta. **Não apaga nada** numa pasta em que algo falhou, nem quando o Supabase não tem nenhum
   backup nessa pasta. Assim, se o bucket for apagado, as cópias do servidor ficam intactas. Ficheiros com outros nomes nunca
   são apagados.
5. Dá erro (código de saída 1) se a cópia mais recente de alguma pasta tiver mais de um dia, ou seja, se o backup do Supabase
   tiver parado.

Só o dono (`fiobackup`) escreve. Quem correu o instalador com `sudo` pode ler (ACL, vale logo, também para as cópias futuras), para as cópias se verem no gestor de ficheiros e em `backups-servidor/` no projeto. Mais ninguém lhes chega. A configuração (`/etc/fio-backup`) continua só do dono. Precisa só de `python3` (3.8 ou mais recente), sem pacotes.

## Instalação (uma vez)

Antes: instalar a Edge Function `backup-copiar` e o segredo `BACKUP_COPIA_SECRET` (ver o LEIAME dela).

Levar esta pasta para o servidor (por exemplo `scp -r servidor/backup <servidor>:~/fio-backup`) e correr os comandos a partir dela.

```bash
# 1. Utilizador próprio, sem login, dono das cópias
sudo useradd --system --create-home --shell /usr/sbin/nologin fiobackup

# 2. Script, configuração, cópias e registo
sudo install -d -o root -g root -m 755 /opt/fio-backup
sudo install -o root -g root -m 755 copiar_backups.py /opt/fio-backup/
sudo install -d -o fiobackup -g fiobackup -m 700 /etc/fio-backup /srv/fio-backups /var/log/fio-backup
sudo install -o fiobackup -g fiobackup -m 600 config.env.exemplo /etc/fio-backup/config.env
sudo nano /etc/fio-backup/config.env      # preencher <ref> e o segredo

# 3. Primeira cópia, à mão (descarrega tudo o que há no bucket)
sudo -u fiobackup python3 /opt/fio-backup/copiar_backups.py /etc/fio-backup/config.env
```

A última linha deve dizer `OK: N novo(s) ...`. Confirmar com `sudo ls -l /srv/fio-backups/*`.

## Agendar (cron)

O backup do Supabase corre às 03:00 UTC. A cópia corre às 05:30 do servidor:

```bash
sudo crontab -u fiobackup -e
```

```
30 5 * * * /usr/bin/python3 /opt/fio-backup/copiar_backups.py /etc/fio-backup/config.env >> /var/log/fio-backup/copia.log 2>&1
```

## Vigiar

- Última execução: `sudo tail -n 20 /var/log/fio-backup/copia.log`. Cada execução acaba com `OK: ...` ou `COM PROBLEMAS: ...`.
- Problemas: `sudo grep ERRO /var/log/fio-backup/copia.log | tail`.
- O registo cresce umas linhas por dia; não precisa de rotação.

## Restaurar

Os ficheiros são os mesmos do bucket: seguir [supabase/RESTAURAR.md](../../supabase/RESTAURAR.md).

## Testes

```bash
python3 -m unittest discover -s servidor/backup
```

Sem rede: a Edge Function e as descargas são simuladas em memória.
