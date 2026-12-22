-- =====================================================================
-- Orçamentos — PREÇO FINAL DE CADA ÁREA (para repartir o valor da oportunidade por área na Previsão, Capacidade e Forecast)
-- (só cria uma coluna nova e substitui a gravação do orçamento; não apaga nem altera nada nos orçamentos; seguro correr mais de uma vez)
--
-- Hoje a base só guarda o TOTAL do orçamento (crm_orcamentos.total); o preço de cada área só existe no cálculo da app. Com esta coluna,
-- quando uma oportunidade tem orçamento, o valor de cada área vem do orçamento (e não da Estimativa).
--
-- 1) crm_orc_areas.valor: preço final da área (€). Nulo = ainda não calculado (a app usa então as proporções da Estimativa).
-- 2) crm_gravar_orcamento: passa a gravar o valor de cada área que a app envia. Quem não vê o custo de alguma linha não consegue calcular
--    o preço dessa área (a app envia nulo): nesse caso fica o valor que já lá estava (nunca se apaga nem se inventa).
-- 3) crm_orc_definir_valores_areas: preenche só a coluna «valor» das áreas de UM orçamento, em qualquer estado (os orçamentos enviados
--    ou validados não se podem regravar). Serve para os orçamentos que já existem; só quem edita o CRM a pode usar.
--
-- O preço de uma área é preço de venda (já faz parte do total do orçamento, que todo o CRM vê), não é custo.
-- =====================================================================

-- 1) A coluna
alter table public.crm_orc_areas add column if not exists valor numeric;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'crm_orc_areas_valor_nao_negativo') then
    alter table public.crm_orc_areas add constraint crm_orc_areas_valor_nao_negativo check (valor is null or valor >= 0);
  end if;
end $$;

-- 2) A gravação do orçamento (igual à atual, mais o valor de cada área: o enviado, ou o que já lá estava)
create or replace function public.crm_gravar_orcamento(p jsonb)
returns uuid
language plpgsql
set search_path to 'public'
as $$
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
grant execute on function public.crm_gravar_orcamento(jsonb) to authenticated;

-- 3) Preencher o valor das áreas de um orçamento que já existe (qualquer estado). p_valores: { "<id da área>": valor, … }.
--    Só toca na coluna «valor», só em áreas desse orçamento, só quem edita o CRM. Devolve quantas áreas atualizou.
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
  update public.crm_orc_areas ar
     set valor = greatest(0, (p_valores->>(ar.id::text))::numeric)
   where ar.orcamento_id = p_orcamento
     and p_valores ? (ar.id::text)
     and nullif(p_valores->>(ar.id::text), '') is not null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.crm_orc_definir_valores_areas(uuid, jsonb) from public;
grant execute on function public.crm_orc_definir_valores_areas(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';
