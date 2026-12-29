-- Perfil de orçamento de cada pessoa (ex.: Consultor Sénior), escolhido na ficha dela. Aplicado em produção a 2026-12-29.
-- Acrescenta uma coluna, vazia para toda a gente. Não altera nenhum valor nem o custo ou a venda de ninguém.
-- Só cria coisas novas, seguro correr mais de uma vez. Precisa de supabase/crm/crm_orc_perfis.sql.
-- Quem altera: só o Administrador (gatilho a_proteger de `recursos`, que já existe).
set lock_timeout = '5s';   -- se alguém estiver a gravar, desiste em vez de bloquear a app
alter table public.recursos
  add column if not exists perfil_orcamento_id uuid references public.crm_orc_perfis(id) on delete set null;
reset lock_timeout;
