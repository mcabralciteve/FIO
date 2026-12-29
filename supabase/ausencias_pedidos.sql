-- ============================================================================
-- Pedidos de ausência em dois passos (team leader, depois diretor) e registo anual de férias
--
-- Precisa de supabase/seguranca_contas.sql, supabase/pessoas_inativas.sql e supabase/pessoa_departamento.sql.
-- SÓ ACRESCENTA duas tabelas e funções novas. Não altera nenhuma ausência, tabela, função ou política existente. As ausências
-- só mudam depois, quando alguém usa a app para submeter, aprovar, recusar ou cancelar um pedido.
--   ausencias_pedidos   um pedido = tudo o que a pessoa mudou de uma vez no calendário (períodos a marcar e a retirar).
--                       As ausências a marcar já ficam em "ausencias" como 'pendente'; as a retirar só saem com a aprovação final.
--   ferias_processos    o registo anual de férias que o diretor abre para o seu departamento.
-- Nas duas tabelas só se lê diretamente; escreve-se pelas funções abaixo, que confirmam quem pode dar cada passo.
-- Circuito: team leader → diretor. Salta-se o team leader se não houver, se for a própria pessoa ou se for o diretor.
-- O que o diretor submete (para si ou para alguém do departamento) fica logo aprovado. Sem diretor, decide o Administrador.
-- Seguro de correr mais do que uma vez.
-- ============================================================================

create table if not exists public.ferias_processos (
  id uuid primary key default gen_random_uuid(),
  departamento_id uuid not null references public.departamentos(id) on delete cascade,
  ano integer not null check (ano between 2020 and 2100),
  prazo date,
  mensagem text not null default '',
  aberto_por uuid references public.recursos(id) on delete set null,
  aberto_em timestamptz not null default now(),
  fechado_em timestamptz,
  rh_em timestamptz,
  rh_por uuid references public.recursos(id) on delete set null,
  unique (departamento_id, ano)
);

create table if not exists public.ausencias_pedidos (
  id uuid primary key default gen_random_uuid(),
  recurso_id uuid not null references public.recursos(id) on delete cascade,
  processo_id uuid references public.ferias_processos(id) on delete set null,
  estado text not null check (estado in ('team_leader', 'diretor', 'aprovado', 'recusado', 'cancelado', 'substituido')),
  linhas jsonb not null default '[]'::jsonb,      -- [{ acao: 'marcar'|'retirar', tipo, dataInicio, dataFim }]
  criadas uuid[] not null default '{}',           -- ausencias.id criadas por este pedido
  retiradas uuid[] not null default '{}',         -- ausencias.id a retirar quando for aprovado
  mensagem text not null default '',
  criado_por uuid references public.recursos(id) on delete set null,
  criado_em timestamptz not null default now(),
  tl_por uuid references public.recursos(id) on delete set null,
  tl_em timestamptz,
  decidido_por uuid references public.recursos(id) on delete set null,
  decidido_em timestamptz,
  recusado_em text not null default '',           -- passo em que foi recusado: 'team_leader' | 'diretor'
  motivo text not null default '',
  rh_em timestamptz,
  rh_por uuid references public.recursos(id) on delete set null
);
create index if not exists ausencias_pedidos_recurso on public.ausencias_pedidos (recurso_id);

-- ---------- Quem é quem ----------
create or replace function public.ausencias_eu() returns uuid
language sql stable security definer set search_path = public as $$
  select r.id from public.recursos r where r.auth_user_id = auth.uid() and public.app_conta_ativa() limit 1;
$$;

create or replace function public.ausencias_departamento(p_recurso uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select e.departamento_id from public.recursos r join public.equipas e on e.id = r.equipa_id where r.id = p_recurso),
    (select r.departamento_id from public.recursos r where r.id = p_recurso),
    (select d.id from public.departamentos d where d.diretor_id = p_recurso order by d.nome limit 1));
$$;

-- Team leader e diretor da pessoa; quem já saiu ou está inativo não conta.
create or replace function public.ausencias_lider(p_recurso uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select l.id from public.recursos r
  join public.equipas e on e.id = r.equipa_id
  join public.recursos l on l.id = e.lider_id
  where r.id = p_recurso and coalesce(l.ativo, true) and (l.data_saida is null or l.data_saida >= current_date);
$$;

create or replace function public.ausencias_diretor(p_recurso uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select l.id from public.departamentos d
  join public.recursos l on l.id = d.diretor_id
  where d.id = public.ausencias_departamento(p_recurso)
    and coalesce(l.ativo, true) and (l.data_saida is null or l.data_saida >= current_date);
$$;

create or replace function public.ausencias_dirijo(p_departamento uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_e_admin() or exists (
    select 1 from public.departamentos d where d.id = p_departamento and d.diretor_id = public.ausencias_eu());
$$;

-- ---------- Leitura ----------
alter table public.ausencias_pedidos enable row level security;
alter table public.ferias_processos enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ausencias_pedidos' and policyname = 'ausencias_pedidos_ler') then
    create policy ausencias_pedidos_ler on public.ausencias_pedidos for select to authenticated using (
      (select public.app_conta_ativa()) and (
        (select public.app_e_admin())
        or recurso_id = (select public.ausencias_eu())
        or public.ausencias_lider(recurso_id) = (select public.ausencias_eu())
        or public.ausencias_diretor(recurso_id) = (select public.ausencias_eu())));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ferias_processos' and policyname = 'ferias_processos_ler') then
    create policy ferias_processos_ler on public.ferias_processos for select to authenticated using ((select public.app_conta_ativa()));
  end if;
end $$;

revoke all on public.ausencias_pedidos, public.ferias_processos from anon, authenticated;
grant select on public.ausencias_pedidos, public.ferias_processos to authenticated;
grant all on public.ausencias_pedidos, public.ferias_processos to service_role;

-- ---------- Aplicar um pedido aprovado ----------
create or replace function public.ausencias_aplicar(p_pedido uuid, p_por uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v public.ausencias_pedidos;
begin
  select * into v from public.ausencias_pedidos where id = p_pedido;
  update public.ausencias set estado = 'aprovada', decidido_por = p_por, decidido_em = now(), motivo_rejeicao = ''
    where id = any (v.criadas) and recurso_id = v.recurso_id and estado = 'pendente';
  delete from public.ausencias where id = any (v.retiradas) and recurso_id = v.recurso_id;
  update public.ausencias_pedidos set estado = 'aprovado', decidido_por = p_por, decidido_em = now() where id = p_pedido;
end $$;

-- ---------- Submeter ----------
-- p_marcar: [{ tipo, dataInicio, dataFim, notas }]; p_retirar: ids de ausências que deixam de existir.
-- Mexer num período ainda por decidir substitui o pedido a que pertencia: o resto desse pedido passa para o novo.
create or replace function public.ausencias_submeter(p_recurso uuid, p_marcar jsonb, p_retirar uuid[], p_mensagem text default '')
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_eu uuid := public.ausencias_eu();
  v_lider uuid := public.ausencias_lider(p_recurso);
  v_diretor uuid := public.ausencias_diretor(p_recurso);
  v_admin boolean := public.app_e_admin();
  v_retirar uuid[] := coalesce(p_retirar, '{}');
  v_marcar jsonb := coalesce(p_marcar, '[]'::jsonb);
  v_velhos uuid[];
  v_criadas uuid[] := '{}';
  v_retiradas uuid[];
  v_linhas jsonb;
  v_pedido uuid;
  v_processo uuid;
  v_estado text;
  v_id uuid;
  l jsonb;
begin
  if v_eu is null and not v_admin then raise exception 'Sessão sem pessoa ativa associada.' using errcode = '42501'; end if;
  if not (v_admin or v_eu = p_recurso or v_eu is not distinct from v_lider or v_eu is not distinct from v_diretor) then
    raise exception 'Não podes submeter ausências desta pessoa.' using errcode = '42501';
  end if;
  if jsonb_typeof(v_marcar) <> 'array' or jsonb_array_length(v_marcar) > 100 then raise exception 'Pedido inválido.'; end if;
  if jsonb_array_length(v_marcar) = 0 and cardinality(v_retirar) = 0 then raise exception 'Sem alterações para submeter.'; end if;

  perform 1 from public.recursos where id = p_recurso for update;     -- um pedido de cada vez por pessoa
  if (select count(*) from public.ausencias where id = any (v_retirar) and recurso_id = p_recurso)
     <> (select count(distinct x) from unnest(v_retirar) x) then
    raise exception 'As ausências mudaram entretanto. Atualiza e volta a marcar.';
  end if;

  -- Pedidos por decidir em que se mexeu, e o que deles continua de pé.
  select coalesce(array_agg(p.id), '{}') into v_velhos from public.ausencias_pedidos p
    where p.recurso_id = p_recurso and p.estado in ('team_leader', 'diretor') and p.criadas && v_retirar;
  select coalesce(array_agg(a.id), '{}') into v_criadas from public.ausencias a
    where a.recurso_id = p_recurso and a.estado = 'pendente' and a.id <> all (v_retirar)
      and exists (select 1 from public.ausencias_pedidos p where p.id = any (v_velhos) and a.id = any (p.criadas));
  select coalesce(array_agg(a.id), '{}') into v_retiradas from public.ausencias a
    where a.recurso_id = p_recurso and a.estado = 'aprovada'
      and (a.id = any (v_retirar) or exists (select 1 from public.ausencias_pedidos p where p.id = any (v_velhos) and a.id = any (p.retiradas)));
  update public.ausencias_pedidos set estado = 'substituido' where id = any (v_velhos);
  -- O que ainda não estava aprovado sai já (não há nada aprovado a perder).
  delete from public.ausencias where id = any (v_retirar) and recurso_id = p_recurso and estado <> 'aprovada';

  for l in select * from jsonb_array_elements(v_marcar) loop
    if coalesce(l->>'tipo', '') = '' or (l->>'dataInicio') is null or (l->>'dataFim') is null
       or (l->>'dataFim')::date < (l->>'dataInicio')::date or (l->>'dataFim')::date - (l->>'dataInicio')::date > 800 then
      raise exception 'Período inválido.';
    end if;
    insert into public.ausencias (recurso_id, data_inicio, data_fim, tipo, notas, estado, criado_por)
      values (p_recurso, (l->>'dataInicio')::date, (l->>'dataFim')::date, left(l->>'tipo', 120), left(coalesce(l->>'notas', ''), 2000), 'pendente', v_eu)
      returning id into v_id;
    v_criadas := v_criadas || v_id;
  end loop;

  -- Só se retirou o que estava por decidir e não sobra nada: não há pedido novo.
  if cardinality(v_criadas) = 0 and cardinality(v_retiradas) = 0 then return null; end if;

  select jsonb_agg(jsonb_build_object('acao', acao, 'tipo', tipo, 'dataInicio', data_inicio, 'dataFim', data_fim) order by acao desc, data_inicio)
    into v_linhas from (
      select 'retirar' as acao, tipo, data_inicio, data_fim from public.ausencias where id = any (v_retiradas)
      union all
      select 'marcar', tipo, data_inicio, data_fim from public.ausencias where id = any (v_criadas)) x;

  -- Só férias, e todas do ano de um registo aberto no departamento: entram nesse registo.
  select p.id into v_processo from public.ferias_processos p
    where p.departamento_id = public.ausencias_departamento(p_recurso) and p.fechado_em is null
      and not exists (select 1 from jsonb_array_elements(v_linhas) y
        where (y->>'tipo') !~* 'f[eé]ria' or left(y->>'dataInicio', 4) <> p.ano::text or left(y->>'dataFim', 4) <> p.ano::text)
    order by p.ano limit 1;

  v_estado := case when v_lider is null or v_lider = p_recurso or v_lider = v_diretor or v_eu is not distinct from v_lider
    then 'diretor' else 'team_leader' end;
  insert into public.ausencias_pedidos (recurso_id, processo_id, estado, linhas, criadas, retiradas, mensagem, criado_por, tl_por, tl_em)
    values (p_recurso, v_processo, v_estado, v_linhas, v_criadas, v_retiradas, left(coalesce(p_mensagem, ''), 2000), v_eu,
      case when v_eu = v_lider and v_eu <> p_recurso and v_eu is distinct from v_diretor then v_eu end,
      case when v_eu = v_lider and v_eu <> p_recurso and v_eu is distinct from v_diretor then now() end)
    returning id into v_pedido;
  if v_admin or v_eu is not distinct from v_diretor then perform public.ausencias_aplicar(v_pedido, v_eu); end if;
  return v_pedido;
end $$;

-- ---------- Decidir ----------
create or replace function public.ausencias_decidir(p_pedido uuid, p_aprovar boolean, p_motivo text default '') returns text
language plpgsql security definer set search_path = public as $$
declare
  v public.ausencias_pedidos;
  v_eu uuid := public.ausencias_eu();
  v_admin boolean := public.app_e_admin();
  v_lider uuid;
  v_diretor uuid;
  v_passo text;
begin
  select * into v from public.ausencias_pedidos where id = p_pedido for update;
  if not found or v.estado not in ('team_leader', 'diretor') then raise exception 'Este pedido já não está à espera de decisão.'; end if;
  v_lider := public.ausencias_lider(v.recurso_id);
  v_diretor := public.ausencias_diretor(v.recurso_id);
  -- A organização pode ter mudado desde a submissão: sem team leader à parte, o passo é do diretor.
  v_passo := case when v.estado = 'team_leader' and (v_lider is null or v_lider = v.recurso_id or v_lider = v_diretor) then 'diretor' else v.estado end;
  if not v_admin and (v_eu is null
     or (v_passo = 'team_leader' and v_eu is distinct from v_lider)
     or (v_passo = 'diretor' and v_eu is distinct from v_diretor)) then
    raise exception 'Este passo não é teu.' using errcode = '42501';
  end if;
  if p_aprovar then
    if v_passo = 'team_leader' then
      update public.ausencias_pedidos set estado = 'diretor', tl_por = v_eu, tl_em = now() where id = p_pedido;
      return 'diretor';
    end if;
    perform public.ausencias_aplicar(p_pedido, v_eu);
    return 'aprovado';
  end if;
  if btrim(coalesce(p_motivo, '')) = '' then raise exception 'Indica o motivo da recusa.'; end if;
  update public.ausencias set estado = 'rejeitada', decidido_por = v_eu, decidido_em = now(), motivo_rejeicao = left(btrim(p_motivo), 2000)
    where id = any (v.criadas) and recurso_id = v.recurso_id and estado = 'pendente';
  update public.ausencias_pedidos set estado = 'recusado', recusado_em = v_passo, motivo = left(btrim(p_motivo), 2000), decidido_por = v_eu, decidido_em = now()
    where id = p_pedido;
  return 'recusado';
end $$;

-- A própria pessoa (ou o Administrador) desiste de um pedido ainda por decidir; o que estava aprovado fica como estava.
create or replace function public.ausencias_cancelar(p_pedido uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v public.ausencias_pedidos;
begin
  select * into v from public.ausencias_pedidos where id = p_pedido for update;
  if not found or v.estado not in ('team_leader', 'diretor') then raise exception 'Este pedido já não está à espera de decisão.'; end if;
  if not public.app_e_admin() and public.ausencias_eu() is distinct from v.recurso_id then
    raise exception 'Só a própria pessoa cancela o pedido.' using errcode = '42501';
  end if;
  delete from public.ausencias where id = any (v.criadas) and recurso_id = v.recurso_id and estado = 'pendente';
  update public.ausencias_pedidos set estado = 'cancelado' where id = p_pedido;
end $$;

-- ---------- Recursos humanos ----------
create or replace function public.ausencias_marcar_rh(p_pedido uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v public.ausencias_pedidos;
begin
  select * into v from public.ausencias_pedidos where id = p_pedido for update;
  if not found or v.estado <> 'aprovado' then raise exception 'O pedido não está aprovado.'; end if;
  if not public.app_e_admin() and public.ausencias_eu() is distinct from public.ausencias_diretor(v.recurso_id) then
    raise exception 'Só o diretor comunica aos RH.' using errcode = '42501';
  end if;
  update public.ausencias_pedidos set rh_em = now(), rh_por = public.ausencias_eu() where id = p_pedido;
end $$;

-- ---------- Registo anual de férias ----------
-- Abre (ou reabre, ou muda o prazo e a mensagem de) o registo de um ano.
create or replace function public.ferias_abrir(p_departamento uuid, p_ano integer, p_prazo date, p_mensagem text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.ausencias_dirijo(p_departamento) then raise exception 'Só o diretor do departamento abre o registo de férias.' using errcode = '42501'; end if;
  insert into public.ferias_processos (departamento_id, ano, prazo, mensagem, aberto_por)
    values (p_departamento, p_ano, p_prazo, left(coalesce(p_mensagem, ''), 2000), public.ausencias_eu())
    on conflict (departamento_id, ano) do update set prazo = excluded.prazo, mensagem = excluded.mensagem, fechado_em = null
    returning id into v_id;
  return v_id;
end $$;

create or replace function public.ferias_fechar(p_processo uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.ausencias_dirijo((select departamento_id from public.ferias_processos where id = p_processo)) then
    raise exception 'Só o diretor do departamento fecha o registo de férias.' using errcode = '42501';
  end if;
  update public.ferias_processos set fechado_em = now() where id = p_processo;
end $$;

-- Mapa submetido aos RH: p_pedidos são os pedidos aprovados que foram nele (o que for aprovado entretanto não fica dado como enviado).
create or replace function public.ferias_marcar_rh(p_processo uuid, p_pedidos uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.ausencias_dirijo((select departamento_id from public.ferias_processos where id = p_processo)) then
    raise exception 'Só o diretor do departamento submete as férias aos RH.' using errcode = '42501';
  end if;
  update public.ausencias_pedidos set rh_em = now(), rh_por = public.ausencias_eu()
    where processo_id = p_processo and id = any (coalesce(p_pedidos, '{}')) and estado = 'aprovado';
  update public.ferias_processos set rh_em = now(), rh_por = public.ausencias_eu() where id = p_processo;
end $$;

-- ---------- Quem pode chamar ----------
revoke all on function public.ausencias_aplicar(uuid, uuid) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['ausencias_eu()', 'ausencias_departamento(uuid)', 'ausencias_lider(uuid)', 'ausencias_diretor(uuid)', 'ausencias_dirijo(uuid)',
    'ausencias_submeter(uuid, jsonb, uuid[], text)', 'ausencias_decidir(uuid, boolean, text)', 'ausencias_cancelar(uuid)', 'ausencias_marcar_rh(uuid)',
    'ferias_abrir(uuid, integer, date, text)', 'ferias_fechar(uuid)', 'ferias_marcar_rh(uuid, uuid[])'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated, service_role';
  end loop;
  -- Atualização automática dos ecrãs (como em supabase/tempo_real.sql).
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach f in array array['ausencias_pedidos', 'ferias_processos'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = f) then
        execute format('alter publication supabase_realtime add table public.%I', f);
      end if;
    end loop;
  end if;
end $$;

notify pgrst, 'reload schema';
