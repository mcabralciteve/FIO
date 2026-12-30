-- ============================================================================
-- Férias só em anos abertos: ninguém regista férias num ano cujo registo anual não esteja aberto no seu departamento.
--
-- Precisa de supabase/ausencias_pedidos.sql.
-- SÓ ACRESCENTA uma função e um gatilho em "ausencias". Não altera nenhuma ausência, tabela, função ou política existente.
--   - Vale para férias novas e para mudar as datas ou o tipo de umas férias. Um período em dois anos precisa dos dois abertos.
--   - Dias que já eram férias da pessoa podem ficar (ex.: tirar um dia do meio, que parte o período em dois).
--   - Não vale para aprovar, recusar ou retirar, nem para as férias que já lá estão, nem para os outros tipos de ausência.
--   - O diretor do departamento e o Administrador podem sempre registar.
-- Seguro de correr mais do que uma vez.
-- ============================================================================

create or replace function public.ferias_exigir_ano_aberto() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_dep uuid;
  v_ano integer;
begin
  if new.tipo !~* 'f[eé]ria' then return new; end if;
  if auth.uid() is null then return new; end if;      -- reposição de cópias e SQL Editor
  -- A app reenvia linhas que já existem (ex.: ao mudar as notas): se as datas e o tipo são os mesmos, não é um registo novo.
  if exists (select 1 from public.ausencias a where a.id = new.id and a.recurso_id = new.recurso_id
             and a.data_inicio = new.data_inicio and a.data_fim = new.data_fim and a.tipo = new.tipo) then
    return new;
  end if;
  v_dep := public.ausencias_departamento(new.recurso_id);
  if public.ausencias_dirijo(v_dep) then return new; end if;
  -- O primeiro dia útil num ano por abrir que ainda não era férias desta pessoa.
  select extract(year from d)::integer into v_ano
    from generate_series(new.data_inicio::timestamp, new.data_fim::timestamp, interval '1 day') d
    where extract(isodow from d) < 6
      and not exists (select 1 from public.feriados f where f.data = d::date)
      and not exists (select 1 from public.ferias_processos p where p.departamento_id = v_dep and p.ano = extract(year from d)::integer and p.fechado_em is null)
      and not exists (select 1 from public.ausencias a where a.recurso_id = new.recurso_id and a.tipo ~* 'f[eé]ria' and a.estado <> 'rejeitada'
                      and d::date between a.data_inicio and a.data_fim)
      -- Férias por decidir que este mesmo pedido está a substituir: a linha já saiu de "ausencias", mas o pedido guarda as datas.
      and not exists (select 1 from public.ausencias_pedidos q cross join lateral jsonb_array_elements(q.linhas) y
                      where q.recurso_id = new.recurso_id and q.estado = 'substituido' and q.xmin = pg_current_xact_id()::xid
                        and y->>'acao' = 'marcar' and y->>'tipo' ~* 'f[eé]ria'
                        and d::date between (y->>'dataInicio')::date and (y->>'dataFim')::date)
    order by d limit 1;
  if v_ano is not null then
    raise exception 'O registo de férias de % não está aberto. Fala com o diretor do departamento.', v_ano using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.ferias_exigir_ano_aberto() from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'ferias_ano_aberto' and tgrelid = 'public.ausencias'::regclass) then
    create trigger ferias_ano_aberto before insert or update of recurso_id, tipo, data_inicio, data_fim on public.ausencias
      for each row execute function public.ferias_exigir_ano_aberto();
  end if;
end $$;
