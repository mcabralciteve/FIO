-- ============================================================================
-- Uma oportunidade só a altera (ou apaga) o responsável comercial, um superior hierárquico dele ou o administrador
--
-- Regra (decidida com o utilizador):
--   * Superior = team leader da equipa do responsável ou diretor do departamento dele.
--   * Vale também para as propostas, orçamentos, estimativa, serviços e plano de faturação da oportunidade.
--   * Ver continua como antes. Interações, follow-ups e reuniões continuam abertos a quem tem «Editar».
--   * Sem responsável: quem a criou (ou o administrador).
--   * Quem acabou de criar uma oportunidade para outra pessoa tem 10 minutos para completar a gravação (estimativa, serviços, etc.).
--   * O orçamento (conteúdo) também o podem gravar o líder e o diretor das áreas que lá estão. Mudar o estado, criar, apagar ou
--     enviar continua a ser só de quem pode alterar a oportunidade.
--
-- O que faz: só acrescenta funções e políticas de acesso (RESTRICTIVE) e atualiza três funções já existentes. Não altera dados.
-- Depende de crm_so_ver.sql, crm_criado_por.sql, orcamentos_valor_area.sql e crm_proposta_enviada.sql. Seguro de correr mais de uma vez.
-- ============================================================================

-- ---------- Quem é superior de quem ----------
create or replace function public.crm_e_superior_de(p_recurso uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from public.recursos eu
      join public.recursos alvo on alvo.id = p_recurso
      left join public.equipas e on e.id = alvo.equipa_id
     where eu.auth_user_id = auth.uid() and eu.id <> alvo.id
       and (e.lider_id = eu.id
            or exists (select 1 from public.departamentos d where d.diretor_id = eu.id and (d.id = alvo.departamento_id or d.id = e.departamento_id))));
$$;

create or replace function public.crm_pode_alterar(p_responsavel uuid, p_criador uuid, p_criado_em timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.crm_pode_editar() and (
           public.app_e_admin()
        or p_responsavel = public.crm_meu_recurso_id()
        or (p_responsavel is not null and public.crm_e_superior_de(p_responsavel))
        or (p_criador = public.crm_meu_recurso_id() and (p_responsavel is null or p_criado_em > now() - interval '10 minutes'))
  ), false);
$$;

create or replace function public.crm_pode_alterar_op(p_op uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public.crm_pode_alterar(o.responsavel_id, o.criado_por_id, o.criado_em) from public.crm_oportunidades o where o.id = p_op), false);
$$;

create or replace function public.crm_op_da_proposta(p_proposta uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select oportunidade_id from public.crm_propostas where id = p_proposta;
$$;
create or replace function public.crm_op_do_orcamento(p_orcamento uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select p.oportunidade_id from public.crm_orcamentos oc join public.crm_propostas p on p.id = oc.proposta_id where oc.id = p_orcamento;
$$;
create or replace function public.crm_op_da_area(p_area uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select public.crm_op_do_orcamento(orcamento_id) from public.crm_orc_areas where id = p_area;
$$;

create or replace function public.crm_lidera_area_do_orcamento(p_orcamento uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from public.crm_orc_areas a
      join public.equipas e on e.id = a.equipa_id
      left join public.departamentos d on d.id = e.departamento_id
      join public.recursos eu on eu.auth_user_id = auth.uid()
     where a.orcamento_id = p_orcamento and (e.lider_id = eu.id or d.diretor_id = eu.id));
$$;

-- Quem pode gravar o conteúdo de um orçamento (um novo só quem pode alterar a oportunidade da proposta).
create or replace function public.crm_pode_gravar_orcamento(p_orcamento uuid, p_proposta uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.crm_pode_editar() and (
           public.crm_pode_alterar_op(public.crm_op_da_proposta(coalesce((select proposta_id from public.crm_orcamentos where id = p_orcamento), p_proposta)))
        or public.crm_lidera_area_do_orcamento(p_orcamento)
  ), false);
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'crm_e_superior_de(uuid)', 'crm_pode_alterar(uuid, uuid, timestamptz)', 'crm_pode_alterar_op(uuid)', 'crm_op_da_proposta(uuid)',
    'crm_op_do_orcamento(uuid)', 'crm_op_da_area(uuid)', 'crm_lidera_area_do_orcamento(uuid)', 'crm_pode_gravar_orcamento(uuid, uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------- Políticas (somam-se às que já existem: RESTRICTIVE só restringe) ----------
drop policy if exists crm_dono_alterar on public.crm_oportunidades;
create policy crm_dono_alterar on public.crm_oportunidades as restrictive for update
  using (public.crm_pode_alterar(responsavel_id, criado_por_id, criado_em))
  with check ((select public.crm_pode_editar()));   -- passar a oportunidade a outra pessoa é permitido a quem a podia alterar
drop policy if exists crm_dono_apagar on public.crm_oportunidades;
create policy crm_dono_apagar on public.crm_oportunidades as restrictive for delete
  using (public.crm_pode_alterar(responsavel_id, criado_por_id, criado_em));

do $$
declare t record;
begin
  for t in select * from (values
    ('crm_propostas',               'public.crm_pode_alterar_op(oportunidade_id)'),
    ('crm_oportunidade_estimativa', 'public.crm_pode_alterar_op(oportunidade_id)'),
    ('crm_oportunidade_servicos',   'public.crm_pode_alterar_op(oportunidade_id)'),
    ('crm_oportunidade_faturas',    'public.crm_pode_alterar_op(coalesce(oportunidade_id, public.crm_op_da_proposta(proposta_id)))'),
    ('crm_orcamentos',              'public.crm_pode_alterar_op(public.crm_op_da_proposta(proposta_id))'),
    ('crm_orc_areas',               'public.crm_pode_alterar_op(public.crm_op_do_orcamento(orcamento_id))'),
    ('crm_orc_linhas',              'public.crm_pode_alterar_op(public.crm_op_da_area(area_id))')
  ) as v(tabela, regra) loop
    execute format('drop policy if exists crm_dono_inserir on public.%I', t.tabela);
    execute format('drop policy if exists crm_dono_alterar on public.%I', t.tabela);
    execute format('drop policy if exists crm_dono_apagar on public.%I', t.tabela);
    execute format('create policy crm_dono_inserir on public.%I as restrictive for insert with check (%s)', t.tabela, t.regra);
    execute format('create policy crm_dono_alterar on public.%I as restrictive for update using (%s) with check (%s)', t.tabela, t.regra, t.regra);
    execute format('create policy crm_dono_apagar on public.%I as restrictive for delete using (%s)', t.tabela, t.regra);
  end loop;
end $$;

-- ---------- Valor acompanha o orçamento quando quem grava não pode alterar a oportunidade (líder de uma área) ----------
-- Calcula tudo na base (o mesmo critério da app): valor da proposta = orçamento validado, senão a versão mais alta ativa;
-- valor de uma oportunidade em curso = o da proposta aceite, senão o da versão mais alta com valor.
create or replace function public.crm_acertar_valores(p_proposta uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_op uuid; v_valor numeric;
begin
  v_op := public.crm_op_da_proposta(p_proposta);
  if v_op is null then return; end if;
  if not (public.crm_pode_alterar_op(v_op)
          or (public.crm_pode_editar() and exists (select 1 from public.crm_orcamentos o where o.proposta_id = p_proposta and public.crm_lidera_area_do_orcamento(o.id)))) then
    raise exception 'Sem permissão para esta oportunidade.' using errcode = '42501';
  end if;
  update public.crm_propostas p set atualizado_em = now(), valor = coalesce((
      select o.total from public.crm_orcamentos o where o.proposta_id = p.id and o.estado not in ('rejeitado', 'anulado')
       order by (o.estado = 'validado') desc, o.versao desc limit 1), 0)
   where p.id = p_proposta;
  select round(x.total, 2) into v_valor from (
      select p.estado, p.versao, (select o.total from public.crm_orcamentos o where o.proposta_id = p.id and o.estado not in ('rejeitado', 'anulado')
                                   order by (o.estado = 'validado') desc, o.versao desc limit 1) as total
        from public.crm_propostas p where p.oportunidade_id = v_op) x
   where x.total > 0
   order by (x.estado = 'aceite') desc, x.versao desc limit 1;
  if v_valor is null then return; end if;
  update public.crm_oportunidades o set valor_estimado = v_valor, atualizado_em = now()
    from public.crm_etapas e
   where o.id = v_op and e.id = o.etapa_id and e.categoria = 'aberta' and o.valor_estimado is distinct from v_valor;
end $$;
revoke all on function public.crm_acertar_valores(uuid) from public, anon;
grant execute on function public.crm_acertar_valores(uuid) to authenticated;

-- ---------- Funções já existentes, agora com a verificação ----------
create or replace function public.crm_gravar_orcamento(p jsonb)
returns uuid
language plpgsql
set search_path to 'public'
security definer as $$
declare
  v_id uuid := (p->>'id')::uuid;
  v_estado text;
  v_cand boolean := coalesce((p->>'candidatura')::boolean, false);
  v_antes jsonb;
  v_ids_antes uuid[];
  v_valores_antes jsonb;
  v_valor numeric;
  a jsonb;
  l jsonb;
  v_dados jsonb;
  v_lid uuid;
  v_rec uuid;
  v_mudou boolean;
  v_custo numeric;
begin
  if not public.crm_pode_gravar_orcamento(v_id, (p->>'proposta_id')::uuid) then
    raise exception 'Este orçamento só o alteram o responsável comercial da oportunidade, um superior dele, o líder de uma das áreas do orçamento ou o administrador.' using errcode = '42501';
  end if;
  select estado into v_estado from crm_orcamentos where id = v_id;
  if v_estado is not null and v_estado <> 'rascunho' then
    raise exception 'Orçamento %: só um rascunho pode ser alterado (cria uma nova versão).', v_estado using errcode = 'P0001';
  end if;

  -- Como estavam as linhas antes (para saber quais mudaram de consultor/perfil) e quais existiam.
  select coalesce(jsonb_object_agg(x.id::text, jsonb_build_object('r', x.recurso_id, 'p', x.perfil)), '{}'::jsonb), coalesce(array_agg(x.id), '{}'::uuid[])
    into v_antes, v_ids_antes
  from (select li.id, li.recurso_id, li.dados->>'perfil' as perfil
        from crm_orc_linhas li join crm_orc_areas ar on ar.id = li.area_id where ar.orcamento_id = v_id) x;

  -- O valor que cada área tinha (as áreas apagam-se e voltam a inserir-se, com os mesmos ids).
  select coalesce(jsonb_object_agg(ar.id::text, ar.valor), '{}'::jsonb) into v_valores_antes
  from crm_orc_areas ar where ar.orcamento_id = v_id and ar.valor is not null;

  -- A margem já não se grava (revela os custos): fica o valor que lá estiver (0 nos orçamentos novos).
  insert into crm_orcamentos (id, proposta_id, versao, modelo, titulo, estado, validade_dias, aluguer_saida, custo_km, total, margem, notas, criado_por, atualizado_em)
  values (v_id, (p->>'proposta_id')::uuid, coalesce((p->>'versao')::int, 1), case when p->>'modelo' = 'academia' then 'academia' else 'servicos' end,
          coalesce(p->>'titulo', ''), 'rascunho',
          coalesce((p->>'validade_dias')::int, 30), coalesce((p->>'aluguer_saida')::numeric, 45), coalesce((p->>'custo_km')::numeric, 0.16),
          coalesce((p->>'total')::numeric, 0), 0, coalesce(p->>'notas', ''),
          nullif(p->>'criado_por', '')::uuid, now())
  on conflict (id) do update set
    titulo = excluded.titulo, validade_dias = excluded.validade_dias, aluguer_saida = excluded.aluguer_saida, custo_km = excluded.custo_km,
    total = excluded.total, notas = excluded.notas, atualizado_em = now();

  -- Áreas e linhas: apaga e volta a inserir (os ids mantêm-se; os custos protegidos não se apagam aqui).
  delete from crm_orc_areas where orcamento_id = v_id;
  for a in select * from jsonb_array_elements(coalesce(p->'areas', '[]'::jsonb)) loop
    -- (greatest() ignora nulos: por isso o «se» explícito)
    if nullif(a->>'valor', '') is not null then v_valor := greatest((a->>'valor')::numeric, 0);
    else v_valor := (v_valores_antes->>(a->>'id'))::numeric; end if;
    insert into crm_orc_areas (id, orcamento_id, equipa_id, nome, ordem, custos_especificos, valor)
    values ((a->>'id')::uuid, v_id, nullif(a->>'equipa_id', '')::uuid, coalesce(a->>'nome', ''), coalesce((a->>'ordem')::int, 0),
            coalesce((a->>'custos_especificos')::numeric, 0), v_valor);
    for l in select * from jsonb_array_elements(coalesce(a->'linhas', '[]'::jsonb)) loop
      v_lid := (l->>'id')::uuid;
      v_rec := nullif(l->>'recurso_id', '')::uuid;
      v_dados := coalesce(l->'dados', '{}'::jsonb);
      -- O custo enviado (se houver) sai do JSON; nas candidaturas o valor/hora é o próprio custo, por isso também sai.
      v_custo := nullif(v_dados->>'custo_hora', '')::numeric;
      v_dados := v_dados - 'custo_hora';
      if v_cand and l->>'seccao' in ('consultoria', 'formacao', 'deslocacao') then
        if v_custo is null then v_custo := nullif(v_dados->>'valor_hora', '')::numeric; end if;
        v_dados := v_dados - 'valor_hora';
      end if;
      insert into crm_orc_linhas (id, area_id, seccao, ordem, descricao, recurso_id, dados)
      values (v_lid, (a->>'id')::uuid, l->>'seccao', coalesce((l->>'ordem')::int, 0), coalesce(l->>'descricao', ''), v_rec, v_dados);

      if l->>'seccao' in ('consultoria', 'formacao', 'deslocacao') then
        v_mudou := not (v_antes ? v_lid::text)
                   or (v_antes->v_lid::text->>'r') is distinct from (v_rec::text)
                   or (v_antes->v_lid::text->>'p') is distinct from (v_dados->>'perfil');
        perform public.crm_orc_guardar_custo(v_lid, v_custo, v_mudou);
      end if;
    end loop;
  end loop;

  perform public.crm_orc_limpar_custos(v_ids_antes);
  return v_id;
end;
$$;

create or replace function public.crm_orc_definir_valores_areas(p_orcamento uuid, p_valores jsonb)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_n integer;
begin
  if not public.crm_pode_editar() then
    raise exception 'Sem permissão para editar o CRM.' using errcode = '42501';
  end if;
  if not public.crm_pode_alterar_op(public.crm_op_do_orcamento(p_orcamento)) then
    raise exception 'Só o responsável comercial da oportunidade, um superior dele ou o administrador a podem alterar.' using errcode = '42501';
  end if;
  update public.crm_orc_areas ar
     set valor = greatest(0, (p_valores->>(ar.id::text))::numeric)
   where ar.orcamento_id = p_orcamento
     and p_valores ? (ar.id::text)
     and nullif(p_valores->>(ar.id::text), '') is not null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

create or replace function public.crm_marcar_proposta_enviada(p_oportunidade uuid, p_data date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  op record; m record; cur record; p record; oc record;
  v_data date; v_dias int;
begin
  if not (select public.crm_pode_editar()) then
    raise exception 'Sem permissão para alterar o CRM.' using errcode = '42501';
  end if;
  select * into op from public.crm_oportunidades where id = p_oportunidade for update;
  if not found then raise exception 'Oportunidade não encontrada.'; end if;
  if not public.crm_pode_alterar_op(p_oportunidade) then
    raise exception 'Só o responsável comercial da oportunidade, um superior dele ou o administrador a podem alterar.' using errcode = '42501';
  end if;
  select * into m from public.crm_etapas where tipo_id = op.tipo_id and marco = 'proposta_enviada' limit 1;
  if not found then raise exception 'Este tipo de oportunidade não tem uma etapa de proposta enviada.'; end if;

  -- A proposta em vigor: a aceite; senão a de versão mais alta que esteja ativa (rascunho ou enviada).
  select * into p from public.crm_propostas
   where oportunidade_id = op.id and estado in ('rascunho', 'enviada', 'aceite')
   order by (estado = 'aceite') desc, versao desc limit 1;
  if not found then raise exception 'A oportunidade não tem nenhuma proposta ativa (cria uma, ou reativa uma anulada).'; end if;
  -- O orçamento: o validado; senão o de versão mais alta que esteja ativo (rascunho ou enviado).
  select * into oc from public.crm_orcamentos
   where proposta_id = p.id and estado in ('rascunho', 'enviado', 'validado')
   order by (estado = 'validado') desc, versao desc limit 1;
  if not found then raise exception 'A proposta não tem nenhum orçamento ativo (cria um, ou reativa um anulado).'; end if;

  v_dias := coalesce(oc.validade_dias, 30);
  v_data := coalesce(case when p.estado in ('enviada', 'aceite') then p.data_envio end, p_data, current_date);
  if oc.estado = 'rascunho' then
    update public.crm_orcamentos set estado = 'enviado', atualizado_em = now() where id = oc.id;
  end if;
  if p.estado = 'rascunho' then
    update public.crm_propostas set estado = 'enviada', data_envio = v_data, atualizado_em = now(),
           data_validade = case when data_validade is null or data_validade < v_data then v_data + v_dias else data_validade end
     where id = p.id;
  end if;
  -- Só avança a oportunidade que ainda estava antes da etapa marcada (nunca recua uma que já está mais à frente, ganha ou perdida).
  select * into cur from public.crm_etapas where id = op.etapa_id;
  if cur.categoria = 'aberta' and cur.ordem < m.ordem then
    update public.crm_oportunidades set etapa_id = m.id, data_fecho = null, motivo_perda_id = null, motivo_perda_notas = '', atualizado_em = now()
     where id = op.id;
  end if;
  return jsonb_build_object('oportunidade', op.id, 'proposta', p.id, 'orcamento', oc.id, 'etapa', m.id, 'data_envio', v_data);
end $$;

notify pgrst, 'reload schema';
