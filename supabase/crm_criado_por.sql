-- ============================================================================
-- Oportunidades: quem criou (e quando), escrito pelo servidor e não editável
--
-- SÓ ACRESCENTA duas colunas, uma função e um trigger. Não altera nenhuma oportunidade existente (as antigas ficam sem
-- autor registado; a data de criação já lá estava).
--   crm_oportunidades.criado_por_id     ficha (recurso) de quem criou
--   crm_oportunidades.criado_por_nome   nome de quem criou, guardado em texto
-- O trigger preenche-os na criação e repõe sempre os valores originais (e o criado_em) numa alteração.
-- Seguro de correr mais do que uma vez.
-- ============================================================================
alter table public.crm_oportunidades add column if not exists criado_por_id uuid;
alter table public.crm_oportunidades add column if not exists criado_por_nome text not null default '';
comment on column public.crm_oportunidades.criado_por_nome is 'Quem criou a oportunidade (escrito pelo servidor, não editável).';

create or replace function public.crm_oportunidade_autor() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_recurso uuid;
  v_nome text;
begin
  -- Sem sessão de pessoa (SQL de manutenção, restauro): não intervém.
  if auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' then
    new.criado_em := old.criado_em;
    new.criado_por_id := old.criado_por_id;
    new.criado_por_nome := old.criado_por_nome;
    return new;
  end if;
  select r.id, r.nome into v_recurso, v_nome from public.recursos r where r.auth_user_id = auth.uid() limit 1;
  new.criado_em := now();
  new.criado_por_id := v_recurso;
  new.criado_por_nome := coalesce(nullif(btrim(v_nome), ''), 'Utilizador sem ficha');
  return new;
end $$;
revoke all on function public.crm_oportunidade_autor() from public, anon, authenticated;

drop trigger if exists crm_oportunidade_autor_trg on public.crm_oportunidades;
create trigger crm_oportunidade_autor_trg before insert or update on public.crm_oportunidades
  for each row execute function public.crm_oportunidade_autor();

notify pgrst, 'reload schema';
