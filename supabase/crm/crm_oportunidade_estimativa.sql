-- =====================================================================
-- CRM: Estimativa da oportunidade (departamentos/áreas afetados + valor estimado por linha)
--
-- SÓ ACRESCENTA: 1 tabela nova. Não altera nem apaga nenhum dado existente. Seguro de correr mais de uma vez.
--
--   crm_oportunidade_estimativa   uma linha por departamento (e, opcionalmente, área) afetado por uma oportunidade, com o valor
--                                 estimado dessa parte. Serve antes de haver proposta; com proposta, o valor da oportunidade passa a
--                                 ser o do orçamento (como já era), e estas linhas ficam como estimativa inicial.
--
-- As colunas crm_oportunidades.departamento_id e equipa_id ficam como estão: a app passa a gravá-las com a linha de maior valor
-- (o departamento/área «principal»), para que Previsão, Capacidade, Forecast e filtros continuem a funcionar. O valor estimado da
-- oportunidade (valor_estimado) passa a ser a soma das linhas, quando ainda não há orçamento.
--
-- As oportunidades que já tinham departamento/área passam a ter uma linha (com o seu valor estimado), sem repetir.
--
-- Acesso: como o resto do CRM — lê quem tem acesso ao Comercial (crm_tem_acesso), altera quem o pode editar (crm_pode_editar).
-- Apagar uma oportunidade apaga as suas linhas. Apagar uma área só deixa a linha sem área (continua com o departamento).
-- =====================================================================

create table if not exists public.crm_oportunidade_estimativa (
  id              uuid primary key default gen_random_uuid(),
  oportunidade_id uuid not null references public.crm_oportunidades(id) on delete cascade,
  departamento_id uuid not null references public.departamentos(id) on delete cascade,
  equipa_id       uuid references public.equipas(id) on delete set null,
  valor           numeric not null default 0 check (valor >= 0),
  ordem           integer not null default 0,
  criado_em       timestamptz not null default now()
);
create index if not exists crm_oportunidade_estimativa_op_idx on public.crm_oportunidade_estimativa (oportunidade_id);
-- Sem linhas repetidas (mesmo departamento e mesma área, ou ambas sem área) na mesma oportunidade.
create unique index if not exists crm_oportunidade_estimativa_uq
  on public.crm_oportunidade_estimativa (oportunidade_id, departamento_id, coalesce(equipa_id, '00000000-0000-0000-0000-000000000000'::uuid));

alter table public.crm_oportunidade_estimativa enable row level security;
drop policy if exists "crm_ler" on public.crm_oportunidade_estimativa;
drop policy if exists "crm_escrever" on public.crm_oportunidade_estimativa;
create policy "crm_ler" on public.crm_oportunidade_estimativa for select using (public.crm_tem_acesso());
create policy "crm_escrever" on public.crm_oportunidade_estimativa for all using (public.crm_pode_editar()) with check (public.crm_pode_editar());
grant select, insert, update, delete on public.crm_oportunidade_estimativa to authenticated;
grant select, insert, update, delete on public.crm_oportunidade_estimativa to service_role;

-- O departamento/área que já existia passa para a tabela nova (só onde ainda não há linhas; idempotente).
insert into public.crm_oportunidade_estimativa (oportunidade_id, departamento_id, equipa_id, valor, ordem)
select o.id, coalesce(o.departamento_id, e.departamento_id), o.equipa_id, coalesce(o.valor_estimado, 0), 0
from public.crm_oportunidades o
left join public.equipas e on e.id = o.equipa_id
where coalesce(o.departamento_id, e.departamento_id) is not null
  and not exists (select 1 from public.crm_oportunidade_estimativa x where x.oportunidade_id = o.id)
on conflict do nothing;

notify pgrst, 'reload schema';
