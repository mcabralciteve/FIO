-- Leads: o acesso passa a ser o do Comercial (CRM), em vez de uma marca "BDT" nas pessoas.
-- Só redefine a função leads_tem_acesso(); não altera dados. A coluna recursos.bdt (criada pela 1.ª versão de leads.sql)
-- deixa de ser usada pela aplicação e fica sem efeito — pode apagar-se mais tarde (nenhuma pessoa foi marcada).
-- Seguro de correr mais de uma vez.
create or replace function public.leads_tem_acesso() returns boolean
language sql stable security definer set search_path = public as $$
  select public.crm_tem_acesso();
$$;
revoke execute on function public.leads_tem_acesso() from public, anon;
grant execute on function public.leads_tem_acesso() to authenticated, service_role;

notify pgrst, 'reload schema';
