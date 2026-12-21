-- =====================================================================
-- Acessos por módulo — FASE 2, parte A (só cria coisas novas, seguro correr mais de uma vez)
--
-- Cria:
--   1) a tabela `acessos_modulo`: exceções por pessoa e módulo (nível: nao | ver | editar | gerir).
--      Só guarda o que foge à regra normal; sem linha = vale a regra de sempre (papel, cargo, marcas da ficha).
--   2) a função `app_nivel_modulo(modulo)`: devolve o nível de quem está autenticado.
--      Ordem: Administrador = gerir (nunca fica trancado cá fora) → exceção da tabela → regra normal.
--      Só conhece os módulos que a base de dados já protege (comercial, ativos); nos outros
--      devolve a exceção, se existir, ou null (a base ainda não os aplica — Fase 3).
--
-- NÃO altera nenhuma regra existente: nada muda para ninguém enquanto a parte B não for corrida.
-- =====================================================================

create table if not exists public.acessos_modulo (
  recurso_id     uuid not null references public.recursos(id) on delete cascade,
  modulo         text not null check (modulo in
                   ('comercial','planeamento','equipa','horas','financeiro','viaturas','ativos','configuracoes')),
  nivel          text not null check (nivel in ('nao','ver','editar','gerir')),
  atualizado_em  timestamptz not null default now(),
  atualizado_por uuid,
  primary key (recurso_id, modulo)
);

alter table public.acessos_modulo enable row level security;

drop policy if exists acessos_modulo_ler on public.acessos_modulo;
create policy acessos_modulo_ler on public.acessos_modulo
  for select using ((select public.app_conta_ativa()));

drop policy if exists acessos_modulo_escrever on public.acessos_modulo;
create policy acessos_modulo_escrever on public.acessos_modulo
  for all using ((select public.app_e_admin())) with check ((select public.app_e_admin()));

create or replace function public.app_nivel_modulo(p_modulo text)
returns text
language sql
stable
security definer
set search_path to 'public'
as $$
  with eu as (
    select r.id, r.acesso, r.crm_acesso, r.crm_so_ver
    from public.recursos r
    where r.auth_user_id = auth.uid()
    limit 1
  )
  select case
    when not public.app_conta_ativa() then 'nao'
    when not exists (select 1 from eu) then 'nao'
    when (select acesso from eu) = 'admin' then 'gerir'
    else coalesce(
      (select a.nivel from public.acessos_modulo a where a.recurso_id = (select id from eu) and a.modulo = p_modulo),
      case p_modulo
        when 'comercial' then
          case when (select crm_acesso from eu)
                 or exists (select 1 from public.departamentos d where d.diretor_id = (select id from eu))
                 or exists (select 1 from public.equipas e where e.lider_id = (select id from eu))
               then case when (select crm_so_ver from eu) then 'ver' else 'editar' end
               else 'nao' end
        when 'ativos' then
          case when exists (select 1 from public.departamentos d where d.diretor_id = (select id from eu))
               then 'editar' else 'nao' end
        else null
      end)
  end;
$$;
