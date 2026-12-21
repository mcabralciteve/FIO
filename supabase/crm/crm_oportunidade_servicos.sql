-- =====================================================================
-- CRM: serviços de escolha múltipla nas oportunidades
--
-- SÓ ACRESCENTA: 1 tabela nova de ligação (oportunidade ↔ serviço). Não altera nem apaga nenhum dado existente.
-- Seguro de correr mais de uma vez.
--
--   crm_oportunidade_servicos   uma linha por serviço escolhido numa oportunidade (uma oportunidade pode ter vários)
--
-- A coluna antiga crm_oportunidades.servico_id fica como está (não se apaga). Se alguma oportunidade já tinha um
-- serviço escolhido, copia-se para a tabela nova (sem repetir); a app passa a ler e gravar só a tabela nova.
--
-- Acesso: como o resto do CRM — lê quem tem acesso ao Comercial (crm_tem_acesso), altera quem o pode editar (crm_pode_editar).
-- Apagar uma oportunidade ou um serviço apaga só a ligação, nunca a outra coisa.
-- =====================================================================

create table if not exists public.crm_oportunidade_servicos (
  oportunidade_id uuid not null references public.crm_oportunidades(id) on delete cascade,
  servico_id      uuid not null references public.crm_servicos(id) on delete cascade,
  criado_em       timestamptz not null default now(),
  primary key (oportunidade_id, servico_id)
);
create index if not exists crm_oportunidade_servicos_servico_idx on public.crm_oportunidade_servicos (servico_id);

alter table public.crm_oportunidade_servicos enable row level security;
drop policy if exists "crm_ler" on public.crm_oportunidade_servicos;
drop policy if exists "crm_escrever" on public.crm_oportunidade_servicos;
create policy "crm_ler" on public.crm_oportunidade_servicos for select using (public.crm_tem_acesso());
create policy "crm_escrever" on public.crm_oportunidade_servicos for all using (public.crm_pode_editar()) with check (public.crm_pode_editar());
grant select, insert, update, delete on public.crm_oportunidade_servicos to authenticated;
grant select, insert, update, delete on public.crm_oportunidade_servicos to service_role;

-- O serviço único que já existisse passa para a tabela nova (idempotente).
insert into public.crm_oportunidade_servicos (oportunidade_id, servico_id)
select id, servico_id from public.crm_oportunidades where servico_id is not null
on conflict do nothing;

notify pgrst, 'reload schema';
