-- ============================================================================
-- Permissões na base de dados — FASE 1: tipos de trabalho, feriados e configurações (2026-12-21)
--
-- Porquê: até agora, nestas três tabelas, qualquer conta ativa podia alterar tudo pela API (a app só escondia os botões).
-- Passam a valer na base as MESMAS regras que a app já mostra (Acessos por módulo):
--   tipos_trabalho → Administrador, ou "Gerir" no módulo Horas
--   feriados       → Administrador, ou "Gerir" no módulo Equipa
--   configuracoes  → Administrador, ou "Gerir" em Equipa, Viaturas, Horas ou Planeamento (quem vê as Definições)
-- Toda a gente continua a poder LER estas tabelas. As funções do servidor (lembretes, backup), o SQL Editor e o service_role
-- não são afetados.
--
-- Como funciona (o mesmo método de supabase/seguranca_contas.sql para pessoas, equipas e departamentos): um trigger antes de
-- gravar. Sem permissão, uma ALTERAÇÃO fica sem efeito (mantém-se o valor antigo, sem erro — assim ninguém vê erros por causa
-- de gravações automáticas da app); CRIAR ou ELIMINAR dá erro.
--
-- NÃO apaga nem altera dados: só cria 2 funções e 3 triggers. Corre tudo numa transação e faz verificações no fim; se alguma
-- falhar, nada fica gravado. As verificações fazem alterações de ensaio e desfazem-nas SEMPRE antes de terminar.
-- Pode correr-se mais do que uma vez.
--
-- ANTES: ter um backup recente (Configurações → Definições → Descarregar backup completo).
-- PRECISA: supabase/seguranca_contas.sql e supabase/acessos_modulo.sql já aplicados.
-- DEPOIS, testar na app:
--   • com uma conta normal: mudar o nome de um tipo de trabalho não tem efeito; o resto da app funciona como antes;
--   • com a conta de Administrador: mudar um tipo de trabalho, um feriado e uma definição continua a funcionar.
-- PARA DESFAZER: ver o fim deste ficheiro.
-- ============================================================================
begin;

-- ---------- 0. Pré-requisitos ----------
do $$
begin
  if to_regprocedure('public.app_e_admin()') is null then
    raise exception 'Falta supabase/seguranca_contas.sql (função app_e_admin).';
  end if;
  if to_regprocedure('public.app_nivel_modulo(text)') is null or to_regclass('public.acessos_modulo') is null then
    raise exception 'Falta supabase/acessos_modulo.sql (função app_nivel_modulo e tabela acessos_modulo).';
  end if;
end $$;

-- ---------- 1. Quem pode configurar cada tabela ----------
create or replace function public.app_pode_configurar(p_tabela text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.app_e_admin(), false) or coalesce(case p_tabela
    when 'tipos_trabalho' then public.app_nivel_modulo('horas') = 'gerir'
    when 'feriados'       then public.app_nivel_modulo('equipa') = 'gerir'
    when 'configuracoes'  then exists (
      select 1 from unnest(array['equipa', 'viaturas', 'horas', 'planeamento']) as m(modulo)
      where public.app_nivel_modulo(m.modulo) = 'gerir')
    else false
  end, false);
$$;
revoke all on function public.app_pode_configurar(text) from public, anon;
grant execute on function public.app_pode_configurar(text) to authenticated, service_role;

-- ---------- 2. O trigger ----------
-- Só se aplica a pedidos da app (com ou sem sessão). Funções do servidor, SQL Editor e service_role passam sempre.
create or replace function public.configuracao_proteger() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  existe boolean;
begin
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') or public.app_pode_configurar(tg_table_name) then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'Sem permissão para eliminar em "%". Pede ao Administrador.', tg_table_name using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    -- a app grava com "inserir ou atualizar": se a linha já existe, é a regra de atualização (abaixo) que decide
    execute format('select exists (select 1 from public.%I where id = $1)', tg_table_name) into existe using new.id;
    if existe then return new; end if;
    raise exception 'Sem permissão para criar em "%". Pede ao Administrador.', tg_table_name using errcode = '42501';
  end if;
  return old;  -- alteração sem permissão: fica tudo como estava
end;
$$;
revoke all on function public.configuracao_proteger() from public, anon, authenticated;

drop trigger if exists a_proteger on public.tipos_trabalho;
create trigger a_proteger before insert or update or delete on public.tipos_trabalho
  for each row execute function public.configuracao_proteger();

drop trigger if exists a_proteger on public.feriados;
create trigger a_proteger before insert or update or delete on public.feriados
  for each row execute function public.configuracao_proteger();

drop trigger if exists a_proteger on public.configuracoes;
create trigger a_proteger before insert or update or delete on public.configuracoes
  for each row execute function public.configuracao_proteger();

-- ---------- 3. Verificações (se alguma falhar, nada disto fica gravado) ----------
-- Tudo o que se grava aqui é desfeito no fim do bloco interior (exceção "fio_reverter"), mesmo quando as verificações passam.
do $$
declare
  uid_admin uuid; uid_normal uuid;
  tipo_id uuid; tipo_nome text; feriado_id uuid; email_rh_antes text;
  n_normal_tipos bigint := 0; normal_mudou_config boolean := false;
  normal_criou_feriado boolean := false; normal_apagou_feriado boolean := false;
  admin_mudou_tipo boolean := false; admin_criou_feriado boolean := false; admin_mudou_config boolean := false;
begin
  select r.auth_user_id into uid_admin from public.recursos r
   where r.acesso = 'admin' and r.auth_user_id is not null and coalesce(r.ativo, true)
     and (r.data_saida is null or r.data_saida >= current_date)
   limit 1;
  select r.auth_user_id into uid_normal from public.recursos r
   where coalesce(r.acesso, '') <> 'admin' and r.auth_user_id is not null and coalesce(r.ativo, true)
     and (r.data_saida is null or r.data_saida >= current_date)
     and not exists (select 1 from public.acessos_modulo a where a.recurso_id = r.id and a.nivel = 'gerir')
   limit 1;
  if uid_admin is null or uid_normal is null then
    raise exception 'verificação: faltam contas de teste (uma de Administrador e uma normal, ativas e com login)';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'a_proteger' and tgrelid = 'public.tipos_trabalho'::regclass)
     or not exists (select 1 from pg_trigger where tgname = 'a_proteger' and tgrelid = 'public.feriados'::regclass)
     or not exists (select 1 from pg_trigger where tgname = 'a_proteger' and tgrelid = 'public.configuracoes'::regclass) then
    raise exception 'verificação: falta algum dos triggers';
  end if;

  select id, nome into tipo_id, tipo_nome from public.tipos_trabalho order by ordem, id limit 1;
  select id into feriado_id from public.feriados order by data, id limit 1;
  select email_rh into email_rh_antes from public.configuracoes where id = 1;

  begin
    -- a) conta normal: alterar não tem efeito; criar e eliminar são recusados
    perform set_config('request.jwt.claims', json_build_object('sub', uid_normal, 'role', 'authenticated')::text, true);
    set local role authenticated;
    update public.tipos_trabalho set nome = nome || ' [verificação]';
    update public.configuracoes set email_rh = 'verificacao@exemplo.pt' where id = 1;
    begin
      insert into public.feriados (data, descricao) values (current_date, 'verificação');
      normal_criou_feriado := true;
    exception when others then null;
    end;
    if feriado_id is not null then
      begin
        delete from public.feriados where id = feriado_id;
        normal_apagou_feriado := found;
      exception when others then null;
      end;
    end if;
    reset role;
    select count(*) into n_normal_tipos from public.tipos_trabalho where nome like '% [verificação]';
    normal_mudou_config := exists (select 1 from public.configuracoes where id = 1 and email_rh = 'verificacao@exemplo.pt');

    -- b) Administrador: alterar e criar continuam a funcionar
    perform set_config('request.jwt.claims', json_build_object('sub', uid_admin, 'role', 'authenticated')::text, true);
    set local role authenticated;
    if tipo_id is not null then
      update public.tipos_trabalho set nome = nome || ' [admin]' where id = tipo_id;
    end if;
    update public.configuracoes set email_rh = 'verificacao.admin@exemplo.pt' where id = 1;
    begin
      insert into public.feriados (data, descricao) values (current_date, 'verificação admin');
      admin_criou_feriado := true;
    exception when others then null;
    end;
    reset role;
    admin_mudou_tipo := tipo_id is null or exists (select 1 from public.tipos_trabalho where id = tipo_id and nome = tipo_nome || ' [admin]');
    admin_mudou_config := not exists (select 1 from public.configuracoes where id = 1)
                          or exists (select 1 from public.configuracoes where id = 1 and email_rh = 'verificacao.admin@exemplo.pt');

    raise exception 'fio_reverter';   -- desfaz TUDO o que este bloco gravou
  exception when raise_exception then
    if sqlerrm <> 'fio_reverter' then raise; end if;
  end;
  perform set_config('request.jwt.claims', '', true);

  -- confirmar que o ensaio não deixou nada para trás
  if exists (select 1 from public.tipos_trabalho where nome like '% [verificação]' or nome like '% [admin]')
     or exists (select 1 from public.feriados where descricao in ('verificação', 'verificação admin'))
     or exists (select 1 from public.configuracoes where id = 1 and email_rh is distinct from email_rh_antes) then
    raise exception 'verificação: o ensaio deixou alterações nos dados';
  end if;

  if n_normal_tipos > 0 then raise exception 'verificação: uma conta normal ainda altera tipos de trabalho'; end if;
  if normal_mudou_config then raise exception 'verificação: uma conta normal ainda altera as configurações'; end if;
  if normal_criou_feriado then raise exception 'verificação: uma conta normal ainda cria feriados'; end if;
  if normal_apagou_feriado then raise exception 'verificação: uma conta normal ainda elimina feriados'; end if;
  if not admin_mudou_tipo then raise exception 'verificação: o Administrador deixou de conseguir alterar tipos de trabalho'; end if;
  if not admin_criou_feriado then raise exception 'verificação: o Administrador deixou de conseguir criar feriados'; end if;
  if not admin_mudou_config then raise exception 'verificação: o Administrador deixou de conseguir alterar as configurações'; end if;

  raise notice 'Permissões fase 1: verificações OK (conta normal bloqueada, Administrador continua a poder).';
end $$;

notify pgrst, 'reload schema';
commit;

-- ============================================================================
-- PARA DESFAZER (repõe as regras de antes; não toca em dados). Copiar para o SQL Editor, sem os "-- " do início:
--
-- begin;
-- drop trigger if exists a_proteger on public.tipos_trabalho;
-- drop trigger if exists a_proteger on public.feriados;
-- drop trigger if exists a_proteger on public.configuracoes;
-- drop function if exists public.configuracao_proteger();
-- drop function if exists public.app_pode_configurar(text);
-- notify pgrst, 'reload schema';
-- commit;
-- ============================================================================
