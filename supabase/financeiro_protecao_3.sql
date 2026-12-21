-- =====================================================================
-- Financeiro — PROTEÇÃO NA BASE DE DADOS, parte 3: esvaziar as colunas antigas de `projetos`
-- (só depois de financeiro_protecao_2.sql aplicado e conferido: a tabela `projetos_financeiro` tem a cópia de tudo)
--
-- 1) Um gatilho passa a pôr valor_vendido = 0 e orcamento_base = null em qualquer gravação de `projetos`
--    (assim uma página antiga, ainda aberta, não volta a pôr o dinheiro numa tabela que toda a gente lê).
-- 2) Esvazia o que lá estava (o valor vendido e o orçamento base já estão em projetos_financeiro, lidos só por quem tem direitos).
-- As colunas não se apagam (a app e as páginas antigas continuam a gravar sem erro); o dinheiro passa a viver só na tabela protegida.
-- Antes de correr: backup completo (Configurações → Backup) e confirmar que `projetos_financeiro` tem as mesmas linhas.
-- =====================================================================

create or replace function public.projetos_sem_dinheiro()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  new.valor_vendido := 0;
  new.orcamento_base := null;
  return new;
end;
$function$;

drop trigger if exists projetos_sem_dinheiro on public.projetos;
create trigger projetos_sem_dinheiro
  before insert or update on public.projetos
  for each row execute function public.projetos_sem_dinheiro();

-- Só esvazia se a tabela protegida tiver a cópia (nunca perde o dinheiro).
do $$
begin
  if (select count(*) from public.projetos p where not exists (select 1 from public.projetos_financeiro f where f.projeto_id = p.id)) = 0
     and (select count(*) from public.projetos p join public.projetos_financeiro f on f.projeto_id = p.id
          where (p.valor_vendido <> 0 or p.orcamento_base is not null)
            and (p.valor_vendido is distinct from f.valor_vendido or p.orcamento_base is distinct from f.orcamento_base)) = 0 then
    update public.projetos set valor_vendido = 0, orcamento_base = null where valor_vendido <> 0 or orcamento_base is not null;
  else
    raise exception 'projetos_financeiro não tem a cópia completa: nada foi esvaziado.';
  end if;
end $$;
