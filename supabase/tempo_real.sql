-- ============================================================================
-- Atualização automática (tempo real): a app recarrega sozinha quando outra pessoa grava alguma coisa
--
-- NÃO cria tabelas, NÃO altera nem apaga nenhum dado. Só junta tabelas que já existem à publicação
-- "supabase_realtime", para o Supabase Realtime avisar a app (js/tempo-real.js) quando uma linha muda.
-- Seguro de correr mais do que uma vez: salta as tabelas que já lá estão e as que ainda não existem.
--
-- Os avisos respeitam a RLS: cada pessoa só é avisada das linhas que já tem permissão para ler.
-- O aviso só diz "esta tabela mudou"; a app volta a ler os dados pelo caminho de sempre.
--
-- Para desligar mais tarde (só se for preciso): alter publication supabase_realtime drop table public.<tabela>;
-- ============================================================================

do $$
declare
  t text;
  tabelas text[] := array[
    -- estado principal (js/sync.js)
    'projetos', 'recursos', 'equipas', 'departamentos', 'tipos_trabalho', 'feriados', 'ausencias',
    'registos', 'reservas_viatura', 'historico_equipas', 'pessoas_substituicoes', 'configuracoes', 'tarefa_comentarios',
    'ausencias_pedidos', 'ferias_processos',
    -- CRM (js/crm/crm.js)
    'crm_tipos_oportunidade', 'crm_etapas', 'crm_motivos_perda', 'crm_contas', 'crm_contactos', 'crm_oportunidades',
    'crm_propostas', 'crm_interacoes', 'crm_tarefas', 'crm_oportunidade_faturas', 'crm_orcamentos'
  ];
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array tabelas loop
    if to_regclass('public.' || t) is not null
       and not exists (select 1 from pg_publication_tables
                       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
      raise notice 'Tempo real ligado: %', t;
    end if;
  end loop;
end $$;

-- Verificação (só lê): que tabelas estão a avisar a app
-- select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' order by 1;
