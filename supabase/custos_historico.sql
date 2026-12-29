-- Custos por hora anteriores de cada pessoa, para uma mudança de custo não alterar os resultados dos meses passados. Aplicado em produção a 2026-12-29.
-- Cria uma tabela nova, vazia. Não altera nenhum dado nem nenhuma tabela, função ou política que já exista.
-- Só cria coisas novas, seguro correr mais de uma vez. Precisa de supabase/financeiro_protecao_4.sql.
--   recursos_custos            continua a ter o custo ATUAL de cada pessoa;
--   recursos_custos_historico  o custo que valia nos meses antes de "ate" (sempre o dia 1 de um mês).
begin;
set local lock_timeout = '5s';   -- se alguém estiver a gravar, desiste em vez de bloquear a app

create table if not exists public.recursos_custos_historico (
  recurso_id  uuid not null references public.recursos(id) on delete cascade,
  ate         date not null check (extract(day from ate) = 1),
  preco_custo numeric not null check (preco_custo >= 0),
  primary key (recurso_id, ate)
);

-- Acesso igual ao do custo atual: vê quem vê o custo da pessoa; só o Administrador escreve.
alter table public.recursos_custos_historico enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'recursos_custos_historico' and policyname = 'rch_ler') then
    create policy rch_ler on public.recursos_custos_historico for select using ((select public.app_ve_custo_pessoa(recurso_id)));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'recursos_custos_historico' and policyname = 'rch_escrever') then
    create policy rch_escrever on public.recursos_custos_historico for all using ((select public.app_e_admin())) with check ((select public.app_e_admin()));
  end if;
end $$;
revoke all on public.recursos_custos_historico from anon, authenticated;
grant select, insert, update, delete on public.recursos_custos_historico to authenticated, service_role;
commit;
