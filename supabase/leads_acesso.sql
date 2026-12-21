-- Leads: o acesso passa a ser o do Comercial (CRM), em vez de uma marca "BDT" nas pessoas.
-- Só redefine a função leads_tem_acesso(); não altera dados. A coluna recursos.bdt (criada pela 1.ª versão de leads.sql)
-- deixa de ser usada pela aplicação. Foi apagada em 2026-12-21 (migração "retirar_bdt": nenhuma pessoa estava marcada; a função
-- app_nivel_modulo e a regra de acessos_modulo deixaram também de mencionar o BDT).
-- Seguro de correr mais de uma vez.
create or replace function public.leads_tem_acesso() returns boolean
language sql stable security definer set search_path = public as $$
  select public.crm_tem_acesso();
$$;
revoke execute on function public.leads_tem_acesso() from public, anon;
grant execute on function public.leads_tem_acesso() to authenticated, service_role;

notify pgrst, 'reload schema';
