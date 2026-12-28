-- ============================================================================
-- Oportunidades: notas da origem (ex.: quem indicou ou recomendou a oportunidade)
--
-- SÓ ACRESCENTA uma coluna de texto, vazia nas oportunidades que já existem. Não altera nem apaga nenhum dado.
-- As permissões são as da própria tabela. Seguro de correr mais do que uma vez.
-- ============================================================================
alter table public.crm_oportunidades add column if not exists origem_notas text not null default '';
comment on column public.crm_oportunidades.origem_notas is 'Notas sobre a origem (ex.: quem indicou ou recomendou).';

notify pgrst, 'reload schema';
