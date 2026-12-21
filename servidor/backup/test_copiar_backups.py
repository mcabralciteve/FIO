"""Testes do copiar_backups.py, sem rede: a Edge Function e as descargas são simuladas em memória.

Correr:  python3 -m unittest discover -s servidor/backup
"""
import datetime as dt
import io
import json
import os
import tempfile
import unittest
import zipfile

import copiar_backups as cb

URL = "https://ref.supabase.co/functions/v1/backup-copiar"
SEGREDO = "s" * 40
DADOS = "-- tabela registos: 20\ninsert x;\n-- FIM do backup — 1 tabela(s), 20 linha(s)".encode("utf-8")
ESTRUTURA = "-- x\n-- FIM da estrutura — 2 tabela(s), 1 função(ões), 4 política(s)".encode("utf-8")
CONTAS = b"-- contas users: 1\ninsert y;\n-- FIM das contas"


def zip_valido() -> bytes:
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("FIO-main/index.html", "x" * 3000)
    return b.getvalue()


def nome(pasta: str, data: str) -> str:
    if pasta == "diario":
        return "fio_%s.sql" % data
    return "fio_%s_%s.%s" % (pasta, data, "zip" if pasta == "codigo" else "sql")


CORPOS = {"diario": DADOS, "estrutura": ESTRUTURA, "contas": CONTAS, "codigo": zip_valido()}


class Mundo:
    """Bucket simulado: {caminho: bytes}. Regista os pedidos feitos."""

    def __init__(self, datas=("2026-12-21",), corpos=None):
        self.bucket = {}
        for d in datas:
            for p in cb.PASTAS:
                self.bucket["%s/%s" % (p, nome(p, d))] = (corpos or {}).get(p, CORPOS[p])
        self.pedidos = []
        self.lista_extra = []
        self.tamanho_errado = set()

    def obter(self, url, cabecalhos):
        self.pedidos.append(url)
        if url == URL:
            if cabecalhos.get("x-backup-secret") != SEGREDO:
                raise RuntimeError("HTTP 401")
            ficheiros = []
            for c, corpo in sorted(self.bucket.items()):
                pasta, n = c.split("/")
                tam = len(corpo) + (1 if c in self.tamanho_errado else 0)
                ficheiros.append({"pasta": pasta, "nome": n, "bytes": tam, "url": "https://ref.supabase.co/storage/v1/object/sign/backups-fio/" + c})
            return json.dumps({"versao": 1, "ficheiros": ficheiros + self.lista_extra}).encode()
        return self.bucket[url.split("backups-fio/", 1)[1]]


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.cfg = {"FIO_BACKUP_URL": URL, "FIO_BACKUP_SECRET": SEGREDO, "FIO_BACKUP_DESTINO": self.dir.name}
        self.registo = []

    def tearDown(self):
        self.dir.cleanup()

    def correr(self, mundo, hoje="2026-12-21"):
        return cb.copiar(self.cfg, mundo.obter, dt.date.fromisoformat(hoje), self.registo.append)

    def locais(self):
        r = []
        for p in cb.PASTAS:
            caminho = os.path.join(self.dir.name, p)
            if os.path.isdir(caminho):
                r += ["%s/%s" % (p, n) for n in sorted(os.listdir(caminho))]
        return r

    def por_local(self, pasta, n, corpo=b"antigo"):
        os.makedirs(os.path.join(self.dir.name, pasta), exist_ok=True)
        with open(os.path.join(self.dir.name, pasta, n), "wb") as f:
            f.write(corpo)


class TestRetencao(unittest.TestCase):
    def test_mesma_regra_do_supabase(self):
        # Os mesmos casos de supabase/functions/backup-automatico/logica_test.ts.
        datas = ["2026-11-20", "2026-11-19", "2026-10-21", "2026-10-20", "2026-10-05", "2026-10-01",
                 "2026-09-30", "2026-09-02", "2026-09-15", "2025-11-02", "2025-11-20", "2025-10-01", "2025-10-15"]
        apagar = cb.ficheiros_a_apagar([nome("diario", d) for d in datas], dt.date(2026, 11, 20))
        esperado = ["2026-10-20", "2026-10-05", "2026-09-30", "2026-09-15", "2025-11-20", "2025-10-01", "2025-10-15"]
        self.assertEqual(sorted(apagar), sorted(nome("diario", d) for d in esperado))

    def test_nunca_apaga_o_que_nao_e_nosso_nem_o_futuro(self):
        nomes = ["leia-me.txt", nome("diario", "2027-01-01"), "fio_2026-13-45.sql", "fio_2020-01-01.sql.parcial"]
        self.assertEqual(cb.ficheiros_a_apagar(nomes, dt.date(2026, 11, 20)), [])


class TestNomesEConteudo(unittest.TestCase):
    def test_cada_pasta_so_aceita_os_seus(self):
        self.assertEqual(cb.nome_valido("diario", "fio_2026-12-20.sql"), "2026-12-20")
        self.assertEqual(cb.nome_valido("codigo", "fio_codigo_2026-12-20.zip"), "2026-12-20")
        self.assertIsNone(cb.nome_valido("diario", "fio_contas_2026-12-20.sql"))
        self.assertIsNone(cb.nome_valido("codigo", "fio_codigo_2026-12-20.sql"))
        self.assertIsNone(cb.nome_valido("diario", "../fio_2026-12-20.sql"))
        self.assertIsNone(cb.nome_valido("diario", "fio_2026-02-30.sql"))

    def test_marcas_de_fim(self):
        for p in cb.PASTAS:
            self.assertIsNone(cb.problema_no_conteudo(p, CORPOS[p]), p)
        self.assertIsNotNone(cb.problema_no_conteudo("diario", b"-- tabela registos: 5\ninsert"))
        self.assertIsNotNone(cb.problema_no_conteudo("diario", "-- FIM do backup".encode()))
        self.assertIsNotNone(cb.problema_no_conteudo("estrutura", ESTRUTURA[:-10]))
        self.assertIsNotNone(cb.problema_no_conteudo("contas", CONTAS + b"\ninsert z;"))
        self.assertIsNotNone(cb.problema_no_conteudo("codigo", b"PK\x03\x04" + b"0" * 2000))


class TestCopia(Base):
    def test_primeira_vez_copia_as_quatro_partes_so_para_o_dono(self):
        self.assertEqual(self.correr(Mundo()), 0)
        self.assertEqual(self.locais(), ["diario/fio_2026-12-21.sql", "estrutura/fio_estrutura_2026-12-21.sql",
                                         "contas/fio_contas_2026-12-21.sql", "codigo/fio_codigo_2026-12-21.zip"])
        with open(os.path.join(self.dir.name, "contas", "fio_contas_2026-12-21.sql"), "rb") as f:
            self.assertEqual(f.read(), CONTAS)
        modo = os.stat(os.path.join(self.dir.name, "contas", "fio_contas_2026-12-21.sql")).st_mode & 0o777
        self.assertEqual(modo, 0o640)

    def test_segunda_vez_nao_descarrega_o_que_ja_tem(self):
        m = Mundo()
        self.correr(m)
        m.pedidos.clear()
        self.assertEqual(self.correr(m), 0)
        self.assertEqual(m.pedidos, [URL])

    def test_retencao_apaga_os_antigos_e_guarda_o_primeiro_do_mes(self):
        for d in ["2026-10-05", "2026-10-01", "2026-11-25"]:
            for p in cb.PASTAS:
                self.por_local(p, nome(p, d), CORPOS[p])
        self.por_local("diario", "notas-minhas.txt")
        self.assertEqual(self.correr(Mundo()), 0)
        diario = sorted(os.listdir(os.path.join(self.dir.name, "diario")))
        self.assertEqual(diario, ["fio_2026-10-01.sql", "fio_2026-11-25.sql", "fio_2026-12-21.sql", "notas-minhas.txt"])

    def test_ficheiro_incompleto_nao_e_guardado_e_a_pasta_nao_apaga_nada(self):
        self.por_local("diario", nome("diario", "2026-10-05"), DADOS)
        m = Mundo(corpos={"diario": b"-- tabela registos: 5\ninsert sem fim"})
        self.assertGreater(self.correr(m), 0)
        diario = os.listdir(os.path.join(self.dir.name, "diario"))
        self.assertEqual(diario, ["fio_2026-10-05.sql"])  # nem guardou o novo, nem apagou o antigo
        self.assertTrue(any("sem marca de fim" in r for r in self.registo))
        self.assertTrue(any("mais de um dia" in r for r in self.registo))

    def test_tamanho_diferente_do_anunciado_nao_e_guardado(self):
        m = Mundo()
        m.tamanho_errado.add("codigo/fio_codigo_2026-12-21.zip")
        self.assertGreater(self.correr(m), 0)
        self.assertNotIn("codigo/fio_codigo_2026-12-21.zip", self.locais())

    def test_ficheiro_que_mudou_de_tamanho_e_substituido(self):
        self.por_local("diario", nome("diario", "2026-12-21"), b"versao antiga")
        self.assertEqual(self.correr(Mundo()), 0)
        with open(os.path.join(self.dir.name, "diario", nome("diario", "2026-12-21")), "rb") as f:
            self.assertEqual(f.read(), DADOS)

    def test_nomes_perigosos_e_enderecos_de_fora_sao_ignorados(self):
        m = Mundo()
        m.lista_extra = [
            {"pasta": "diario", "nome": "../../etc/passwd", "bytes": 1, "url": "https://ref.supabase.co/x"},
            {"pasta": "outra", "nome": "fio_2026-12-21.sql", "bytes": 1, "url": "https://ref.supabase.co/x"},
            {"pasta": "contas", "nome": "fio_contas_2026-12-20.sql", "bytes": 1, "url": "https://mau.exemplo/x"},
        ]
        self.assertEqual(self.correr(m), 3)
        self.assertNotIn("https://mau.exemplo/x", m.pedidos)
        self.assertNotIn("contas/fio_contas_2026-12-20.sql", self.locais())

    def test_segredo_errado_ou_funcao_em_baixo_nao_mexe_em_nada(self):
        self.por_local("diario", nome("diario", "2026-01-01"), DADOS)
        self.cfg["FIO_BACKUP_SECRET"] = "errado" * 10
        self.assertEqual(self.correr(Mundo()), 1)
        self.assertEqual(self.locais(), ["diario/fio_2026-01-01.sql"])

    def test_bucket_vazio_nao_apaga_as_copias_locais(self):
        self.por_local("diario", nome("diario", "2025-01-01"), DADOS)
        m = Mundo(datas=())
        self.assertGreater(self.correr(m), 0)
        self.assertEqual(self.locais(), ["diario/fio_2025-01-01.sql"])

    def test_avisa_se_o_backup_do_supabase_parou(self):
        self.assertGreater(self.correr(Mundo(datas=("2026-12-18",)), hoje="2026-12-21"), 0)
        self.assertTrue(any("é de 2026-12-18" in r for r in self.registo))
        self.registo.clear()
        self.assertEqual(self.correr(Mundo(datas=("2026-12-20",)), hoje="2026-12-21"), 0)  # ontem ainda serve


class TestConfig(unittest.TestCase):
    def escrever(self, texto, modo=0o600):
        f = tempfile.NamedTemporaryFile("w", delete=False, suffix=".env")
        f.write(texto)
        f.close()
        os.chmod(f.name, modo)
        self.addCleanup(os.remove, f.name)
        return f.name

    def test_le_a_configuracao(self):
        c = cb.ler_config(self.escrever('# x\nFIO_BACKUP_URL=%s\nFIO_BACKUP_SECRET="%s"\nFIO_BACKUP_DESTINO=/srv/b\n' % (URL, SEGREDO)))
        self.assertEqual(c["FIO_BACKUP_SECRET"], SEGREDO)

    def test_recusa_ficheiro_legivel_por_outros_ou_segredo_curto(self):
        bom = "FIO_BACKUP_URL=%s\nFIO_BACKUP_SECRET=%s\nFIO_BACKUP_DESTINO=/srv/b\n" % (URL, SEGREDO)
        with self.assertRaises(SystemExit):
            cb.ler_config(self.escrever(bom, 0o644))
        with self.assertRaises(SystemExit):
            cb.ler_config(self.escrever(bom.replace(SEGREDO, "curto")))
        with self.assertRaises(SystemExit):
            cb.ler_config(self.escrever(bom.replace("https://", "http://")))


if __name__ == "__main__":
    unittest.main()
