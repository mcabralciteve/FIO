-- ============================================================================
-- Orçamentação de I&D: taxa de financiamento e taxa de alocação prevista
--
-- Numa candidatura de I&D o orçamento lê-se: custo orçamentado; receita prevista = custo × taxa de financiamento;
-- custo real previsto = custo das horas × taxa de alocação prevista + restantes despesas; margem = receita − custo real.
-- Vazias (null) = orçamento "normal", como até aqui. Só acrescenta colunas. Seguro de correr mais do que uma vez.
-- ============================================================================
alter table public.crm_orcamentos
  add column if not exists taxa_financiamento numeric check (taxa_financiamento > 0 and taxa_financiamento <= 200),
  add column if not exists taxa_alocacao numeric check (taxa_alocacao >= 1 and taxa_alocacao <= 100);

notify pgrst, 'reload schema';
