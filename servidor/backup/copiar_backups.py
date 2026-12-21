#!/usr/bin/env python3
"""Copia os backups do FIO (bucket "backups-fio" do Supabase) para este servidor e vai apagando os antigos.

Uso:  python3 copiar_backups.py /etc/fio-backup/config.env

- Pede a lista à Edge Function "backup-copiar" (só lê; ver supabase/functions/backup-copiar/LEIAME.md).
- Descarrega o que ainda não tem (ou o que mudou de tamanho) para DESTINO/<pasta>/, igual ao bucket:
  diario/, estrutura/, contas/, codigo/.
- Confere cada ficheiro antes de o guardar: tamanho, marca de fim dos .sql e integridade do .zip. Um ficheiro que falhe
  nunca substitui o que já existe.
- Retenção, por pasta, a mesma do Supabase: os últimos 30 dias + o primeiro de cada mês durante 12 meses. Numa pasta com
  erros nesta execução, não se apaga nada.
- Avisa (código de saída 1) se a cópia mais recente de alguma pasta tiver mais de um dia.

Só a biblioteca padrão do Python (3.8 ou mais recente). Só o dono escreve; o grupo do dono só lê (ficheiros 640, pastas
750); os outros utilizadores não lhes chegam (as contas trazem as passwords cifradas).
"""
import datetime as dt
import fcntl
import io
import json
import os
import re
import stat
import sys
import urllib.parse
import urllib.request
import zipfile
from typing import Callable, Dict, List, Optional

PASTAS = ("diario", "estrutura", "contas", "codigo")
DIAS_DIARIOS = 30    # iguais a supabase/functions/backup-automatico/logica.ts
MESES_MENSAIS = 12
TAMANHO_MAXIMO = 500 * 1024 * 1024
TEMPO_LIMITE_S = 300

RE_NOME = re.compile(r"^fio_(?:(estrutura|contas|codigo)_)?(\d{4}-\d{2}-\d{2})\.(sql|zip)$")
RE_TABELA = re.compile(r"^-- tabela [a-z0-9_]+: \d+$", re.M)
RE_FIM_ESTRUTURA = re.compile(r"\n-- FIM da estrutura — [1-9]\d* tabela\(s\), \d+ função\(ões\), \d+ política\(s\)\s*$")
RE_FIM_CONTAS = re.compile(r"\n-- FIM das contas\s*$")

Obter = Callable[[str, Dict[str, str]], bytes]


def data_do_nome(nome: str) -> Optional[str]:
    m = RE_NOME.match(nome)
    if not m:
        return None
    try:
        dt.date.fromisoformat(m.group(2))
    except ValueError:
        return None
    return m.group(2)


def nome_valido(pasta: str, nome: str) -> Optional[str]:
    """A data do ficheiro, se o nome for exatamente o que o backup escreve nessa pasta; senão None."""
    data = data_do_nome(nome)
    if not data:
        return None
    m = RE_NOME.match(nome)
    parte, ext = m.group(1), m.group(3)
    if pasta == "diario":
        ok = parte is None and ext == "sql"
    else:
        ok = parte == pasta and ext == ("zip" if pasta == "codigo" else "sql")
    return data if ok else None


def ficheiros_a_apagar(nomes: List[str], hoje: dt.date) -> List[str]:
    """Mesma regra do Supabase: fica o de hoje, os dos últimos 30 dias e, por cada mês dos últimos 12, o mais antigo
    desse mês. Ficheiros com nomes que não são os nossos nunca se apagam."""
    nossos = [(n, data_do_nome(n)) for n in nomes]
    nossos = [(n, d) for n, d in nossos if d]
    primeiro_do_mes: Dict[str, str] = {}
    for _, d in nossos:
        mes = d[:7]
        if mes not in primeiro_do_mes or d < primeiro_do_mes[mes]:
            primeiro_do_mes[mes] = d
    apagar = []
    for n, d in nossos:
        idade = (hoje - dt.date.fromisoformat(d)).days
        if idade <= DIAS_DIARIOS:
            continue  # recentes (e o futuro, por segurança)
        meses_atras = (hoje.year - int(d[:4])) * 12 + (hoje.month - int(d[5:7]))
        if primeiro_do_mes[d[:7]] == d and meses_atras <= MESES_MENSAIS:
            continue
        apagar.append(n)
    return apagar


def problema_no_conteudo(pasta: str, corpo: bytes) -> Optional[str]:
    """None se o ficheiro estiver completo; senão, o que está mal."""
    if pasta == "codigo":
        if len(corpo) <= 1000 or corpo[:4] != b"PK\x03\x04":
            return "não é um .zip válido"
        try:
            with zipfile.ZipFile(io.BytesIO(corpo)) as z:
                estragado = z.testzip()
        except zipfile.BadZipFile as e:
            return "zip estragado: %s" % e
        return "zip estragado em %s" % estragado if estragado else None
    try:
        texto = corpo.decode("utf-8")
    except UnicodeDecodeError:
        return "não é texto UTF-8"
    if pasta == "diario":
        return None if "-- FIM do backup" in texto and RE_TABELA.search(texto) else "dados sem marca de fim ou sem tabelas"
    if pasta == "estrutura":
        return None if RE_FIM_ESTRUTURA.search(texto) else "estrutura sem marca de fim"
    return None if RE_FIM_CONTAS.search(texto) else "contas sem marca de fim"


def mesma_origem(a: str, b: str) -> bool:
    pa, pb = urllib.parse.urlsplit(a), urllib.parse.urlsplit(b)
    return pa.scheme == "https" and (pa.scheme, pa.netloc) == (pb.scheme, pb.netloc)


def gravar(caminho: str, corpo: bytes) -> None:
    """Grava num ficheiro temporário e só no fim o põe no lugar: nunca fica um ficheiro a meio."""
    temporario = caminho + ".parcial"
    fd = os.open(temporario, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o640)
    with os.fdopen(fd, "wb") as f:
        f.write(corpo)
        f.flush()
        os.fsync(f.fileno())
    os.replace(temporario, caminho)


def copiar(cfg: Dict[str, str], obter: Obter, hoje: dt.date, registar: Callable[[str], None] = print) -> int:
    """Faz a cópia e a retenção. Devolve o número de problemas (0 = tudo bem)."""
    destino = cfg["FIO_BACKUP_DESTINO"]
    problemas = 0
    erros_na_pasta = {p: 0 for p in PASTAS}
    no_bucket = {p: 0 for p in PASTAS}
    novos = iguais = apagados = 0

    def problema(texto: str, pasta: Optional[str] = None) -> None:
        nonlocal problemas
        problemas += 1
        if pasta in erros_na_pasta:
            erros_na_pasta[pasta] += 1
        registar("ERRO: " + texto)

    try:
        resposta = json.loads(obter(cfg["FIO_BACKUP_URL"], {"x-backup-secret": cfg["FIO_BACKUP_SECRET"]}).decode("utf-8"))
        ficheiros = resposta["ficheiros"]
        if not isinstance(ficheiros, list):
            raise ValueError("a resposta não traz a lista de ficheiros")
    except Exception as e:  # noqa: BLE001 — qualquer falha aqui impede a cópia inteira
        registar("ERRO: não foi possível obter a lista de backups: %s" % e)
        return 1

    for pasta in PASTAS:
        os.makedirs(os.path.join(destino, pasta), mode=0o750, exist_ok=True)

    for f in ficheiros:
        pasta, nome, url, tamanho = f.get("pasta"), f.get("nome"), f.get("url"), f.get("bytes")
        if pasta not in PASTAS or not isinstance(nome, str) or not nome_valido(pasta, nome):
            problema("nome inesperado na lista: %r/%r (ignorado)" % (pasta, nome))
            continue
        no_bucket[pasta] += 1
        if not isinstance(url, str) or not mesma_origem(url, cfg["FIO_BACKUP_URL"]):
            problema("%s/%s: endereço fora do Supabase (ignorado)" % (pasta, nome), pasta)
            continue
        caminho = os.path.join(destino, pasta, nome)
        if os.path.exists(caminho) and (tamanho is None or os.path.getsize(caminho) == tamanho):
            iguais += 1
            continue
        try:
            corpo = obter(url, {})
        except Exception as e:  # noqa: BLE001
            problema("%s/%s: falhou a descarga: %s" % (pasta, nome, e), pasta)
            continue
        if tamanho is not None and len(corpo) != tamanho:
            problema("%s/%s: tamanho %d em vez de %d (não guardado)" % (pasta, nome, len(corpo), tamanho), pasta)
            continue
        mal = problema_no_conteudo(pasta, corpo)
        if mal:
            problema("%s/%s: %s (não guardado)" % (pasta, nome, mal), pasta)
            continue
        gravar(caminho, corpo)
        novos += 1
        registar("guardado %s/%s (%d KB)" % (pasta, nome, round(len(corpo) / 1024)))

    for pasta in PASTAS:
        dir_pasta = os.path.join(destino, pasta)
        if not no_bucket[pasta]:
            problema("o Supabase não tem nenhum backup em %s/ — nada se apaga aqui" % pasta, pasta)
        if erros_na_pasta[pasta]:
            continue  # numa pasta com problemas, não se apaga nada
        for nome in ficheiros_a_apagar(os.listdir(dir_pasta), hoje):
            os.remove(os.path.join(dir_pasta, nome))
            apagados += 1
            registar("apagado (retenção) %s/%s" % (pasta, nome))

    ontem = (hoje - dt.timedelta(days=1)).isoformat()
    for pasta in PASTAS:
        datas = [d for d in (nome_valido(pasta, n) for n in os.listdir(os.path.join(destino, pasta))) if d]
        mais_recente = max(datas) if datas else None
        if not mais_recente or mais_recente < ontem:
            problema("a cópia mais recente de %s/ é de %s (mais de um dia)" % (pasta, mais_recente or "nunca"))

    registar("%s: %d novo(s), %d já existia(m), %d apagado(s), %d problema(s)"
             % ("OK" if not problemas else "COM PROBLEMAS", novos, iguais, apagados, problemas))
    return problemas


def ler_config(caminho: str) -> Dict[str, str]:
    modo = os.stat(caminho).st_mode
    if modo & (stat.S_IRWXG | stat.S_IRWXO):
        raise SystemExit("ERRO: %s pode ser lido por outros utilizadores — corre: chmod 600 %s" % (caminho, caminho))
    cfg: Dict[str, str] = {}
    with open(caminho, encoding="utf-8") as f:
        for linha in f:
            linha = linha.strip()
            if linha and not linha.startswith("#") and "=" in linha:
                chave, valor = linha.split("=", 1)
                cfg[chave.strip()] = valor.strip().strip('"').strip("'")
    for chave in ("FIO_BACKUP_URL", "FIO_BACKUP_SECRET", "FIO_BACKUP_DESTINO"):
        if not cfg.get(chave):
            raise SystemExit("ERRO: falta %s em %s" % (chave, caminho))
    if not cfg["FIO_BACKUP_URL"].startswith("https://"):
        raise SystemExit("ERRO: FIO_BACKUP_URL tem de começar por https://")
    if len(cfg["FIO_BACKUP_SECRET"]) < 32:
        raise SystemExit("ERRO: FIO_BACKUP_SECRET tem de ter pelo menos 32 carateres")
    if not os.path.isabs(cfg["FIO_BACKUP_DESTINO"]):
        raise SystemExit("ERRO: FIO_BACKUP_DESTINO tem de ser um caminho absoluto")
    return cfg


def obter_http(url: str, cabecalhos: Dict[str, str]) -> bytes:
    pedido = urllib.request.Request(url, headers=dict(cabecalhos, **{"User-Agent": "fio-backup-copia"}))
    with urllib.request.urlopen(pedido, timeout=TEMPO_LIMITE_S) as r:
        corpo = r.read(TAMANHO_MAXIMO + 1)
    if len(corpo) > TAMANHO_MAXIMO:
        raise ValueError("ficheiro maior do que %d MB" % (TAMANHO_MAXIMO // 1024 // 1024))
    return corpo


def main(argv: List[str]) -> int:
    if len(argv) != 2:
        print("Uso: python3 copiar_backups.py /caminho/config.env", file=sys.stderr)
        return 2
    os.umask(0o027)
    cfg = ler_config(argv[1])
    os.makedirs(cfg["FIO_BACKUP_DESTINO"], mode=0o750, exist_ok=True)
    with open(os.path.join(cfg["FIO_BACKUP_DESTINO"], ".copia.lock"), "w") as tranca:
        try:
            fcntl.flock(tranca, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print("ERRO: já há uma cópia a correr", file=sys.stderr)
            return 1
        agora = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        problemas = copiar(cfg, obter_http, dt.date.today(), lambda t: print("[%s] %s" % (agora, t), flush=True))
    return 1 if problemas else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
