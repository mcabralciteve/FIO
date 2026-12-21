-- ============================================================================
-- CRM: nas oportunidades de I&D não há proposta mas sim CANDIDATURA, com uma referência atribuída pelo sistema
-- (CAND-AAAA-NNN na oportunidade; cada candidatura acrescenta o nº da versão: CAND-2026-001-01).
--
-- SÓ ACRESCENTA: uma coluna, um contador por ano e dois triggers. Não altera dados existentes: a referência é
-- atribuída quando uma candidatura é gravada. Seguro de correr mais do que uma vez.
-- A referência fica em crm_propostas.referencia_giaf (é o campo "referência" da proposta em toda a aplicação).
-- Sem sessão de pessoa (SQL de manutenção, restauro de cópia de segurança) os triggers não intervêm.
-- ============================================================================

alter table public.crm_oportunidades add column if not exists referencia_candidatura text;
create unique index if not exists crm_oportunidades_ref_candidatura_uidx
  on public.crm_oportunidades(referencia_candidatura) where referencia_candidatura is not null;
comment on column public.crm_oportunidades.referencia_candidatura is 'Referência da candidatura (I&D), atribuída pelo sistema: CAND-AAAA-NNN. Não muda depois de atribuída.';

create table if not exists public.crm_ref_contadores (ano int primary key, ultimo int not null default 0);
alter table public.crm_ref_contadores enable row level security;
-- Sem políticas: ninguém lê nem escreve a partir da aplicação; só o trigger (security definer).
revoke all on public.crm_ref_contadores from anon, authenticated;
grant all on public.crm_ref_contadores to service_role;

create or replace function public.crm_proposta_ref_candidatura() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_ref text;
  v_id boolean;
  v_ano int;
  v_max int;
  v_n int;
begin
  if auth.uid() is null then return new; end if;

  select o.referencia_candidatura, coalesce(t.nome, '') ~* 'i\s*&\s*d|investiga'
    into v_ref, v_id
    from public.crm_oportunidades o
    left join public.crm_tipos_oportunidade t on t.id = o.tipo_id
   where o.id = new.oportunidade_id
     for update of o;
  if not coalesce(v_id, false) then return new; end if;

  if v_ref is null then
    v_ano := extract(year from now() at time zone 'Europe/Lisbon')::int;
    select coalesce(max(substring(referencia_candidatura from '^CAND-\d{4}-(\d+)$')::int), 0) into v_max
      from public.crm_oportunidades where referencia_candidatura like 'CAND-' || v_ano || '-%';
    insert into public.crm_ref_contadores as c (ano, ultimo) values (v_ano, v_max + 1)
      on conflict (ano) do update set ultimo = greatest(c.ultimo, v_max) + 1
      returning c.ultimo into v_n;
    v_ref := 'CAND-' || v_ano || '-' || lpad(v_n::text, greatest(3, length(v_n::text)), '0');
    update public.crm_oportunidades set referencia_candidatura = v_ref where id = new.oportunidade_id;
  end if;

  new.referencia_giaf := v_ref || '-' || lpad(greatest(coalesce(new.versao, 1), 1)::text, greatest(2, length(greatest(coalesce(new.versao, 1), 1)::text)), '0');
  return new;
end $$;
revoke all on function public.crm_proposta_ref_candidatura() from public, anon, authenticated;

drop trigger if exists crm_proposta_ref_candidatura_trg on public.crm_propostas;
create trigger crm_proposta_ref_candidatura_trg before insert or update on public.crm_propostas
  for each row execute function public.crm_proposta_ref_candidatura();

-- A referência é do sistema: depois de atribuída não muda, venha o que vier do ecrã.
create or replace function public.crm_oportunidade_ref_fixa() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.referencia_candidatura is not null then new.referencia_candidatura := old.referencia_candidatura; end if;
  return new;
end $$;
revoke all on function public.crm_oportunidade_ref_fixa() from public, anon, authenticated;

drop trigger if exists crm_oportunidade_ref_fixa_trg on public.crm_oportunidades;
create trigger crm_oportunidade_ref_fixa_trg before update on public.crm_oportunidades
  for each row execute function public.crm_oportunidade_ref_fixa();

notify pgrst, 'reload schema';
