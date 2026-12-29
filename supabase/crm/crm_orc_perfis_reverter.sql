-- Volta atrás em crm_orc_perfis.sql: repõe as três funções como estavam. Não aplicado: só para voltar atrás.
-- As tabelas dos perfis ficam (não se apaga nada). Linhas de orçamento já feitas com um perfil mantêm os preços e o custo;
-- esse custo passa a ser visto só por quem vê os custos de toda a gente.
begin;
set local lock_timeout = '5s';

do $$
declare f record; v_hash text; v_n int;
begin
  for f in select * from (values
    ('app_ve_custo_linha_orc', '7d2888c1696b28bd3ac09facc893faf3', '14fec1ff5cf2c5557a1918dd5bb6cd34'),
    ('crm_orc_guardar_custo', '314f5a4f40d85a60e283ea0304bc2234', '2ff57e116d2bdf7c56c0f9d29b99f91f'),
    ('projeto_calcular_horas_orcamento', 'a084275ff59016ee4d61dec6abc5d530', 'be2b9411847ea7a077aa6679204d7cdb')
  ) as v(nome, antes, depois) loop
    select count(*), min(md5(regexp_replace(p.prosrc, '\s', '', 'g'))) into v_n, v_hash
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = f.nome;
    if v_n <> 1 or v_hash not in (f.antes, f.depois) then
      raise exception 'A função % da base não é a que está no repositório: nada foi alterado.', f.nome;
    end if;
  end loop;
end $$;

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

  if not public.crm_pode_editar() then return; end if;
  if not exists (select 1 from public.crm_orc_linhas l join public.crm_orc_areas a on a.id = l.area_id
                 join public.crm_orcamentos o on o.id = a.orcamento_id where l.id = p_linha and o.estado = 'rascunho') then return; end if;

  if p_custo is not null and public.app_ve_custo_linha_orc(p_linha) then
    insert into public.crm_orc_custos (linha_id, custo_hora) values (p_linha, greatest(p_custo, 0))
    on conflict (linha_id) do update set custo_hora = excluded.custo_hora;
    return;
  end if;

  if not coalesce(p_mudou, true) and exists (select 1 from public.crm_orc_custos where linha_id = p_linha) then return; end if;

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

create or replace function public.projeto_calcular_horas_orcamento(p_projeto uuid)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with linhas as (
    select a.orcamento_id, a.ordem as ordem_area, a.id as area_id, l.ordem, l.id, l.descricao, l.recurso_id,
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
                        order by e.oportunidade_id, l.ordem_area, l.area_id, l.ordem, l.id)
  ) end
  from escolhidos e
  join linhas l on l.orcamento_id = e.id and l.horas > 0
$$;

commit;
notify pgrst, 'reload schema';
