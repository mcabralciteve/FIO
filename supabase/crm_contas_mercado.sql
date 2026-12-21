-- =====================================================================
-- CRM: o Mercado passa a ser um atributo da conta (o antigo "setor" livre é substituído pela lista de Mercados)
--
-- SÓ ACRESCENTA: 1 coluna nova (vazia) em "crm_contas". Não altera nem apaga nenhum dado existente.
-- Seguro de correr mais de uma vez.
--
--   crm_contas.mercado_id   mercado da conta (lista de Configurações → Funil CRM → Mercados). As oportunidades da conta herdam-no
--                           ao serem registadas, e podem alterá-lo.
--
-- A coluna antiga "setor" (texto livre) NÃO se apaga: a app deixa de a mostrar e de a gravar; fica como referência.
-- Apagar um mercado nunca apaga contas: o campo da conta fica vazio.
-- =====================================================================

alter table public.crm_contas add column if not exists mercado_id uuid references public.crm_mercados(id) on delete set null;
create index if not exists crm_contas_mercado_idx on public.crm_contas (mercado_id);

notify pgrst, 'reload schema';
