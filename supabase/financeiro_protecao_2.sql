-- =====================================================================
-- Financeiro — PROTEÇÃO NA BASE DE DADOS, parte 2: o valor vendido e o orçamento base dos projetos
-- (só cria coisas novas e COPIA os valores atuais; não apaga nem altera nada em `projetos`; seguro correr mais de uma vez)
--
-- Cria a tabela `projetos_financeiro` (uma linha por projeto) com o valor vendido e o orçamento base (totais e rubricas em euros).
-- Quem a lê (mesma regra das faturas, parte 1): Administrador, quem tem o Financeiro em «Gerir», diretores (organização toda),
-- líderes (o departamento do projeto) e o gestor do próprio projeto.
-- Escrever só se faz pela função `gravar_financeiro_projeto`: quem pode ver altera; o PRIMEIRO valor de um projeto novo pode
-- pô-lo qualquer pessoa com conta ativa (ex.: um comercial que cria o projeto a partir de uma proposta adjudicada).
--
-- Nesta parte as colunas antigas de `projetos` (valor_vendido, orcamento_base) ficam como estão: a app passa a gravar nos dois
-- sítios e a ler da tabela nova. Só na parte 3 (depois de tudo confirmado e com backup) se limpam as colunas antigas — é nessa
-- altura que a proteção passa a ser total.
--
-- Antes de correr: backup completo (Configurações → Backup).
-- =====================================================================

create table if not exists public.projetos_financeiro (
  projeto_id     uuid primary key references public.projetos(id) on delete cascade,
  valor_vendido  numeric not null default 0,
  orcamento_base jsonb,
  definido       boolean not null default false,   -- já teve um valor pela primeira vez (depois só quem vê o altera)
  atualizado_em  timestamptz not null default now()
);

alter table public.projetos_financeiro enable row level security;

drop policy if exists pf_ler on public.projetos_financeiro;
create policy pf_ler on public.projetos_financeiro
  for select
  using ((select public.app_ve_financas_projeto(projeto_id)));

-- Sem políticas de escrita: nada se grava diretamente (só pela função abaixo).
revoke all on public.projetos_financeiro from anon;
revoke insert, update, delete on public.projetos_financeiro from authenticated;
grant select on public.projetos_financeiro to authenticated;

-- Cada projeto tem sempre a sua linha (assim «não ter linha visível» quer dizer «não tens acesso»).
create or replace function public.projetos_financeiro_criar()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  insert into public.projetos_financeiro (projeto_id) values (new.id) on conflict (projeto_id) do nothing;
  return new;
end;
$function$;

drop trigger if exists projetos_financeiro_novo on public.projetos;
create trigger projetos_financeiro_novo
  after insert on public.projetos
  for each row execute function public.projetos_financeiro_criar();

-- Copia os valores atuais (só onde ainda não há linha; não sobrescreve nada).
insert into public.projetos_financeiro (projeto_id, valor_vendido, orcamento_base, definido)
select p.id, coalesce(p.valor_vendido, 0), p.orcamento_base,
       (coalesce(p.valor_vendido, 0) <> 0 or p.orcamento_base is not null)
from public.projetos p
on conflict (projeto_id) do nothing;

-- Gravar: quem vê o dinheiro do projeto altera; o primeiro valor de um projeto novo pode pô-lo qualquer conta ativa.
create or replace function public.gravar_financeiro_projeto(p_projeto uuid, p_valor numeric, p_base jsonb)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not public.app_conta_ativa() then
    raise exception 'Sem acesso.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projetos where id = p_projeto) then
    raise exception 'O projeto não existe.' using errcode = 'P0002';
  end if;
  if not (
    public.app_ve_financas_projeto(p_projeto)
    or not coalesce((select f.definido from public.projetos_financeiro f where f.projeto_id = p_projeto), false)
  ) then
    raise exception 'Sem acesso ao valor deste projeto.' using errcode = '42501';
  end if;
  insert into public.projetos_financeiro (projeto_id, valor_vendido, orcamento_base, definido, atualizado_em)
  values (p_projeto, coalesce(p_valor, 0), p_base, true, now())
  on conflict (projeto_id) do update
    set valor_vendido = excluded.valor_vendido, orcamento_base = excluded.orcamento_base, definido = true, atualizado_em = now();
end;
$function$;

revoke all on function public.gravar_financeiro_projeto(uuid, numeric, jsonb) from public, anon;
grant execute on function public.gravar_financeiro_projeto(uuid, numeric, jsonb) to authenticated;
