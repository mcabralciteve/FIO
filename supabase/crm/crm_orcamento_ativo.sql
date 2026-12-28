-- ============================================================================
-- Orçamento Ativo: no máximo um por proposta. Aplicado em produção a 2026-12-28.
--
-- O que faz:
--   1. Acrescenta a coluna crm_orcamentos.ativo (falso em todos os orçamentos que já existem).
--   2. Acrescenta um índice que impede dois ativos na mesma proposta.
--   3. Acrescenta a função crm_orcamento_ativar: marca um orçamento como Ativo e desmarca o anterior, de uma só vez.
--   4. Redefine três funções para darem preferência ao Ativo. A ordem passa a ser: o validado, o Ativo, a versão mais alta.
-- Correr isto não altera nenhum registo: enquanto ninguém marcar um orçamento como Ativo, as três funções escolhem o mesmo que hoje.
--
-- Antes de mudar seja o que for, confirma que as três funções da base são as que se conhecem do repositório; se alguma for
-- diferente, para com um erro e não muda nada. Corre tudo numa transação. Seguro de correr mais de uma vez.
-- Voltar atrás: crm_orcamento_ativo_reverter.sql
-- ============================================================================
begin;
set local lock_timeout = '5s';   -- se alguém estiver a gravar, desiste em vez de bloquear a app

do $$
declare f record; v_hash text; v_n int;
begin
  for f in select * from (values
    ('crm_marcar_proposta_enviada', 'f5e22786bfea70daebedd53745591b32', '5a1d8015ad2042ead147f93d5c3a69a1'),
    ('crm_acertar_valores', '2ea06ceb8deb0139ee274e955a975a13', 'e10d7a391d6e32d19bd48933ebd74013'),
    ('projeto_calcular_horas_orcamento', '73a52c6b09d911be61ee5933a18e9ae6', 'be2b9411847ea7a077aa6679204d7cdb')
  ) as v(nome, antes, depois) loop
    select count(*), min(md5(regexp_replace(p.prosrc, '\s', '', 'g'))) into v_n, v_hash
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = f.nome;
    if v_n <> 1 or v_hash not in (f.antes, f.depois) then
      raise exception 'A função % da base não é a que está no repositório: nada foi alterado.', f.nome;
    end if;
  end loop;
end $$;

-- ---------- 1 e 2. Coluna e índice ----------
alter table public.crm_orcamentos add column if not exists ativo boolean not null default false;
comment on column public.crm_orcamentos.ativo is 'O orçamento que vale para a proposta (no máximo um). É uma marca à parte do estado. Muda-se com crm_orcamento_ativar.';
create unique index if not exists crm_orcamentos_um_ativo on public.crm_orcamentos(proposta_id) where ativo;

-- ---------- 3. Marcar como Ativo (função nova) ----------
create or replace function public.crm_orcamento_ativar(p_orcamento uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_proposta uuid; v_estado text; v_anterior uuid;
begin
  select proposta_id into v_proposta from public.crm_orcamentos where id = p_orcamento;
  if not found then raise exception 'Orçamento não encontrado.'; end if;
  if not public.crm_pode_alterar_op(public.crm_op_da_proposta(v_proposta)) then
    raise exception 'Só o responsável comercial da oportunidade, um superior dele ou o administrador a podem alterar.' using errcode = '42501';
  end if;
  perform 1 from public.crm_propostas where id = v_proposta for update;   -- duas pessoas ao mesmo tempo: uma espera pela outra
  select estado into v_estado from public.crm_orcamentos where id = p_orcamento;
  if v_estado in ('rejeitado', 'anulado') then raise exception 'Um orçamento % não pode ser o Ativo.', v_estado; end if;
  if exists (select 1 from public.crm_orcamentos where proposta_id = v_proposta and estado = 'validado' and id <> p_orcamento) then
    raise exception 'A proposta já tem um orçamento validado (adjudicado): é esse que vale.';
  end if;
  select id into v_anterior from public.crm_orcamentos where proposta_id = v_proposta and ativo and id <> p_orcamento;
  update public.crm_orcamentos set ativo = false, atualizado_em = now() where id = v_anterior;
  update public.crm_orcamentos set ativo = true, atualizado_em = now() where id = p_orcamento and not ativo;
  perform public.crm_acertar_valores(v_proposta);   -- o valor da proposta e da oportunidade em curso acompanham
  return jsonb_build_object('orcamento', p_orcamento, 'anterior', v_anterior);
end $$;
revoke all on function public.crm_orcamento_ativar(uuid) from public, anon;
grant execute on function public.crm_orcamento_ativar(uuid) to authenticated;

-- ---------- 4. As três funções que já existem (só muda a ordem de escolha do orçamento; as permissões mantêm-se) ----------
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
  -- O orçamento: o validado; senão o Ativo; sem nenhum marcado, o de versão mais alta em rascunho ou enviado.
  select * into oc from public.crm_orcamentos
   where proposta_id = p.id and estado in ('rascunho', 'enviado', 'validado')
   order by (estado = 'validado') desc, ativo desc, versao desc limit 1;
  if not found then raise exception 'A proposta não tem nenhum orçamento em rascunho ou enviado (cria um, ou reativa um anulado).'; end if;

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
       order by (o.estado = 'validado') desc, o.ativo desc, o.versao desc limit 1), 0)
   where p.id = p_proposta;
  select round(x.total, 2) into v_valor from (
      select p.estado, p.versao, (select o.total from public.crm_orcamentos o where o.proposta_id = p.id and o.estado not in ('rejeitado', 'anulado')
                                   order by (o.estado = 'validado') desc, o.ativo desc, o.versao desc limit 1) as total
        from public.crm_propostas p where p.oportunidade_id = v_op) x
   where x.total > 0
   order by (x.estado = 'aceite') desc, x.versao desc limit 1;
  if v_valor is null then return; end if;
  update public.crm_oportunidades o set valor_estimado = v_valor, atualizado_em = now()
    from public.crm_etapas e
   where o.id = v_op and e.id = o.etapa_id and e.categoria = 'aberta' and o.valor_estimado is distinct from v_valor;
end $$;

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
