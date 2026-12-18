# FIO

Aplicação interna do CITEVE para gestão de projetos, capacidade e horas, orçamentos, previsão e CRM. É uma página única em HTML + JavaScript puro, com dados e autenticação no Supabase.

## Correr localmente

```bash
python -m http.server 8000 --bind 127.0.0.1
```

Abre <http://127.0.0.1:8000>. **Atenção:** a app liga à base de dados de produção. Lê [DADOS-PROTEGIDOS.md](DADOS-PROTEGIDOS.md) antes de gravar o que quer que seja.

## Testes

```bash
node --test tests/*.test.js
```

Precisa só de Node (testado com v24). Os testes não tocam na base de dados.

## Onde está cada coisa

| Pasta/ficheiro | Conteúdo |
|---|---|
| `index.html` | A página, o HTML das vistas e a ordem de carregamento dos scripts |
| `js/` | Um objeto global por ficheiro; `*-logica.js` é a lógica pura (testada), o resto é interface |
| `css/style.css` | Estilos |
| `lib/` | Bibliotecas de terceiros já minificadas |
| `tests/` | Testes com `node:test` |
| `supabase/` | SQL (aplicado à mão), Edge Functions e o guia de backup/restauro |
| `CLAUDE.md` | Arquitetura e convenções, para agentes Claude Code e para quem chega ao projeto |
| `DADOS-PROTEGIDOS.md` | Regras sobre a base de dados de produção |
