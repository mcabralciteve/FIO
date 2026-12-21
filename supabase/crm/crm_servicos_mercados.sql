-- =====================================================================
-- CRM: Departamento, Serviço e Mercado/setor nas oportunidades (listas configuráveis)
--
-- SÓ ACRESCENTA: 2 tabelas novas, 3 colunas novas (vazias) em "crm_oportunidades" e os mercados iniciais.
-- Não altera nem apaga nenhum dado existente. Seguro de correr mais de uma vez.
--
--   crm_servicos   serviços de cada departamento (o Administrador define-os em Configurações → Funil CRM)
--   crm_mercados   mercados/setores (lista única)
--   crm_oportunidades.departamento_id / servico_id / mercado_id   (podem ficar vazios; as antigas ficam como estão)
--
-- Quem tem acesso ao Comercial lê as listas; só o Administrador as altera (como as etapas do funil).
-- Apagar um serviço/mercado nunca apaga oportunidades: o campo da oportunidade fica vazio.
-- =====================================================================

create table if not exists public.crm_servicos (
  id              uuid primary key default gen_random_uuid(),
  departamento_id uuid not null references public.departamentos(id) on delete cascade,
  nome            text not null,
  ordem           integer not null default 0,
  ativo           boolean not null default true,
  criado_em       timestamptz not null default now()
);
create unique index if not exists crm_servicos_dep_nome_uq on public.crm_servicos (departamento_id, lower(nome));
create index if not exists crm_servicos_departamento_idx on public.crm_servicos (departamento_id);

create table if not exists public.crm_mercados (
  id        uuid primary key default gen_random_uuid(),
  nome      text not null,
  ordem     integer not null default 0,
  ativo     boolean not null default true,
  criado_em timestamptz not null default now()
);
create unique index if not exists crm_mercados_nome_uq on public.crm_mercados (lower(nome));

alter table public.crm_oportunidades add column if not exists departamento_id uuid references public.departamentos(id) on delete set null;
alter table public.crm_oportunidades add column if not exists servico_id      uuid references public.crm_servicos(id)  on delete set null;
alter table public.crm_oportunidades add column if not exists mercado_id      uuid references public.crm_mercados(id)  on delete set null;
create index if not exists crm_oportunidades_servico_idx  on public.crm_oportunidades (servico_id);
create index if not exists crm_oportunidades_mercado_idx  on public.crm_oportunidades (mercado_id);

do $$
declare t text;
begin
  for t in select unnest(array['crm_servicos','crm_mercados'])
  loop
    execute format('alter table public.%I enable row level security;', t);
    execute format('drop policy if exists "crm_ler" on public.%I;', t);
    execute format('drop policy if exists "crm_admin_escrever" on public.%I;', t);
    execute format('create policy "crm_ler" on public.%I for select using (public.crm_tem_acesso());', t);
    execute format('create policy "crm_admin_escrever" on public.%I for all using (public.crm_e_admin()) with check (public.crm_e_admin());', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated;', t);
    execute format('grant select, insert, update, delete on public.%I to service_role;', t);
  end loop;
end $$;

-- Mercados iniciais (uma lista de partida, para o Administrador ajustar): só se a lista ainda estiver vazia.
-- O Administrador renomeia, reordena e desativa à vontade em Configurações → Funil CRM.
insert into public.crm_mercados (nome, ordem)
select v.nome, v.ordem
from (values
  ('Têxtil / moda', 0), ('Desporto / outdoor', 1), ('Mobilidade / automóvel', 2), ('Construção / habitat', 3),
  ('Defesa / proteção / workwear', 4), ('Saúde / médico', 5), ('Calçado', 6), ('Aeroespacial', 7),
  ('Indústria transformadora', 8), ('Resíduos / reciclagem', 9), ('Outro', 10)
) as v(nome, ordem)
where not exists (select 1 from public.crm_mercados);

notify pgrst, 'reload schema';
