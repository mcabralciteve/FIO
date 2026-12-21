-- Retira o módulo Leads (piloto): as leads passam a ser oportunidades na etapa Lead do funil.
-- As tabelas estavam vazias (0 leads); só tinham as listas iniciais. Aplicado em 2026-12-21 (migração retirar_leads).
drop table if exists public.leads;
drop table if exists public.leads_listas;
drop function if exists public.leads_proteger();
drop function if exists public.leads_tem_acesso();
notify pgrst, 'reload schema';
