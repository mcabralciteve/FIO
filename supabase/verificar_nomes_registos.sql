-- ============================================================================
-- Verificação ANTES da fase 2 das permissões (horas). SÓ LÊ: não altera nada. Pode correr-se as vezes que se quiser.
--
-- As horas (tabela registos) estão ligadas à pessoa pelo NOME (registos.pessoa = recursos.nome). Para as regras da fase 2
-- serem seguras é preciso saber:
--   1) se há pessoas com o mesmo nome (então o nome não identifica a pessoa e a regra tem de ser outra);
--   2) quantas horas têm um nome que já não corresponde a ninguém (essas ficam só para o Administrador e o gestor do projeto);
--   3) quantas horas têm projeto ligado só pelo código interno (sem projeto_id).
-- Mostra uma tabela com cada verificação e o número encontrado.
-- ============================================================================
select 'Nomes repetidos em Pessoas (tem de ser 0)' as verificacao,
       count(*)::text as resultado,
       coalesce(string_agg(nome || ' (' || n || 'x)', ', '), '') as detalhe
  from (select lower(trim(nome)) as nome, count(*) as n from public.recursos group by lower(trim(nome)) having count(*) > 1) d
union all
select 'Registos de horas com nome que não existe em Pessoas',
       count(*)::text,
       coalesce((select string_agg(distinct x.pessoa, ', ') from (
          select r2.pessoa from public.registos r2
           where not exists (select 1 from public.recursos p where lower(trim(p.nome)) = lower(trim(r2.pessoa))) limit 50) x), '')
  from public.registos r
 where not exists (select 1 from public.recursos p where lower(trim(p.nome)) = lower(trim(r.pessoa)))
union all
select 'Registos de horas com nome escrito de forma diferente (maiúsculas/espaços)',
       count(*)::text, ''
  from public.registos r
 where not exists (select 1 from public.recursos p where p.nome = r.pessoa)
   and exists (select 1 from public.recursos p where lower(trim(p.nome)) = lower(trim(r.pessoa)))
union all
select 'Registos de horas ligados a projeto só pelo código interno (sem projeto_id)',
       count(*)::text, ''
  from public.registos r
 where r.projeto_id is null and coalesce(r.projeto_id_interno, '') <> ''
union all
select 'Total de registos de horas', count(*)::text, '' from public.registos
union all
select 'Projetos com mais do que um gestor', count(*)::text, ''
  from public.projetos where jsonb_typeof(gestor_ids) = 'array' and jsonb_array_length(gestor_ids) > 1;
