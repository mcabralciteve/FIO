-- Precisa de supabase/seguranca_contas.sql (app_conta_ativa, app_e_admin) e supabase/crm_interesses.sql (crm_meu_recurso_id).
-- ============================================================================
-- Leads do BDT (piloto janeiro–junho 2027)
--
-- Uma "lead" é um contacto útil ou uma necessidade observada por qualquer pessoa do BDT, registada ANTES do funil comercial.
-- Triagem ("encaminhamento"): sem potencial / para avaliação / oportunidade qualificada. Quem gere o BDT completa
-- responsável, próxima ação, prazo, estado e resultado, e pode criar a oportunidade no CRM a partir da lead.
--
-- SÓ ACRESCENTA: 1 coluna em "recursos" (bdt, falso por omissão), 2 tabelas, 3 funções, regras e as listas iniciais
-- (as do ficheiro CITEVE_BDT_Ficha_Interacao_CRM). Não altera dados existentes. Seguro de correr mais de uma vez.
--
-- ACESSO: só as pessoas marcadas "Pertence ao BDT" (Configurações → Pessoas) e o Administrador. A marca é posta à parte
-- (uma pessoa de cada vez), como o acesso ao CRM, e NÃO faz parte do envio em bloco de "recursos".
-- ============================================================================
alter table public.recursos add column if not exists bdt boolean not null default false;

create or replace function public.leads_tem_acesso() returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_conta_ativa() and exists (
    select 1 from public.recursos r
    where r.auth_user_id = auth.uid() and (r.acesso = 'admin' or r.bdt)
  );
$$;
revoke execute on function public.leads_tem_acesso() from public, anon;
grant execute on function public.leads_tem_acesso() to authenticated, service_role;

-- ---------- Listas de escolha (editáveis pelo Administrador) ----------
create table if not exists public.leads_listas (
  id uuid primary key default gen_random_uuid(),
  lista text not null check (lista in ('tipo_contacto', 'departamento', 'tipo_interacao', 'area_tecnica', 'mercado', 'oferta', 'estado')),
  nome text not null,
  ordem int not null default 0,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  unique (lista, nome)
);

-- ---------- Leads ----------
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity,                 -- LEAD-0001 … (mostrado na app)
  data date not null default current_date,
  empresa_nome text not null,
  codigo_giaf text not null default '',
  contacto_nome text not null default '',
  contacto_info text not null default '',                     -- email / telefone
  tipo_contacto text not null default '',
  departamento text not null default '',
  tipo_interacao text not null default '',
  assunto text not null default '',
  necessidade text not null default '',
  oferta text not null default '',
  area_tecnica text not null default '',
  mercado text not null default '',
  encaminhamento text not null default '' check (encaminhamento in ('', 'sem_potencial', 'para_avaliacao', 'qualificada')),
  proximo_passo text not null default '',
  data_sugerida date,
  notas text not null default '',
  -- Gestão pelo BDT
  responsavel_id uuid references public.recursos(id) on delete set null,
  proxima_acao text not null default '',
  prazo date,
  estado text not null default '',
  resultado text not null default '',
  oportunidade_id uuid references public.crm_oportunidades(id) on delete set null,
  criado_por uuid references public.recursos(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint leads_empresa check (btrim(empresa_nome) <> '')
);
create index if not exists leads_encaminhamento_idx on public.leads(encaminhamento, data);
create index if not exists leads_resp_idx on public.leads(responsavel_id);

-- ---------- Regras de acesso ----------
alter table public.leads_listas enable row level security;
alter table public.leads enable row level security;

drop policy if exists leads_listas_ler on public.leads_listas;
drop policy if exists leads_listas_admin on public.leads_listas;
create policy leads_listas_ler on public.leads_listas for select using ((select public.leads_tem_acesso()));
create policy leads_listas_admin on public.leads_listas for all using ((select public.app_e_admin())) with check ((select public.app_e_admin()));

drop policy if exists leads_ler on public.leads;
drop policy if exists leads_inserir on public.leads;
drop policy if exists leads_alterar on public.leads;
drop policy if exists leads_apagar on public.leads;
create policy leads_ler on public.leads for select using ((select public.leads_tem_acesso()));
create policy leads_inserir on public.leads for insert with check ((select public.leads_tem_acesso()));
create policy leads_alterar on public.leads for update using ((select public.leads_tem_acesso())) with check ((select public.leads_tem_acesso()));
-- Apaga o Administrador ou quem registou a lead.
create policy leads_apagar on public.leads for delete using (
  (select public.app_e_admin())
  or ((select public.leads_tem_acesso()) and criado_por = (select public.crm_meu_recurso_id())));

-- O autor é sempre quem grava (não se escolhe nem se muda). Quem não edita o CRM não liga a lead a uma oportunidade
-- (nem a desliga): não as consegue ver.
create or replace function public.leads_proteger() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;   -- SQL Editor / restauro de cópias
  if tg_op = 'INSERT' then
    new.criado_por := coalesce(public.crm_meu_recurso_id(), new.criado_por);
    if not public.crm_pode_editar() then new.oportunidade_id := null; end if;
  else
    new.criado_por := old.criado_por;
    if not public.crm_pode_editar() then new.oportunidade_id := old.oportunidade_id; end if;
  end if;
  new.atualizado_em := now();
  return new;
end $$;
revoke execute on function public.leads_proteger() from public, anon;
drop trigger if exists leads_proteger on public.leads;
create trigger leads_proteger before insert or update on public.leads
  for each row execute function public.leads_proteger();

grant select, insert, update, delete on public.leads, public.leads_listas to authenticated, service_role;

-- ---------- Listas iniciais (do ficheiro do piloto; o Administrador pode mudá-las na app) ----------
insert into public.leads_listas (lista, nome, ordem)
select v.lista, v.nome, v.ordem
from (values
  ('tipo_contacto', 'E-mail', 0), ('tipo_contacto', 'Telefone', 1), ('tipo_contacto', 'Visita à empresa', 2), ('tipo_contacto', 'Visita ao CITEVE', 3),
  ('tipo_contacto', 'Reunião online', 4), ('tipo_contacto', 'Feira / congresso', 5), ('tipo_contacto', 'Evento / Open Day', 6),
  ('tipo_contacto', 'Encontro Imediato', 7), ('tipo_contacto', 'Redes sociais', 8), ('tipo_contacto', 'Website / formulário', 9), ('tipo_contacto', 'Outro', 10),
  ('departamento', 'DL', 0), ('departamento', 'DTD', 1), ('departamento', 'DTE', 2), ('departamento', 'DQB', 3), ('departamento', 'Academia', 4),
  ('departamento', 'UCGE', 5), ('departamento', 'CeNTI / parceiro', 6), ('departamento', 'Transversal / vários departamentos', 7), ('departamento', 'Por identificar', 8),
  ('tipo_interacao', 'Pedido de informação', 0), ('tipo_interacao', 'Pedido de ensaio / orçamento', 1), ('tipo_interacao', 'Nova necessidade identificada', 2),
  ('tipo_interacao', 'Proposta de desenvolvimento', 3), ('tipo_interacao', 'Reunião de acompanhamento', 4), ('tipo_interacao', 'Visita comercial / técnica', 5),
  ('tipo_interacao', 'Avaliação / feedback', 6), ('tipo_interacao', 'Outros', 7),
  ('area_tecnica', 'Ensaios e caracterização', 0), ('area_tecnica', 'Desenvolvimento de produto', 1), ('area_tecnica', 'Confeção e prototipagem', 2),
  ('area_tecnica', 'Materiais / fibras / malhas', 3), ('area_tecnica', 'Química / acabamentos', 4), ('area_tecnica', 'Sustentabilidade / ACV', 5),
  ('area_tecnica', 'Circularidade e valorização de resíduos', 6), ('area_tecnica', 'Digitalização / CLO / DPP', 7), ('area_tecnica', 'Automação / robótica / IoT', 8),
  ('area_tecnica', 'Certificação / OEKO-TEX', 9), ('area_tecnica', 'Qualidade e conformidade', 10), ('area_tecnica', 'Formação / Academia', 11),
  ('area_tecnica', 'Comunicação / eventos', 12), ('area_tecnica', 'Outro / por definir', 13),
  ('mercado', 'Têxtil / moda', 0), ('mercado', 'Desporto / Outdoor', 1), ('mercado', 'Mobilidade / automóvel', 2), ('mercado', 'Construção / habitat', 3),
  ('mercado', 'Defesa / proteção / workwear', 4), ('mercado', 'Saúde / médico', 5), ('mercado', 'Calçado', 6), ('mercado', 'Aeroespacial', 7),
  ('mercado', 'Indústria transformadora', 8), ('mercado', 'Resíduos / reciclagem', 9), ('mercado', 'Outro / por definir', 10),
  ('oferta', 'Não associada', 0), ('oferta', 'Performance Têxtil 360º', 1), ('oferta', 'Proteção e Workwear Técnico', 2), ('oferta', 'Materiais Técnicos e Compósitos', 3),
  ('oferta', 'Do Resíduo ao Novo Produto', 4), ('oferta', 'Digitalização de Materiais e Produto', 5), ('oferta', 'Fábrica Inteligente', 6), ('oferta', 'Sustentabilidade Comprovada', 7),
  ('estado', 'Por qualificar', 0), ('estado', 'Em análise', 1), ('estado', 'A contactar', 2), ('estado', 'Reunião marcada', 3), ('estado', 'Em desenvolvimento', 4),
  ('estado', 'Proposta enviada', 5), ('estado', 'Ganha', 6), ('estado', 'Sem seguimento', 7), ('estado', 'Encerrada', 8)
) as v(lista, nome, ordem)
where not exists (select 1 from public.leads_listas);

notify pgrst, 'reload schema';
