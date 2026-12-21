-- ============================================================================
-- Verificar as permissões da FASE 1 (supabase/permissoes_fase1.sql) — mostra uma tabela com cada teste e o resultado.
--
-- NÃO altera dados: simula, com contas que já existem, uma pessoa normal e o Administrador a tentar alterar tipos de trabalho,
-- feriados e configurações, e desfaz SEMPRE tudo no fim (mesmo que os testes passem). Não cria nem apaga contas.
-- A tabela de resultados é temporária (só existe nesta ligação). Pode correr-se as vezes que se quiser.
-- Correr no SQL Editor do Supabase; o resultado aparece em baixo, numa tabela.
-- ============================================================================
create temp table if not exists resultado_permissoes (ordem int, teste text, resultado text);
truncate resultado_permissoes;

do $$
declare
  uid_admin uuid; uid_normal uuid; nome_admin text; nome_normal text;
  tipo_id uuid; tipo_nome text; feriado_id uuid; email_rh_antes text; config_antes text;
  r_normal_tipo text := '?'; r_normal_config text := '?'; r_normal_criar text := '?'; r_normal_apagar text := 'sem feriados para testar';
  r_admin_tipo text := '?'; r_admin_config text := '?'; r_admin_criar text := '?';
  triggers int; funcoes int; deixou boolean;
begin
  select count(*) into triggers from pg_trigger
   where tgname = 'a_proteger' and tgrelid in ('public.tipos_trabalho'::regclass, 'public.feriados'::regclass, 'public.configuracoes'::regclass);
  select count(*) into funcoes from pg_proc where proname in ('app_pode_configurar', 'configuracao_proteger');
  insert into resultado_permissoes values (1, 'Triggers da fase 1 instalados (esperado: 3)', case when triggers = 3 then 'OK (3)' else 'FALHOU (' || triggers || ')' end);
  insert into resultado_permissoes values (2, 'Funções da fase 1 instaladas (esperado: 2)', case when funcoes = 2 then 'OK (2)' else 'FALHOU (' || funcoes || ')' end);

  select r.auth_user_id, r.nome into uid_admin, nome_admin from public.recursos r
   where r.acesso = 'admin' and r.auth_user_id is not null and coalesce(r.ativo, true)
     and (r.data_saida is null or r.data_saida >= current_date)
   order by r.nome limit 1;
  select r.auth_user_id, r.nome into uid_normal, nome_normal from public.recursos r
   where coalesce(r.acesso, '') <> 'admin' and r.auth_user_id is not null and coalesce(r.ativo, true)
     and (r.data_saida is null or r.data_saida >= current_date)
     and not exists (select 1 from public.acessos_modulo a where a.recurso_id = r.id and a.nivel = 'gerir')
   order by r.nome limit 1;
  if uid_admin is null or uid_normal is null then
    insert into resultado_permissoes values (3, 'Contas para simular', 'FALHOU: falta uma conta de Administrador ou uma normal (ativas, com login)');
    return;
  end if;
  insert into resultado_permissoes values (3, 'Contas simuladas (nada é alterado nelas)', 'normal: ' || nome_normal || ' · Administrador: ' || nome_admin);

  select id, nome into tipo_id, tipo_nome from public.tipos_trabalho order by ordem, id limit 1;
  select id into feriado_id from public.feriados order by data, id limit 1;
  select email_rh into email_rh_antes from public.configuracoes where id = 1;
  select md5(coalesce(string_agg(t, '|' order by t), '')) into config_antes from (
    select x::text t from public.tipos_trabalho x union all select x::text from public.feriados x union all select x::text from public.configuracoes x) s;

  begin
    -- Pessoa normal
    perform set_config('request.jwt.claims', json_build_object('sub', uid_normal, 'role', 'authenticated')::text, true);
    set local role authenticated;
    if tipo_id is not null then update public.tipos_trabalho set nome = nome || ' [verificação]' where id = tipo_id; end if;
    update public.configuracoes set email_rh = 'verificacao@exemplo.pt' where id = 1;
    begin
      insert into public.feriados (data, descricao) values (current_date, 'verificação');
      r_normal_criar := 'FALHOU: conseguiu criar';
    exception when others then r_normal_criar := 'OK (recusado: ' || sqlerrm || ')';
    end;
    if feriado_id is not null then
      begin
        delete from public.feriados where id = feriado_id;
        r_normal_apagar := case when found then 'FALHOU: conseguiu eliminar' else 'OK (nada eliminado)' end;
      exception when others then r_normal_apagar := 'OK (recusado: ' || sqlerrm || ')';
      end;
    end if;
    reset role;
    r_normal_tipo := case when tipo_id is null then 'sem tipos para testar'
      when exists (select 1 from public.tipos_trabalho where id = tipo_id and nome = tipo_nome) then 'OK (ficou igual)' else 'FALHOU: mudou' end;
    r_normal_config := case when exists (select 1 from public.configuracoes where id = 1 and email_rh = 'verificacao@exemplo.pt')
      then 'FALHOU: mudou' else 'OK (ficou igual)' end;

    -- Administrador
    perform set_config('request.jwt.claims', json_build_object('sub', uid_admin, 'role', 'authenticated')::text, true);
    set local role authenticated;
    if tipo_id is not null then update public.tipos_trabalho set nome = nome || ' [admin]' where id = tipo_id; end if;
    update public.configuracoes set email_rh = 'verificacao.admin@exemplo.pt' where id = 1;
    begin
      insert into public.feriados (data, descricao) values (current_date, 'verificação admin');
      r_admin_criar := 'OK (conseguiu)';
    exception when others then r_admin_criar := 'FALHOU: ' || sqlerrm;
    end;
    reset role;
    r_admin_tipo := case when tipo_id is null then 'sem tipos para testar'
      when exists (select 1 from public.tipos_trabalho where id = tipo_id and nome like '% [admin]') then 'OK (conseguiu)' else 'FALHOU: não mudou' end;
    r_admin_config := case when exists (select 1 from public.configuracoes where id = 1 and email_rh = 'verificacao.admin@exemplo.pt')
      then 'OK (conseguiu)' else 'FALHOU: não mudou' end;

    raise exception 'fio_reverter';   -- desfaz TUDO o que este bloco gravou
  exception when raise_exception then
    if sqlerrm <> 'fio_reverter' then raise; end if;
  end;
  perform set_config('request.jwt.claims', '', true);

  select md5(coalesce(string_agg(t, '|' order by t), '')) <> config_antes into deixou from (
    select x::text t from public.tipos_trabalho x union all select x::text from public.feriados x union all select x::text from public.configuracoes x) s;

  insert into resultado_permissoes values
    (4, 'Pessoa normal altera um tipo de trabalho', r_normal_tipo),
    (5, 'Pessoa normal altera as configurações', r_normal_config),
    (6, 'Pessoa normal cria um feriado', r_normal_criar),
    (7, 'Pessoa normal elimina um feriado', r_normal_apagar),
    (8, 'Administrador altera um tipo de trabalho', r_admin_tipo),
    (9, 'Administrador altera as configurações', r_admin_config),
    (10, 'Administrador cria um feriado', r_admin_criar),
    (11, 'Dados iguais aos de antes do teste', case when deixou then 'FALHOU: ficaram alterações' else 'OK (nada mudou)' end);
end $$;

select teste, resultado from resultado_permissoes order by ordem;
