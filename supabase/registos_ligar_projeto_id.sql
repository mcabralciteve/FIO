-- ============================================================================
-- Liga ao projeto (projeto_id) as horas antigas que só tinham o código interno (projeto_id_interno).
--
-- Porquê: as regras da fase 2 das permissões identificam o projeto das horas pelo projeto_id. Sem ele, o
-- gestor desse projeto deixava de ver essas horas. A app já grava sempre o projeto_id; estes são registos antigos.
-- Verificado a 2026-12-21 (supabase/verificar_nomes_registos.sql): 124 registos, todos com código de um projeto existente.
--
-- O que faz: só preenche projeto_id onde está VAZIO e só quando o código corresponde a UM único projeto.
-- Não apaga nada nem muda nenhum valor já preenchido. Pode correr-se mais de uma vez (da segunda já não muda nada).
-- Aplicar à mão no SQL Editor, depois de confirmar que há um backup recente.
-- ============================================================================
begin;

with unicos as (
  select id_interno, min(id::text)::uuid as projeto_id
    from public.projetos
   where coalesce(id_interno, '') <> ''
   group by id_interno
  having count(*) = 1
)
update public.registos r
   set projeto_id = u.projeto_id
  from unicos u
 where r.projeto_id is null
   and coalesce(r.projeto_id_interno, '') <> ''
   and r.projeto_id_interno = u.id_interno;

commit;

-- Verificação: tem de dar 0 (registos que ainda têm só o código interno).
select count(*) as registos_ainda_sem_projeto_id
  from public.registos
 where projeto_id is null and coalesce(projeto_id_interno, '') <> '';
