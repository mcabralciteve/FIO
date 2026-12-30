-- ============================================================================
-- Reportar: erros, sugestões e dúvidas enviados de dentro da app
--
-- Precisa de supabase/seguranca_contas.sql (app_conta_ativa e app_e_admin).
-- SÓ CRIA três tabelas e funções novas, vazias. Não altera nem apaga nenhum dado, tabela, função ou política que já exista.
--   reportes           um por envio, com o contexto técnico (ecrã, versão, browser, últimos erros), o estado e a resposta
--   reportes_imagens   a imagem do ecrã, à parte para a lista não a carregar
--   reportes_gestores  quem trata dos reportes. Vazia = todos os Administradores; com alguém = só essa pessoa
-- Cada pessoa lê só os seus; quem trata lê todos. Escreve-se só pelas funções abaixo, que confirmam quem pode.
-- Seguro de correr mais do que uma vez.
-- ============================================================================

create table if not exists public.reportes (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity unique,
  autor_id uuid references public.recursos(id) on delete set null,
  autor_nome text not null default '',            -- guardado no momento, para o histórico
  tipo text not null check (tipo in ('erro', 'sugestao', 'duvida')),
  texto text not null check (length(btrim(texto)) between 1 and 4000),
  gravidade text not null default '' check (gravidade in ('', 'incomodo', 'dificuldade', 'parado')),
  ecra text not null default '',
  contexto jsonb not null default '{}'::jsonb,    -- { versao, browser, janela, erros: [{ quando, texto }] }
  tem_imagem boolean not null default false,
  estado text not null default 'novo' check (estado in ('novo', 'aceite', 'em_curso', 'fechado')),
  resposta text not null default '' check (length(resposta) <= 4000),
  criado_em timestamptz not null default now(),
  tratado_em timestamptz,                         -- última mudança de estado ou de resposta
  visto_em timestamptz                            -- quando o autor viu essa mudança
);
create index if not exists reportes_autor on public.reportes (autor_id);

create table if not exists public.reportes_imagens (
  reporte_id uuid primary key references public.reportes(id) on delete cascade,
  imagem text not null check (length(imagem) <= 1000000 and imagem ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$')
);

create table if not exists public.reportes_gestores (
  recurso_id uuid primary key references public.recursos(id) on delete cascade
);

-- ---------- Quem é quem ----------
create or replace function public.reportes_eu() returns uuid
language sql stable security definer set search_path = public as $$
  select r.id from public.recursos r where r.auth_user_id = auth.uid() and public.app_conta_ativa() limit 1;
$$;

-- Só conta quem ainda é Administrador com conta ativa: se quem reservou sair, os outros voltam a ver os reportes.
create or replace function public.reportes_trato() returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_e_admin() and (
    exists (select 1 from public.reportes_gestores g where g.recurso_id = public.reportes_eu())
    or not exists (
      select 1 from public.reportes_gestores g join public.recursos r on r.id = g.recurso_id
      where r.acesso = 'admin' and coalesce(r.ativo, true) and (r.data_saida is null or r.data_saida >= current_date)));
$$;

-- Para a app saber o que mostrar.
create or replace function public.reportes_acesso() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('trato', public.reportes_trato(),
    'reservado', exists (select 1 from public.reportes_gestores g where g.recurso_id = public.reportes_eu()));
$$;

-- ---------- Leitura ----------
alter table public.reportes enable row level security;
alter table public.reportes_imagens enable row level security;
alter table public.reportes_gestores enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'reportes' and policyname = 'reportes_ler') then
    create policy reportes_ler on public.reportes for select to authenticated using (
      autor_id = (select public.reportes_eu()) or (select public.reportes_trato()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'reportes_imagens' and policyname = 'reportes_imagens_ler') then
    -- A leitura de "reportes" aqui dentro já passa pela regra acima.
    create policy reportes_imagens_ler on public.reportes_imagens for select to authenticated using (
      exists (select 1 from public.reportes r where r.id = reporte_id));
  end if;
end $$;

revoke all on public.reportes, public.reportes_imagens, public.reportes_gestores from anon, authenticated;
grant select on public.reportes, public.reportes_imagens to authenticated;
grant all on public.reportes, public.reportes_imagens, public.reportes_gestores to service_role;

-- ---------- Escrita ----------
create or replace function public.reporte_criar(p_tipo text, p_texto text, p_gravidade text, p_ecra text, p_contexto jsonb, p_imagem text) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  eu uuid := public.reportes_eu();
  novo uuid;
  n bigint;
begin
  if eu is null then raise exception 'A tua conta não está ligada a uma pessoa ativa.'; end if;
  if (select count(*) from public.reportes where autor_id = eu and criado_em > now() - interval '1 day') >= 30 then
    raise exception 'Já enviaste 30 reportes nas últimas 24 horas. Tenta amanhã.';
  end if;
  if length(coalesce(p_contexto, '{}'::jsonb)::text) > 8000 then raise exception 'Dados técnicos demasiado grandes.'; end if;
  insert into public.reportes (autor_id, autor_nome, tipo, texto, gravidade, ecra, contexto, tem_imagem)
  values (eu, coalesce((select nome from public.recursos where id = eu), ''), p_tipo, btrim(p_texto),
    case when p_tipo = 'erro' then coalesce(p_gravidade, '') else '' end, left(coalesce(p_ecra, ''), 200), coalesce(p_contexto, '{}'::jsonb), p_imagem is not null)
  returning id, numero into novo, n;
  if p_imagem is not null then insert into public.reportes_imagens (reporte_id, imagem) values (novo, p_imagem); end if;
  return n;
end $$;

create or replace function public.reporte_tratar(p_id uuid, p_estado text, p_resposta text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.reportes_trato() then raise exception 'Não tens permissão para tratar reportes.'; end if;
  update public.reportes set estado = p_estado, resposta = btrim(coalesce(p_resposta, '')), tratado_em = now(),
    visto_em = case when autor_id = public.reportes_eu() then now() else visto_em end
  where id = p_id and (estado, resposta) is distinct from (p_estado, btrim(coalesce(p_resposta, '')));
end $$;

-- O autor abriu "Os meus reportes": o aviso do sino apaga-se.
create or replace function public.reportes_marcar_vistos() returns void
language sql security definer set search_path = public as $$
  update public.reportes set visto_em = now()
  where autor_id = public.reportes_eu() and tratado_em is not null and (visto_em is null or visto_em < tratado_em);
$$;

-- "Só eu trato dos reportes" (true) ou voltar a deixar todos os Administradores (false). Só mexe na própria pessoa.
create or replace function public.reportes_reservar(p_reservar boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.reportes_trato() then raise exception 'Não tens permissão para tratar reportes.'; end if;
  if p_reservar then insert into public.reportes_gestores (recurso_id) values (public.reportes_eu()) on conflict do nothing;
  else delete from public.reportes_gestores where recurso_id = public.reportes_eu(); end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array['reportes_eu()', 'reportes_trato()', 'reportes_acesso()', 'reporte_criar(text,text,text,text,jsonb,text)',
    'reporte_tratar(uuid,text,text)', 'reportes_marcar_vistos()', 'reportes_reservar(boolean)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated, service_role';
  end loop;
end $$;

-- ---------- Atualização automática (a mesma publicação de supabase/tempo_real.sql) ----------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'reportes') then
    alter publication supabase_realtime add table public.reportes;
  end if;
end $$;

notify pgrst, 'reload schema';
