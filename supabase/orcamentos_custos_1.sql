-- =====================================================================
-- Orçamentos — PROTEÇÃO DO CUSTO POR HORA, parte 1: tabela protegida + gravação nova (não apaga nem altera nada nos orçamentos)
-- (só cria coisas novas e COPIA os custos atuais; seguro correr mais de uma vez)
--
-- Problema: ao montar um orçamento, o custo/hora de cada consultor era COPIADO para a linha (crm_orc_linhas.dados.custo_hora), que
-- qualquer pessoa com acesso ao CRM lê — o que deitava abaixo a proteção de recursos_custos (financeiro_protecao_4.sql).
-- Nas candidaturas de I&D o valor/hora é o próprio custo (dados.valor_hora = dados.custo_hora), por isso também sai dali.
--
-- Solução (mesmo padrão das partes anteriores): o custo de cada linha vive em crm_orc_custos, só legível por quem pode ver o custo
-- dessa pessoa (ou do perfil/equipa da linha). A gravação do orçamento (crm_gravar_orcamento) passa a:
--   * tirar custo_hora (e, nas candidaturas, valor_hora) do JSON da linha e guardá-lo na tabela protegida;
--   * a quem NÃO vê o custo de uma linha, nunca deixar escrever nem apagar esse custo (mantém o que lá está; numa linha nova ou com
--     outro consultor, vai buscar o custo atual às tabelas protegidas);
--   * deixar de gravar a margem do orçamento (revela custos; a app calcula-a para quem os vê).
-- Esta parte NÃO esvazia os custos que ainda estão nos JSON (parte 2, depois de tudo conferido e com backup).
--
-- Antes de correr: backup completo (Configurações → Backup).
-- =====================================================================

-- 1) «Posso ver o custo desta linha de orçamento?» (a linha pode já não existir: então só o Administrador)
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
        )
    )
  );
$function$;
grant execute on function public.app_ve_custo_linha_orc(uuid) to authenticated;

-- 2) Tabela protegida (sem chave estrangeira: a gravação apaga e volta a criar as linhas com os mesmos ids)
create table if not exists public.crm_orc_custos (
  linha_id   uuid primary key,
  custo_hora numeric not null default 0
);
alter table public.crm_orc_custos enable row level security;
drop policy if exists oc_ler on public.crm_orc_custos;
create policy oc_ler on public.crm_orc_custos for select using ((select public.app_ve_custo_linha_orc(linha_id)));
-- sem políticas de escrita: só as funções abaixo (security definer) escrevem
revoke all on public.crm_orc_custos from anon;
revoke all on public.crm_orc_custos from authenticated;
grant select on public.crm_orc_custos to authenticated;

-- 3) Guarda o custo de UMA linha (chamada pela gravação do orçamento, na mesma transação)
--    p_custo: o que a app enviou (null = não enviou: a pessoa não o via, ou é uma app antiga)
--    p_mudou: a linha é nova ou mudou de consultor/perfil desde a última gravação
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
  elsif v_perfil ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    select coalesce(round(avg(rc.preco_custo), 2), 0) into v_custo
    from public.recursos r join public.recursos_custos rc on rc.recurso_id = r.id
    where r.equipa_id = v_perfil::uuid and r.ativo is not false and coalesce(rc.preco_custo, 0) > 0;
  end if;
  insert into public.crm_orc_custos (linha_id, custo_hora) values (p_linha, coalesce(v_custo, 0))
  on conflict (linha_id) do update set custo_hora = excluded.custo_hora;
end;
$function$;
revoke all on function public.crm_orc_guardar_custo(uuid, numeric, boolean) from public;
revoke all on function public.crm_orc_guardar_custo(uuid, numeric, boolean) from anon;
grant execute on function public.crm_orc_guardar_custo(uuid, numeric, boolean) to authenticated;

-- 4) Custos de linhas que já não existem (apagadas na edição)
create or replace function public.crm_orc_limpar_custos(p_ids uuid[])
returns void
language sql
security definer
set search_path to 'public'
as $function$
  delete from public.crm_orc_custos c
  where c.linha_id = any (p_ids) and not exists (select 1 from public.crm_orc_linhas l where l.id = c.linha_id);
$function$;
revoke all on function public.crm_orc_limpar_custos(uuid[]) from public;
revoke all on function public.crm_orc_limpar_custos(uuid[]) from anon;
grant execute on function public.crm_orc_limpar_custos(uuid[]) to authenticated;

-- 5) Rede de segurança: nenhuma linha guarda custo_hora no JSON, venha de onde vier (a app antiga, SQL à mão…)
create or replace function public.crm_orc_linhas_sem_custo()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if new.dados ? 'custo_hora' then new.dados := new.dados - 'custo_hora'; end if;
  return new;
end;
$function$;
drop trigger if exists crm_orc_linhas_sem_custo on public.crm_orc_linhas;
create trigger crm_orc_linhas_sem_custo before insert or update on public.crm_orc_linhas
  for each row execute function public.crm_orc_linhas_sem_custo();

-- 6) A gravação do orçamento (tudo ou nada). Continua a correr com os direitos de quem grava (a RLS do CRM aplica-se), mas o custo
--    passa pelas funções protegidas acima. Payload novo: { v: 2, candidatura: bool, … } (sem «v», assume-se uma app antiga).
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
    insert into crm_orc_areas (id, orcamento_id, equipa_id, nome, ordem, custos_especificos)
    values ((a->>'id')::uuid, v_id, nullif(a->>'equipa_id', '')::uuid, coalesce(a->>'nome', ''), coalesce((a->>'ordem')::int, 0),
            coalesce((a->>'custos_especificos')::numeric, 0));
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

-- 7) Copia os custos atuais para a tabela protegida (só onde ainda não há linha). Toda a linha de horas passa a ter a sua
--    linha na tabela (0 se nunca teve custo): assim «sem linha visível» quer dizer «não tens acesso».
insert into public.crm_orc_custos (linha_id, custo_hora)
select l.id,
       coalesce(nullif(l.dados->>'custo_hora', '')::numeric,
                case when o.taxa_financiamento > 0 then nullif(l.dados->>'valor_hora', '')::numeric end, 0)
from public.crm_orc_linhas l
join public.crm_orc_areas a on a.id = l.area_id
join public.crm_orcamentos o on o.id = a.orcamento_id
where l.seccao in ('consultoria', 'formacao', 'deslocacao')
on conflict (linha_id) do nothing;

notify pgrst, 'reload schema';
