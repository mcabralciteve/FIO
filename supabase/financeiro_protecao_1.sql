-- =====================================================================
-- Financeiro (Acompanhamento e Previsão) — PROTEÇÃO NA BASE DE DADOS, parte 1: as faturas dos projetos
-- (só cria/substitui funções e políticas; não apaga nem altera nenhum dado; seguro correr mais de uma vez)
--
-- Regra (decidida pelo Administrador):
--   * Administrador e quem tem o Financeiro em «Gerir»: tudo.
--   * Diretor de departamento: toda a organização.
--   * Líder de equipa («team leader»): os projetos do DEPARTAMENTO da sua área (e os da sua equipa se não houver departamento).
--   * Gestor de projeto: as faturas dos projetos que gere (a Faturação vive em Projetos).
--   * Os outros: nada. Um projeto sem equipa só o vêem o Administrador, «Gerir», os diretores e o seu gestor.
--
-- O que muda para quem não tem acesso: deixa de conseguir LER as faturas (nem pela app, nem por outra via com a chave pública).
-- O que NÃO muda: nada se apaga; a app continua igual para quem tem acesso.
--
-- Antes de correr: fazer um backup completo (Configurações → Backup → «Descarregar backup»).
-- =====================================================================

-- 1) O nível do Financeiro de quem está autenticado (função própria: não toca em app_nivel_modulo, que outras partes da app usam).
--    Ordem: Administrador = gerir → exceção guardada em acessos_modulo → por omissão, diretor e líder de equipa = ver, os outros = nao.
create or replace function public.app_nivel_financeiro()
returns text
language sql
stable
security definer
set search_path to 'public'
as $function$
  with eu as (
    select r.id, r.acesso from public.recursos r where r.auth_user_id = auth.uid() limit 1
  )
  select case
    when not public.app_conta_ativa() then 'nao'
    when not exists (select 1 from eu) then 'nao'
    when (select acesso from eu) = 'admin' then 'gerir'
    else coalesce(
      (select a.nivel from public.acessos_modulo a where a.recurso_id = (select id from eu) and a.modulo = 'financeiro'),
      case when exists (select 1 from public.departamentos d where d.diretor_id = (select id from eu))
             or exists (select 1 from public.equipas e where e.lider_id = (select id from eu))
           then 'ver' else 'nao' end)
  end;
$function$;

-- 2) «Posso ver o dinheiro desta equipa?» (a equipa é a do projeto).
create or replace function public.app_ve_financas_equipa(p_equipa uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  with eu as (
    select r.id from public.recursos r where r.auth_user_id = auth.uid() limit 1
  )
  select public.app_conta_ativa() and (
    public.app_e_admin()
    or public.app_nivel_financeiro() = 'gerir'
    or (
      public.app_nivel_financeiro() in ('ver', 'editar')
      and (
        -- diretor de departamento: a organização toda
        exists (select 1 from public.departamentos d where d.diretor_id = (select id from eu))
        -- líder: o departamento da(s) equipa(s) que lidera (ou só a equipa, se não tiver departamento)
        or (p_equipa is not null and exists (
              select 1 from public.equipas e
              where e.id = p_equipa
                and (e.lider_id = (select id from eu)
                     or (e.departamento_id is not null and e.departamento_id in (
                           select e2.departamento_id from public.equipas e2
                           where e2.lider_id = (select id from eu) and e2.departamento_id is not null))))
        )
      )
    )
  );
$function$;

-- 3) «Posso ver o dinheiro deste projeto?»: pela equipa do projeto, ou por ser o seu gestor.
create or replace function public.app_ve_financas_projeto(p_projeto uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select public.app_conta_ativa() and exists (
    select 1 from public.projetos p
    where p.id = p_projeto
      and (
        public.app_ve_financas_equipa(p.equipa_id)
        or exists (
          select 1 from public.recursos r
          where r.auth_user_id = auth.uid()
            and (p.gestor_id = r.id or coalesce(p.gestor_ids, '[]'::jsonb) ? r.id::text)
        )
      )
  );
$function$;

grant execute on function public.app_nivel_financeiro() to authenticated;
grant execute on function public.app_ve_financas_equipa(uuid) to authenticated;
grant execute on function public.app_ve_financas_projeto(uuid) to authenticated;

-- 4) As faturas: só quem pode ver o dinheiro do projeto lê e escreve (antes: qualquer conta ativa).
drop policy if exists autenticados_acesso_total on public.faturas;
drop policy if exists faturas_financas on public.faturas;
create policy faturas_financas on public.faturas
  for all
  using ((select public.app_ve_financas_projeto(projeto_id)))
  with check ((select public.app_ve_financas_projeto(projeto_id)));

-- 5) gravar_filhos_projeto: igual a antes, mas só mexe nas faturas quem as pode ver. Sem isto, quem edita as tarefas de um projeto
--    sem acesso ao dinheiro (e que, por isso, recebeu a lista de faturas vazia) apagava-as sem querer ao gravar.
create or replace function public.gravar_filhos_projeto(p_projeto_id uuid, p_tarefas jsonb, p_tarefa_recursos jsonb, p_faturas jsonb, p_pontos_situacao jsonb, p_proximos_passos jsonb)
returns void
language plpgsql
set search_path to 'public'
as $function$
declare
  v_ligacoes jsonb;
  v_faturas boolean := public.app_ve_financas_projeto(p_projeto_id);
begin
  -- Os registos de horas apontam para a tarefa por id (registos.tarefa_id, "on delete set null").
  -- Como as tarefas do projeto são apagadas e recriadas (com os MESMOS ids) a cada gravação, sem
  -- isto cada gravação de um projeto desligava TODOS os seus registos das tarefas — e bastava
  -- depois renomear uma tarefa para as horas deixarem de aparecer nela. Guarda-se a ligação antes
  -- de apagar e repõe-se no fim, para as tarefas que continuam a existir.
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'tarefa_id', r.tarefa_id)), '[]'::jsonb)
    into v_ligacoes
  from registos r join tarefas t on t.id = r.tarefa_id
  where t.projeto_id = p_projeto_id;

  -- Ordem de apagar: "proximos_passos" antes de "pontos_situacao" (referencia-o), e antes de
  -- "tarefas" (também o referencia) — nunca deixa uma FK pendurada, mesmo por um instante.
  delete from proximos_passos where projeto_id = p_projeto_id;
  delete from pontos_situacao where projeto_id = p_projeto_id;
  if v_faturas then
    delete from faturas where projeto_id = p_projeto_id;
  end if;
  delete from tarefas where projeto_id = p_projeto_id; -- cascata: apaga também tarefa_recursos

  -- Tarefas em duas fases (como já era do lado da app): parent_id fica de fora na primeira
  -- inserção porque pode referenciar outra tarefa do mesmo lote, ainda por criar.
  insert into tarefas (id, projeto_id, parent_id, nome, ordem, inicio, fim, progresso, predecessores, negrito, italico, cor, modo_data, prog_auto)
  select
    (x->>'id')::uuid, p_projeto_id, null, x->>'nome', coalesce((x->>'ordem')::int, 0),
    (x->>'inicio')::date, (x->>'fim')::date, coalesce((x->>'progresso')::int, 0),
    coalesce(x->'predecessores', '[]'::jsonb),
    coalesce((x->>'negrito')::boolean, false), coalesce((x->>'italico')::boolean, false), x->>'cor',
    case when x->>'modo_data' in ('auto', 'fixa') then x->>'modo_data' else null end,
    coalesce((x->>'prog_auto')::boolean, false)
  from jsonb_array_elements(coalesce(p_tarefas, '[]'::jsonb)) as x;

  update tarefas t set parent_id = (x->>'parent_id')::uuid
  from jsonb_array_elements(coalesce(p_tarefas, '[]'::jsonb)) as x
  where t.id = (x->>'id')::uuid and x->>'parent_id' is not null;

  insert into tarefa_recursos (tarefa_id, recurso_id, horas)
  select (x->>'tarefa_id')::uuid, (x->>'recurso_id')::uuid, nullif(x->>'horas', '')::numeric
  from jsonb_array_elements(coalesce(p_tarefa_recursos, '[]'::jsonb)) as x;

  if v_faturas then
    insert into faturas (id, projeto_id, data_prevista, tipo, percentagem, valor, emitida, data_emissao, emitido_por, numero_registo, rubricas)
    select
      (x->>'id')::uuid, p_projeto_id, nullif(x->>'data_prevista', '')::date, x->>'tipo',
      coalesce((x->>'percentagem')::numeric, 0), coalesce((x->>'valor')::numeric, 0), coalesce((x->>'emitida')::boolean, false),
      nullif(x->>'data_emissao', '')::date, coalesce(x->>'emitido_por', ''), coalesce(x->>'numero_registo', ''),
      case when jsonb_typeof(x->'rubricas') = 'array' then x->'rubricas' else null end
    from jsonb_array_elements(coalesce(p_faturas, '[]'::jsonb)) as x;
  end if;

  insert into pontos_situacao (id, projeto_id, data, feedback, criado_por, criado_em)
  select
    (x->>'id')::uuid, p_projeto_id, (x->>'data')::date, coalesce(x->>'feedback', ''),
    nullif(x->>'criado_por', '')::uuid, coalesce((x->>'criado_em')::timestamptz, now())
  from jsonb_array_elements(coalesce(p_pontos_situacao, '[]'::jsonb)) as x;

  insert into proximos_passos (id, projeto_id, tarefa_id, ponto_situacao_id, responsavel_id, data_prevista, data_real,
    descricao, estado, notas, fechado, fechado_em, criado_por, criado_em, atualizado_em)
  select
    (x->>'id')::uuid, p_projeto_id, nullif(x->>'tarefa_id', '')::uuid, nullif(x->>'ponto_situacao_id', '')::uuid,
    nullif(x->>'responsavel_id', '')::uuid, nullif(x->>'data_prevista', '')::date, nullif(x->>'data_real', '')::date,
    x->>'descricao', coalesce(x->>'estado', 'aberto'), coalesce(x->>'notas', ''), coalesce((x->>'fechado')::boolean, false),
    nullif(x->>'fechado_em', '')::timestamptz, nullif(x->>'criado_por', '')::uuid,
    coalesce((x->>'criado_em')::timestamptz, now()), coalesce((x->>'atualizado_em')::timestamptz, now())
  from jsonb_array_elements(coalesce(p_proximos_passos, '[]'::jsonb)) as x;

  -- Repõe a ligação registo -> tarefa (só se a tarefa ainda existir; uma tarefa apagada de propósito
  -- deixa os registos sem tarefa, como sempre, mas as horas continuam no total do projeto).
  update registos r set tarefa_id = (l->>'tarefa_id')::uuid
  from jsonb_array_elements(v_ligacoes) as l
  where r.id = (l->>'id')::uuid and r.tarefa_id is null
    and exists (select 1 from tarefas t where t.id = (l->>'tarefa_id')::uuid);
end;
$function$;
