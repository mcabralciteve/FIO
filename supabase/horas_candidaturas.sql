-- ============================================================================
-- Registo de horas em candidaturas de I&D (na prática, uma oportunidade de I&D do CRM)
--
-- Precisa de supabase/registo_comercial.sql, supabase/seguranca_contas.sql e supabase/crm/crm_referencia_candidatura.sql.
-- SÓ ACRESCENTA uma coluna e uma função nova. Não altera nenhum tipo, registo, função ou política existente:
--   tipos_trabalho.candidatura        quando marcada, o registo de horas deste tipo exige escolher uma candidatura.
--                                     Fica desmarcada em todos; marca-se em Configurações → Horas → Tipos de trabalho.
--   registo_candidaturas_opcoes()     só leitura, para quem não tem acesso ao Comercial: as candidaturas em curso da sua
--                                     área (oportunidade da equipa, ou com a equipa num orçamento), com título, cliente
--                                     e referência. Nunca valores nem contactos.
-- A ligação fica nas colunas que já existem em "registos" (crm_conta_id, crm_oportunidade_id, oportunidade_texto).
-- Seguro de correr mais do que uma vez.
-- ============================================================================
alter table public.tipos_trabalho add column if not exists candidatura boolean not null default false;

create or replace function public.registo_candidaturas_opcoes()
returns jsonb
language sql stable security definer set search_path = public
as $$
  with eu as (
    select r.equipa_id from public.recursos r
    where r.auth_user_id = auth.uid() and r.equipa_id is not null and public.app_conta_ativa()
    limit 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', o.id, 'conta_id', o.conta_id, 'titulo', o.titulo,
      'cliente', coalesce(c.nome, ''), 'referencia', coalesce(o.referencia_candidatura, '')) order by lower(o.titulo)), '[]'::jsonb)
  from public.crm_oportunidades o
  cross join eu
  join public.crm_etapas e on e.id = o.etapa_id and e.categoria = 'aberta'
  join public.crm_tipos_oportunidade t on t.id = o.tipo_id and t.nome ~* 'i\s*&\s*d|investiga'
  left join public.crm_contas c on c.id = o.conta_id
  where o.equipa_id = eu.equipa_id
    or exists (
      select 1 from public.crm_propostas p
      join public.crm_orcamentos oc on oc.proposta_id = p.id
      join public.crm_orc_areas a on a.orcamento_id = oc.id
      where p.oportunidade_id = o.id and a.equipa_id = eu.equipa_id);
$$;

revoke all on function public.registo_candidaturas_opcoes() from public, anon;
grant execute on function public.registo_candidaturas_opcoes() to authenticated, service_role;

notify pgrst, 'reload schema';
