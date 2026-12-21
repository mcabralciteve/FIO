# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

**Língua:** o código, os comentários, os textos da interface e os commits estão em português europeu (com acentos nos textos visíveis). Mantém isso.

## REGRA ABSOLUTA: não tocar nos dados

A base de dados (Supabase) é de **produção** e a `anon key` em `js/supabase-config.js` aponta para ela. Nunca apagues, alteres, migres, importes nem executes SQL contra ela, e nenhum teste pode fazê-lo. Lê **[DADOS-PROTEGIDOS.md](DADOS-PROTEGIDOS.md)** antes de mexer em qualquer coisa que escreva dados (`js/sync.js`, `supabase/*.sql`, `supabase/functions/`, importações, backups).

## Comandos

Não há `package.json`, build, nem linter. A app é HTML + JS puros servidos como ficheiros estáticos.

```bash
python -m http.server 8000 --bind 127.0.0.1     # correr localmente: http://127.0.0.1:8000
node --test "tests/**/*.test.js"                 # toda a suite, com tests/crm/ (~13 s; ~598 testes, 1 skipped)
node --test tests/crm/crm-autoria.test.js        # um ficheiro de testes
node --test --test-name-pattern="Não registado" tests/crm/crm-autoria.test.js   # um teste por nome
deno test supabase/functions/<funcao>/logica_test.ts   # testes das Edge Functions (precisa de Deno)
```

`node --test tests/` (só a pasta) falha: usa sempre o glob **entre aspas** `"tests/**/*.test.js"` (assim é o Node a expandi-lo; sem aspas o Git Bash perde os testes da raiz ou os de `tests/crm/`). Os testes usam `node:test` e `node:assert/strict`, sem dependências.

## Arquitetura

**Uma única página, sem módulos ES.** `index.html` carrega ~50 `<script>` por ordem (linhas ~1594-1650); cada ficheiro declara um objeto global (`const Crm = {...}`, `const Sync = {...}`). A ordem importa: `supabase-config` → `auth` → módulos → `app.js` por último. `lib/` guarda as dependências (Supabase JS, JSZip, SheetJS) já minificadas, sem gestor de pacotes.

**Cache-busting manual:** cada script leva `?v=AAAAMMDDx` no `index.html`. Quando alteras um `.js` (ou o CSS), **sobe o `?v=` desse ficheiro** no `index.html`, senão os browsers servem a versão antiga.

**Padrão `*-logica.js` + `*.js`.** Cada área tem a lógica pura (sem DOM, sem Supabase) separada da interface:
- `crm-logica.js`, `calls-logica.js`, `orcamento-logica.js`, `previsao-logica.js`, … recebem listas já carregadas e devolvem valores. Acabam com `if (typeof module !== 'undefined') module.exports = X;` e é isto que os testes importam (`require('../js/previsao-logica.js')`; de `tests/crm/` é `require('../../js/crm/crm-logica.js')`).
- `crm.js`, `calls.js`, `orcamentos.js`, `previsao.js`, … desenham a UI e chamam `App`/`Sync`.
- Regra prática: regras de negócio novas vão para o `*-logica.js` com teste; o ficheiro de UI não leva testes.

**Estado e persistência (a parte que exige ler vários ficheiros):**
- `App` (`js/app.js`, ~13 800 linhas) é o orquestrador e dono do estado em memória (`App.state`) e do roteamento entre vistas. É o maior ponto de contacto; evita crescê-lo e põe lógica nova em ficheiros próprios.
- `Sync` (`js/sync.js`) é **a única camada que fala com o Supabase** para o estado principal. `App.persist()` compara o snapshot anterior com o atual (JSON) e `Sync.sincronizarComSupabase(antes, depois)` escreve só a diferença, em *fire-and-forget*. A ordem das tabelas dentro dele respeita as chaves estrangeiras (equipas → recursos → departamentos → …); alterá-la partiu coisas antes. Nomes de coluna na base são `snake_case`; no estado são `camelCase`, e o `Sync` faz a conversão.
- `Sync.carregarDeSupabase()` lê tudo (paginado) e normaliza para o estado. Módulos mais recentes (CRM, calls, orçamentos, reuniões, licenças) também falam com `supabaseClient` diretamente nos seus próprios ficheiros.
- Antes do login a app usa `localStorage`; `App` migra esses dados quando a sessão começa (`js/auth.js` trata do login).

**Segurança de verdade está na base, não no browser.** A `anon key` é pública por desenho; o acesso é controlado por RLS nos `.sql` e por Edge Functions. As verificações de permissões no JS (papéis, `crm-so-ver.js`) governam só o que a interface mostra.

**Backend em `supabase/`:**
- Ficheiros `.sql` soltos (`schema.sql` + um por funcionalidade) são **migrações aplicadas à mão no SQL Editor**, não por CLI. São idempotentes por convenção ("só cria coisas novas, seguro correr mais de uma vez"). Se o código depender de uma coluna nova, o aviso ao utilizador manda correr o `.sql` correspondente (ver `Sync.temDataConclusao` em `app.js`).
- `supabase/functions/*` são Edge Functions Deno (lembretes por email, envio de propostas, rascunhos com IA, backup diário). Cada uma tem `LEIAME.md` e `logica.ts` + `logica_test.ts`. Segredos vivem no painel do Supabase, nunca no repositório.
- `supabase/RESTAURAR.md` descreve o backup e o restauro.

**O CRM** vive em subpastas próprias: `js/crm/` (`crm*.js`, `calls*.js`, `interesses*.js`, `reunioes*.js`), `tests/crm/` e `supabase/crm/` (`crm_*.sql`, `reunioes.sql`). Ficheiros novos do CRM vão para lá (e o `index.html` aponta para `js/crm/...`). O funil usa sempre a **categoria** da etapa (`aberta | ganha | perdida`), nunca o nome, porque o Administrador pode renomear e reordenar etapas. As fichas (conta, oportunidade, contacto, call) são vistas em abas com cabeçalho fixo e avisos.

## Convenções que não se veem no código

- Mensagens de commit curtas, em português, sem acentos, no formato `Área: o que mudou` (ex.: `CRM: ficha da conta em abas ...`).
- Datas só-dia são strings `AAAA-MM-DD` em fuso local. Usa `DateUtil.parseISO` / `toISO` / `todayISO` (início de `app.js`); `new Date('2026-10-07')` interpreta como UTC e pode dar o dia anterior.
- Excel: usa `xlsx-estilo.js` (suporta vários separadores) em vez de escrever SheetJS à mão.
