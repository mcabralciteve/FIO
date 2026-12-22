-- ============================================================================
-- «Proposta enviada» deixa de ser um campo e passa a ser uma ação com pré-requisitos
--
-- Regra (decidida com o utilizador):
--   * Passar uma oportunidade para «Proposta enviada» (ou mais além) exige uma proposta ENVIADA e um orçamento ENVIADO.
--     Faz-se com a ação «Marcar proposta como enviada» (função crm_marcar_proposta_enviada), que põe o orçamento
--     e a proposta como enviados e a oportunidade na etapa, tudo ou nada.
--   * Voltar de «Proposta enviada» (ou mais além) a uma etapa anterior (ex.: Qualificada) ANULA o orçamento enviado e a
--     proposta enviada: ficam no histórico com o estado «Anulado/a», nada se apaga. Para voltar a enviar, reativa-se
--     (anulado/a → rascunho) ou cria-se um orçamento e uma proposta novos.
--
-- O que este ficheiro faz (SÓ ACRESCENTA; não altera nenhuma oportunidade, proposta ou orçamento existente):
--   1. Aceita o estado «anulada» nas propostas e «anulado» nos orçamentos (alarga a verificação dos estados).
--   2. Acrescenta crm_etapas.marco: qual é a etapa «Proposta enviada» de cada tipo (a app nunca usa o nome, porque o
--      Administrador pode renomear etapas). Marca a etapa «Proposta enviada» do tipo Serviços.
--   3. Trigger crm_oportunidade_envio_trg: ao mudar a etapa, recusa a entrada na zona «enviada» sem os pré-requisitos e
--      anula o que foi enviado quando se recua. Não intervém em SQL de manutenção (sem sessão de pessoa).
--   4. Função crm_marcar_proposta_enviada(oportunidade, data): a ação atómica. Idempotente.
-- Seguro de correr mais do que uma vez.
-- ============================================================================

-- 1. Estados «anulada» / «anulado»
alter table public.crm_propostas drop constraint if exists crm_propostas_estado_check;
alter table public.crm_propostas add constraint crm_propostas_estado_check
  check (estado in ('rascunho', 'enviada', 'aceite', 'rejeitada', 'expirada', 'anulada'));
alter table public.crm_orcamentos drop constraint if exists crm_orcamentos_estado_check;
alter table public.crm_orcamentos add constraint crm_orcamentos_estado_check
  check (estado in ('rascunho', 'enviado', 'validado', 'rejeitado', 'anulado'));

-- 2. A etapa «Proposta enviada» de cada tipo
alter table public.crm_etapas add column if not exists marco text;
comment on column public.crm_etapas.marco is 'Marco do funil: proposta_enviada = a etapa em que a proposta já foi enviada ao cliente (a app e o trigger usam isto, não o nome).';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'crm_etapas_marco_check') then
    alter table public.crm_etapas add constraint crm_etapas_marco_check check (marco is null or marco = 'proposta_enviada');
  end if;
end $$;
create unique index if not exists crm_etapas_marco_tipo_idx on public.crm_etapas (tipo_id, marco) where marco is not null;
update public.crm_etapas e set marco = 'proposta_enviada'
  from public.crm_tipos_oportunidade t
 where t.id = e.tipo_id and t.nome = 'Serviços' and e.nome = 'Proposta enviada' and e.categoria = 'aberta' and e.marco is null;

-- 3. Trigger: pré-requisitos ao entrar, anulação ao recuar
create or replace function public.crm_oportunidade_envio() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  m record; n record; o record;
begin
  -- Sem sessão de pessoa (SQL de manutenção, restauro): não intervém.
  if auth.uid() is null then return new; end if;
  if tg_op <> 'UPDATE' or new.etapa_id is not distinct from old.etapa_id then return new; end if;
  select * into m from public.crm_etapas where tipo_id = new.tipo_id and marco = 'proposta_enviada' limit 1;
  if not found then return new; end if;
  select * into n from public.crm_etapas where id = new.etapa_id;
  select * into o from public.crm_etapas where id = old.etapa_id;
  if n.id is null or o.id is null or n.tipo_id <> m.tipo_id or o.tipo_id <> m.tipo_id then return new; end if;

  -- Entra na zona «enviada» (a etapa marcada ou uma em curso depois dela), vindo de uma etapa em curso anterior.
  if n.categoria = 'aberta' and n.ordem >= m.ordem and o.categoria = 'aberta' and o.ordem < m.ordem then
    if not exists (
      select 1 from public.crm_propostas p
       where p.oportunidade_id = new.id and p.estado in ('enviada', 'aceite')
         and exists (select 1 from public.crm_orcamentos oc where oc.proposta_id = p.id and oc.estado in ('enviado', 'validado'))
    ) then
      raise exception 'Para passar a "%" é preciso uma proposta e um orçamento enviados: usa a ação "Marcar proposta como enviada".', m.nome
        using errcode = '23514';
    end if;
  end if;

  -- Recua da zona «enviada» para uma etapa em curso anterior: anula o orçamento e a proposta enviados (nada se apaga).
  if o.categoria = 'aberta' and o.ordem >= m.ordem and n.categoria = 'aberta' and n.ordem < m.ordem then
    update public.crm_orcamentos set estado = 'anulado', atualizado_em = now()
     where estado = 'enviado'
       and proposta_id in (select id from public.crm_propostas where oportunidade_id = new.id and estado <> 'aceite');
    update public.crm_propostas set estado = 'anulada', atualizado_em = now()
     where oportunidade_id = new.id and estado = 'enviada';
  end if;
  return new;
end $$;
revoke all on function public.crm_oportunidade_envio() from public, anon, authenticated;

drop trigger if exists crm_oportunidade_envio_trg on public.crm_oportunidades;
create trigger crm_oportunidade_envio_trg before update on public.crm_oportunidades
  for each row execute function public.crm_oportunidade_envio();

-- 4. A ação: marcar a proposta como enviada (orçamento + proposta + etapa, tudo ou nada)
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
revoke all on function public.crm_marcar_proposta_enviada(uuid, date) from public, anon;
grant execute on function public.crm_marcar_proposta_enviada(uuid, date) to authenticated;

notify pgrst, 'reload schema';
