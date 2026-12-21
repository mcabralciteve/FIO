-- =====================================================================
-- Financeiro — PROTEÇÃO NA BASE DE DADOS, parte 5: esvaziar o custo antigo em `recursos` e `cargos`
-- (só depois de financeiro_protecao_4.sql aplicado e conferido: `recursos_custos` e `cargos_custos` têm a cópia de tudo)
--
-- 1) Gatilhos que põem recursos.preco_custo = 0 e cargos.preco_custo = null em qualquer gravação (uma página antiga, ainda aberta,
--    não volta a pôr o custo numa tabela que toda a gente lê).
-- 2) Esvazia o que lá estava. Só o faz se as tabelas protegidas tiverem a cópia igual (nunca perde o custo).
-- As colunas não se apagam; o custo passa a viver só nas tabelas protegidas.
-- Antes de correr: backup completo (Configurações → Backup).
-- =====================================================================

create or replace function public.custo_antigo_a_zero()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if tg_table_name = 'recursos' then new.preco_custo := 0; else new.preco_custo := null; end if;
  return new;
end;
$function$;

drop trigger if exists z_sem_custo on public.recursos;
create trigger z_sem_custo before insert or update on public.recursos for each row execute function public.custo_antigo_a_zero();
drop trigger if exists z_sem_custo on public.cargos;
create trigger z_sem_custo before insert or update on public.cargos for each row execute function public.custo_antigo_a_zero();

do $$
begin
  if (select count(*) from public.recursos r left join public.recursos_custos c on c.recurso_id = r.id
        where c.recurso_id is null or c.preco_custo is distinct from r.preco_custo) = 0
     and (select count(*) from public.cargos r left join public.cargos_custos c on c.cargo_id = r.id
        where c.cargo_id is null or c.preco_custo is distinct from r.preco_custo) = 0 then
    update public.recursos set preco_custo = 0 where preco_custo <> 0;
    update public.cargos set preco_custo = null where preco_custo is not null;
  else
    raise exception 'As tabelas de custos não têm a cópia completa: nada foi esvaziado.';
  end if;
end $$;
