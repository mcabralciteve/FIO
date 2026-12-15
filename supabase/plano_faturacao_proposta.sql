-- ============================================================================
-- CRM: o plano de faturação passa a ser da proposta (ou candidatura, em I&D) e não da oportunidade.
--
-- SÓ ACRESCENTA: uma coluna e um índice. Não altera dados: as linhas que já existem ficam sem proposta_id e
-- continuam a valer para a oportunidade enquanto a proposta vigente não tiver um plano próprio.
-- Precisa de previsao_oportunidades.sql. Seguro de correr mais do que uma vez.
-- ============================================================================
alter table public.crm_oportunidade_faturas add column if not exists proposta_id uuid references public.crm_propostas(id) on delete cascade;
create index if not exists crm_oportunidade_faturas_proposta_idx on public.crm_oportunidade_faturas(proposta_id) where proposta_id is not null;
comment on column public.crm_oportunidade_faturas.proposta_id is 'Proposta/candidatura dona desta linha do plano. Nulo = plano guardado na oportunidade (antes desta regra, ou sem proposta).';

notify pgrst, 'reload schema';
