-- =====================================================================
-- Acessos por módulo — FASE 2, parte B (altera funções de segurança existentes)
-- Só depois da parte A (acessos_modulo.sql). Seguro correr mais de uma vez.
--
-- Liga ao nível por módulo as funções que as regras (RLS) já usam. Enquanto a tabela
-- `acessos_modulo` estiver vazia, o resultado é IGUAL ao de hoje para toda a gente:
--   comercial → crm_tem_acesso / crm_pode_editar   (ver = pode ler; editar/gerir = pode escrever)
--   ativos    → licencas_tem_acesso / licencas_pode (por departamento)
-- Uma exceção "nao" tira o acesso a quem o teria; "ver"/"editar"/"gerir" dá-o a quem não o teria.
-- =====================================================================

create or replace function public.crm_tem_acesso()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.app_conta_ativa() and public.app_nivel_modulo('comercial') in ('ver','editar','gerir');
$$;

create or replace function public.crm_pode_editar()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.app_conta_ativa() and public.app_nivel_modulo('comercial') in ('editar','gerir');
$$;

create or replace function public.licencas_tem_acesso()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.app_conta_ativa() and public.app_nivel_modulo('ativos') in ('ver','editar','gerir');
$$;

-- Licenças por departamento: Administrador, o Diretor desse departamento (se o nível dele for editar/gerir),
-- ou quem tenha uma exceção editar/gerir em Ativos (esses tratam de todos os departamentos).
create or replace function public.licencas_pode(p_departamento uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.app_conta_ativa()
    and public.app_nivel_modulo('ativos') in ('editar','gerir')
    and exists (
      select 1 from public.recursos r
      where r.auth_user_id = auth.uid()
        and (
          r.acesso = 'admin'
          or exists (select 1 from public.acessos_modulo a
                     where a.recurso_id = r.id and a.modulo = 'ativos' and a.nivel in ('editar','gerir'))
          or (p_departamento is not null and exists (
                select 1 from public.departamentos d where d.id = p_departamento and d.diretor_id = r.id))
        )
    );
$$;
