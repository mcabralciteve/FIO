-- ============================================================================
-- Orçamentar com perfis (ex.: Técnico Júnior, Consultor Sénior), a par das pessoas. Aplicado em produção a 2026-12-29.
--
-- O que faz:
--   1. Cria crm_orc_perfis (nome, senioridade, preço de venda de referência) e crm_orc_perfis_custos (custo de referência, protegido).
--      Ficam vazias: os perfis criam-se depois na app. Um perfil não se apaga, desativa-se.
--   2. Redefine três funções que já existem, só para passarem a conhecer estes perfis:
--        app_ve_custo_linha_orc            quem vê o custo dos cargos vê o custo das linhas com perfil;
--        crm_orc_guardar_custo             quem não vê o custo grava a linha com o custo de referência do perfil;
--        projeto_calcular_horas_orcamento  leva o nome do perfil para as horas do projeto (nunca valores).
-- Não altera nenhum registo: pessoas, perfil médio de equipa e orçamentos já feitos ficam exatamente como estão.
--
-- Antes de mudar seja o que for, confirma que as três funções da base são as que se conhecem do repositório; se alguma for
-- diferente, para com um erro e não muda nada. Corre tudo numa transação. Seguro de correr mais de uma vez.
-- Voltar atrás: crm_orc_perfis_reverter.sql
-- ============================================================================
begin;
set local lock_timeout = '5s';   -- se alguém estiver a gravar, desiste em vez de bloquear a app

do $$
declare f record; v_hash text; v_n int;
begin
  for f in select * from (values
    ('app_ve_custo_linha_orc', '14fec1ff5cf2c5557a1918dd5bb6cd34', '7d2888c1696b28bd3ac09facc893faf3'),
    ('crm_orc_guardar_custo', '2ff57e116d2bdf7c56c0f9d29b99f91f', '314f5a4f40d85a60e283ea0304bc2234'),
    ('projeto_calcular_horas_orcamento', 'be2b9411847ea7a077aa6679204d7cdb', 'a084275ff59016ee4d61dec6abc5d530')
  ) as v(nome, antes, depois) loop
    select count(*), min(md5(regexp_replace(p.prosrc, '\s', '', 'g'))) into v_n, v_hash
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = f.nome;
    if v_n <> 1 or v_hash not in (f.antes, f.depois) then
      raise exception 'A função % da base não é a que está no repositório: nada foi alterado.', f.nome;
    end if;
  end loop;
end $$;

-- ---------- 1. Tabelas novas ----------
create table if not exists public.crm_orc_perfis (
  id          uuid primary key default gen_random_uuid(),
  nome        text not null check (btrim(nome) <> ''),
  senioridade text not null default '',
  preco_venda numeric not null default 0 check (preco_venda >= 0),   -- €/h de referência
  ordem       integer not null default 0,
  ativo       boolean not null default true
);
create unique index if not exists crm_orc_perfis_unico on public.crm_orc_perfis (lower(btrim(nome)), lower(btrim(senioridade)));

create table if not exists public.crm_orc_perfis_custos (
  perfil_id   uuid primary key references public.crm_orc_perfis(id),
  preco_custo numeric not null default 0 check (preco_custo >= 0)    -- €/h de referência
);

-- Cada perfil tem sempre a sua linha de custo (assim «sem linha visível» quer dizer «não tens acesso»).
create or replace function public.crm_orc_perfis_criar_custo() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  insert into public.crm_orc_perfis_custos (perfil_id) values (new.id) on conflict (perfil_id) do nothing;
  return new;
end $$;
revoke all on function public.crm_orc_perfis_criar_custo() from public, anon, authenticated;
create or replace trigger crm_orc_perfis_novo after insert on public.crm_orc_perfis
  for each row execute function public.crm_orc_perfis_criar_custo();

-- Acesso: os perfis e a venda, quem tem acesso ao CRM; o custo, quem vê o custo dos cargos; só o Administrador altera.
alter table public.crm_orc_perfis enable row level security;
alter table public.crm_orc_perfis_custos enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crm_orc_perfis' and policyname = 'opf_ler') then
    create policy opf_ler on public.crm_orc_perfis for select using ((select public.crm_tem_acesso()) or (select public.app_e_admin()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crm_orc_perfis' and policyname = 'opf_criar') then
    create policy opf_criar on public.crm_orc_perfis for insert with check ((select public.app_e_admin()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crm_orc_perfis' and policyname = 'opf_alterar') then
    create policy opf_alterar on public.crm_orc_perfis for update using ((select public.app_e_admin())) with check ((select public.app_e_admin()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crm_orc_perfis_custos' and policyname = 'opc_ler') then
    create policy opc_ler on public.crm_orc_perfis_custos for select using ((select public.app_ve_custo_cargos()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crm_orc_perfis_custos' and policyname = 'opc_criar') then
    create policy opc_criar on public.crm_orc_perfis_custos for insert with check ((select public.app_e_admin()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crm_orc_perfis_custos' and policyname = 'opc_alterar') then
    create policy opc_alterar on public.crm_orc_perfis_custos for update using ((select public.app_e_admin())) with check ((select public.app_e_admin()));
  end if;
end $$;
revoke all on public.crm_orc_perfis, public.crm_orc_perfis_custos from anon, authenticated;
grant select, insert, update on public.crm_orc_perfis, public.crm_orc_perfis_custos to authenticated;

-- ---------- 2. As três funções que já existem (as permissões mantêm-se) ----------
create or replace function public.app_ve_custo_linha_orc(p_linha uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select public.app_conta_ativa() and (
    public.app_e_admin()
    or public.app_nivel_financeiro() = 'gerir'
    or public.app_comercial_explicito()
    or exists (
      select 1 from public.crm_orc_linhas l
      where l.id = p_linha
        and (
          (l.recurso_id is not null and public.app_ve_custo_pessoa(l.recurso_id))
          or (l.recurso_id is null
              and (l.dados->>'perfil') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
              and public.app_ve_financas_equipa((l.dados->>'perfil')::uuid))
          or (l.recurso_id is null and public.app_ve_custo_cargos()
              and exists (select 1 from public.crm_orc_perfis pf where pf.id::text = l.dados->>'perfil'))
        )
    )
  );
$function$;

create or replace function public.crm_orc_guardar_custo(p_linha uuid, p_custo numeric, p_mudou boolean)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_rec uuid;
  v_perfil text;
  v_custo numeric;
begin
  select l.recurso_id, l.dados->>'perfil' into v_rec, v_perfil from public.crm_orc_linhas l where l.id = p_linha;
  if not found then return; end if;

  -- Só quem pode editar o CRM, e só num orçamento em rascunho (esta função é chamada pela gravação, mas qualquer pessoa autenticada a poderia chamar).
  if not public.crm_pode_editar() then return; end if;
  if not exists (select 1 from public.crm_orc_linhas l join public.crm_orc_areas a on a.id = l.area_id
                 join public.crm_orcamentos o on o.id = a.orcamento_id where l.id = p_linha and o.estado = 'rascunho') then return; end if;

  -- Quem vê o custo desta linha escreve o que enviou.
  if p_custo is not null and public.app_ve_custo_linha_orc(p_linha) then
    insert into public.crm_orc_custos (linha_id, custo_hora) values (p_linha, greatest(p_custo, 0))
    on conflict (linha_id) do update set custo_hora = excluded.custo_hora;
    return;
  end if;

  -- Quem não vê (ou não enviou): mantém o que já lá está, se a linha é a mesma.
  if not coalesce(p_mudou, true) and exists (select 1 from public.crm_orc_custos where linha_id = p_linha) then return; end if;

  -- Linha nova ou com outro consultor: o custo atual da pessoa (ou a média do perfil), vindo das tabelas protegidas.
  if v_rec is not null then
    select coalesce(rc.preco_custo, 0) into v_custo from public.recursos_custos rc where rc.recurso_id = v_rec;
  elsif exists (select 1 from public.crm_orc_perfis pf where pf.id::text = v_perfil) then
    select coalesce(pc.preco_custo, 0) into v_custo from public.crm_orc_perfis_custos pc where pc.perfil_id::text = v_perfil;
  elsif v_perfil ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    select coalesce(round(avg(rc.preco_custo), 2), 0) into v_custo
    from public.recursos r join public.recursos_custos rc on rc.recurso_id = r.id
    where r.equipa_id = v_perfil::uuid and r.ativo is not false and coalesce(rc.preco_custo, 0) > 0;
  end if;
  insert into public.crm_orc_custos (linha_id, custo_hora) values (p_linha, coalesce(v_custo, 0))
  on conflict (linha_id) do update set custo_hora = excluded.custo_hora;
end;
$function$;

create or replace function public.projeto_calcular_horas_orcamento(p_projeto uuid)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with linhas as (
    select a.orcamento_id, a.ordem as ordem_area, a.id as area_id, l.ordem, l.id, l.descricao, l.recurso_id,
      case when l.recurso_id is null then nullif(btrim(l.dados->>'perfil_nome'), '') end as perfil,
      round(case l.seccao
              when 'consultoria' then public.orc_numero(l.dados->>'horas')
              when 'deslocacao' then public.orc_numero(l.dados->>'horas')
              when 'formacao' then public.orc_numero(l.dados->>'horas_prep') + public.orc_numero(l.dados->>'horas_sessao')
              when 'acao' then public.orc_numero(l.dados->'calc'->>'horas')
              else 0 end, 2) as horas,
      case when l.seccao = 'formacao'
           then public.orc_numero(l.dados->>'horas_prep') || ' h de preparação + ' || public.orc_numero(l.dados->>'horas_sessao') || ' h de sessão'
           when l.seccao = 'acao' then 'ação de formação (formador, coordenação e apoio)'
           else '' end as detalhe
    from public.crm_oportunidades o
    join public.crm_propostas pr on pr.oportunidade_id = o.id
    join public.crm_orcamentos c on c.proposta_id = pr.id
    join public.crm_orc_areas a on a.orcamento_id = c.id
    join public.crm_orc_linhas l on l.area_id = a.id
    where o.projeto_id = p_projeto
  ),
  escolhidos as (
    select distinct on (o.id) o.id as oportunidade_id, c.id, c.versao, c.estado
    from public.crm_oportunidades o
    join public.crm_propostas pr on pr.oportunidade_id = o.id
    join public.crm_orcamentos c on c.proposta_id = pr.id
    where o.projeto_id = p_projeto
      and c.estado <> 'rejeitado' and (c.estado = 'validado' or pr.estado <> 'rejeitada')
      and exists (select 1 from linhas x where x.orcamento_id = c.id and x.horas > 0)
    order by o.id, (c.estado = 'validado') desc, (pr.estado = 'aceite') desc, pr.versao desc, (c.ativo and c.estado <> 'anulado') desc, c.versao desc, c.atualizado_em desc
  )
  select case when count(*) = 0 then null else jsonb_build_object(
    'total', sum(l.horas),
    'orcamentos', (select jsonb_agg(jsonb_build_object('id', e2.id, 'versao', e2.versao, 'estado', e2.estado) order by e2.oportunidade_id) from escolhidos e2),
    'linhas', jsonb_agg(jsonb_build_object('descricao', l.descricao, 'recurso_id', l.recurso_id, 'horas', l.horas, 'detalhe', l.detalhe)
                        || case when l.perfil is null then '{}'::jsonb else jsonb_build_object('perfil', l.perfil) end
                        order by e.oportunidade_id, l.ordem_area, l.area_id, l.ordem, l.id)
  ) end
  from escolhidos e
  join linhas l on l.orcamento_id = e.id and l.horas > 0
$$;

commit;
notify pgrst, 'reload schema';
