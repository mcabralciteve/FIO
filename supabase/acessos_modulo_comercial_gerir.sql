-- =====================================================================
-- Acessos por módulo — configurar o Comercial (altera uma função de segurança existente)
-- Só depois de acessos_modulo.sql. Seguro correr mais de uma vez.
--
-- crm_e_admin() só é usada pelas regras de ESCRITA das tabelas de configuração do funil:
--   crm_etapas, crm_motivos_perda, crm_tipos_oportunidade, crm_servicos, crm_mercados, crm_temas,
--   crm_orc_parametros, crm_orc_academia_param, crm_orc_academia_matriz.
-- (verificado: nenhuma outra função nem regra a usa.)
--
-- Passa a valer também para quem tem o nível «Gerir» no Comercial (Configurações → Pessoas → Acessos por módulo).
-- Sem exceções «Gerir» atribuídas, o resultado é IGUAL ao de hoje (só o Administrador).
-- Para voltar atrás: CREATE OR REPLACE FUNCTION public.crm_e_admin() ... AS $$ select public.app_e_admin(); $$;
-- =====================================================================

create or replace function public.crm_e_admin()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.app_e_admin()
      or (public.app_conta_ativa() and public.app_nivel_modulo('comercial') = 'gerir');
$$;
