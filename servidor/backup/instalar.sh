#!/usr/bin/env bash
# Instala (ou atualiza) a cópia diária dos backups do FIO neste servidor. Correr com:
#   sudo bash /home/edias/FIO/servidor/backup/instalar.sh
# Pode correr-se mais do que uma vez: não apaga cópias, e só pede o segredo se ainda não houver configuração.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then echo "Corre com sudo: sudo bash $0"; exit 1; fi
AQUI="$(cd "$(dirname "$0")" && pwd)"
CONFIG=/etc/fio-backup/config.env

echo "1/5 Utilizador fiobackup"
id fiobackup >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin fiobackup

echo "2/5 Script e pastas"
install -d -m 755 /opt/fio-backup
install -m 755 "$AQUI/copiar_backups.py" /opt/fio-backup/
install -d -o fiobackup -g fiobackup -m 700 /etc/fio-backup
install -d -o fiobackup -g fiobackup -m 750 /srv/fio-backups /var/log/fio-backup
# Cópias: só o fiobackup escreve; o grupo fiobackup só lê (para se verem no gestor de ficheiros); os outros nada.
find /srv/fio-backups -type d -exec chmod 750 {} +
find /srv/fio-backups -type f -exec chmod 640 {} +
if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != root ]; then
  # Leitura para quem correu o instalador, já e nas cópias futuras (ACL: vale logo, sem sair da sessão).
  setfacl -R -m "u:$SUDO_USER:rX" /srv/fio-backups
  find /srv/fio-backups -type d -exec setfacl -d -m "u:$SUDO_USER:rX" {} +
  echo "    $SUDO_USER pode LER as cópias em /srv/fio-backups (não as pode apagar nem alterar)"
fi

echo "3/5 Configuração"
if [ -s "$CONFIG" ]; then
  echo "    já existe, fica como está"
else
  read -rsp "    Cola o BACKUP_COPIA_SECRET e carrega Enter (não aparece no ecrã): " S; echo
  if [ "${#S}" -lt 32 ]; then echo "    ERRO: o segredo tem ${#S} carateres; devia ter 64. Nada foi gravado."; exit 1; fi
  ( umask 077
    printf 'FIO_BACKUP_URL=https://gdvgmbrseluztwncflcc.supabase.co/functions/v1/backup-copiar\nFIO_BACKUP_SECRET=%s\nFIO_BACKUP_DESTINO=/srv/fio-backups\n' "$S" > "$CONFIG" )
  unset S
  chown fiobackup:fiobackup "$CONFIG"
  chmod 600 "$CONFIG"
fi

echo "4/5 Primeira cópia (pode demorar um ou dois minutos)"
if sudo -u fiobackup /usr/bin/python3 /opt/fio-backup/copiar_backups.py "$CONFIG"; then COPIA=ok; else COPIA=falhou; fi

echo "5/5 Agendamento automático (todos os dias às 05:30)"
echo '30 5 * * * /usr/bin/python3 /opt/fio-backup/copiar_backups.py /etc/fio-backup/config.env >> /var/log/fio-backup/copia.log 2>&1' | crontab -u fiobackup -
crontab -u fiobackup -l

echo
if [ "$COPIA" = ok ]; then
  echo "TERMINADO: tudo bem. As cópias estão em /srv/fio-backups e repetem-se sozinhas todos os dias às 05:30."
else
  echo "TERMINADO COM PROBLEMAS na primeira cópia (ver as linhas ERRO acima). O agendamento ficou feito."
fi
