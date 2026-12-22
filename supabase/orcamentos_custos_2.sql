-- =====================================================================
-- Orçamentos — PROTEÇÃO DO CUSTO POR HORA, parte 2: esvazia os custos que ainda estavam no JSON das linhas e a margem gravada
-- (idempotente: seguro correr mais de uma vez; a parte 1 — orcamentos_custos_1.sql — tem de estar aplicada)
--
-- A parte 1 copiou o custo de cada linha de horas para crm_orc_custos (tabela protegida) e a gravação nova já não escreve custos
-- no JSON. Aqui limpam-se os orçamentos antigos:
--   * dados.custo_hora sai de todas as linhas (o gatilho crm_orc_linhas_sem_custo já o faz em qualquer gravação);
--   * dados.valor_hora sai das linhas de horas das candidaturas de I&D (taxa_financiamento > 0): aí o valor/hora é o próprio custo
--     (a app volta a pô-lo, em memória, a quem vê o custo — ver Orcamentos.aplicarCustos);
--   * crm_orcamentos.margem passa a 0 e um gatilho mantém-na a 0 (a margem revelava o custo/hora num orçamento com uma só pessoa).
-- Só limpa DEPOIS de conferir que a cópia está completa e igual; se não estiver, pára sem alterar nada.
--
-- Antes de correr: backup completo (Configurações → Backup).
-- =====================================================================

do $$
declare
  v_sem_copia int;
  v_difere int;
  v_cand_difere int;
begin
  if to_regclass('public.crm_orc_custos') is null then
    raise exception 'Falta correr primeiro supabase/orcamentos_custos_1.sql (a tabela crm_orc_custos não existe).';
  end if;

  select count(*) into v_sem_copia
  from public.crm_orc_linhas l
  where l.seccao in ('consultoria', 'formacao', 'deslocacao')
    and not exists (select 1 from public.crm_orc_custos c where c.linha_id = l.id);

  select count(*) into v_difere
  from public.crm_orc_linhas l join public.crm_orc_custos c on c.linha_id = l.id
  where nullif(l.dados->>'custo_hora', '') is not null
    and abs(c.custo_hora - (l.dados->>'custo_hora')::numeric) > 0.001;

  select count(*) into v_cand_difere
  from public.crm_orc_linhas l
  join public.crm_orc_areas a on a.id = l.area_id
  join public.crm_orcamentos o on o.id = a.orcamento_id
  join public.crm_orc_custos c on c.linha_id = l.id
  where o.taxa_financiamento > 0 and l.seccao in ('consultoria', 'formacao', 'deslocacao')
    and nullif(l.dados->>'valor_hora', '') is not null
    and abs(c.custo_hora - (l.dados->>'valor_hora')::numeric) > 0.001;

  if v_sem_copia > 0 or v_difere > 0 or v_cand_difere > 0 then
    raise exception 'Nada foi alterado: % linha(s) de horas sem cópia protegida, % com custo diferente da cópia, % candidatura(s) com valor/hora diferente da cópia. Volta a correr a parte 1 e confere.',
      v_sem_copia, v_difere, v_cand_difere;
  end if;
end $$;

-- 1) Custos fora do JSON
update public.crm_orc_linhas set dados = dados - 'custo_hora' where dados ? 'custo_hora';

update public.crm_orc_linhas l set dados = l.dados - 'valor_hora'
from public.crm_orc_areas a, public.crm_orcamentos o
where a.id = l.area_id and o.id = a.orcamento_id
  and o.taxa_financiamento > 0 and l.seccao in ('consultoria', 'formacao', 'deslocacao')
  and l.dados ? 'valor_hora';

-- 2) Margem: a 0 e sempre a 0 (o gatilho que recalcula as horas do projeto não precisa de correr por causa disto)
alter table public.crm_orcamentos disable trigger projeto_horas_apos_orcamento;
update public.crm_orcamentos set margem = 0 where margem <> 0;
alter table public.crm_orcamentos enable trigger projeto_horas_apos_orcamento;

create or replace function public.crm_orcamentos_sem_margem()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  new.margem := 0;
  return new;
end;
$function$;
drop trigger if exists crm_orcamentos_sem_margem on public.crm_orcamentos;
create trigger crm_orcamentos_sem_margem before insert or update on public.crm_orcamentos
  for each row execute function public.crm_orcamentos_sem_margem();

notify pgrst, 'reload schema';
