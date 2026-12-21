-- Observatório I&D (módulo próprio): Interesses de I&D e Calls de financiamento deixam de seguir as regras do CRM e passam a seguir
-- o nível de cada pessoa no módulo «Observatório I&D» (Configurações → Pessoas → Acessos por módulo).
--
--   Sem acesso — não vê interesses, calls nem temas.
--   Ver        — lê interesses, calls e temas.
--   Editar     — lê e escreve (regista, altera, apaga) interesses e calls, os de qualquer pessoa.
--   Gerir      — o que o Editar faz + altera os temas de I&D.
--   O Administrador tem sempre «Gerir» (app_nivel_modulo já o devolve).
--
-- O QUE FAZ (só acrescenta, exceto as regras das 4 tabelas, que são redefinidas):
--   1) a lista de módulos de `acessos_modulo` passa a aceitar 'observatorio';
--   2) 3 funções novas: obs_tem_acesso(), obs_pode_editar(), obs_pode_gerir() (usam app_nivel_modulo, que NÃO se altera);
--   3) regras novas em crm_temas, crm_interesses, crm_calls e crm_call_correspondencias.
-- NÃO apaga nem altera dados. Efeito: quem hoje regista ou vê interesses sem ter o Observatório deixa de os ver (os dados ficam
-- guardados). O gatilho crm_interesses_proteger e as funções do CRM não se alteram.
-- Pode correr-se de novo. Correr depois de acessos_modulo.sql, crm_interesses.sql e crm_calls.sql.
--
-- VOLTAR ATRÁS (se fosse preciso): correr de novo crm_interesses.sql e crm_calls.sql repõe as regras de antes.

-- ---------- 1) O módulo novo na lista de exceções ----------
alter table public.acessos_modulo drop constraint if exists acessos_modulo_modulo_check;
alter table public.acessos_modulo add constraint acessos_modulo_modulo_check check (modulo in
  ('comercial','planeamento','equipa','horas','financeiro','viaturas','ativos','configuracoes','observatorio'));

-- ---------- 2) Funções de acesso ----------
-- Sem exceção guardada, app_nivel_modulo('observatorio') devolve null (e 'gerir' ao Administrador): vale 'nao'.
create or replace function public.obs_nivel()
returns text language sql stable security definer set search_path to 'public' as $$
  select coalesce(public.app_nivel_modulo('observatorio'), 'nao');
$$;

create or replace function public.obs_tem_acesso()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.app_conta_ativa() and public.obs_nivel() in ('ver','editar','gerir');
$$;

create or replace function public.obs_pode_editar()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.app_conta_ativa() and public.obs_nivel() in ('editar','gerir');
$$;

create or replace function public.obs_pode_gerir()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.app_conta_ativa() and public.obs_nivel() = 'gerir';
$$;

revoke execute on function public.obs_nivel() from public, anon;
revoke execute on function public.obs_tem_acesso() from public, anon;
revoke execute on function public.obs_pode_editar() from public, anon;
revoke execute on function public.obs_pode_gerir() from public, anon;
grant execute on function public.obs_nivel() to authenticated, service_role;
grant execute on function public.obs_tem_acesso() to authenticated, service_role;
grant execute on function public.obs_pode_editar() to authenticated, service_role;
grant execute on function public.obs_pode_gerir() to authenticated, service_role;

-- ---------- 3) Regras das tabelas ----------
-- Temas: lê quem tem o Observatório; altera quem o gere (o Administrador incluído).
drop policy if exists crm_temas_ler on public.crm_temas;
drop policy if exists crm_temas_admin on public.crm_temas;
create policy crm_temas_ler on public.crm_temas for select using ((select public.obs_tem_acesso()));
create policy crm_temas_admin on public.crm_temas for all
  using ((select public.obs_pode_gerir())) with check ((select public.obs_pode_gerir()));

-- Interesses: lê quem tem o Observatório; escreve quem o edita (qualquer interesse).
drop policy if exists crm_interesses_ler on public.crm_interesses;
drop policy if exists crm_interesses_inserir on public.crm_interesses;
drop policy if exists crm_interesses_alterar on public.crm_interesses;
drop policy if exists crm_interesses_apagar on public.crm_interesses;
create policy crm_interesses_ler on public.crm_interesses for select using ((select public.obs_tem_acesso()));
create policy crm_interesses_inserir on public.crm_interesses for insert with check ((select public.obs_pode_editar()));
create policy crm_interesses_alterar on public.crm_interesses for update
  using ((select public.obs_pode_editar())) with check ((select public.obs_pode_editar()));
create policy crm_interesses_apagar on public.crm_interesses for delete using ((select public.obs_pode_editar()));

-- Calls e decisões do radar: o mesmo.
do $$
declare t text;
begin
  foreach t in array array['crm_calls', 'crm_call_correspondencias'] loop
    execute format('drop policy if exists crm_ler on public.%I', t);
    execute format('drop policy if exists crm_inserir on public.%I', t);
    execute format('drop policy if exists crm_alterar on public.%I', t);
    execute format('drop policy if exists crm_apagar on public.%I', t);
    execute format('create policy crm_ler on public.%I for select using ((select public.obs_tem_acesso()))', t);
    execute format('create policy crm_inserir on public.%I for insert with check ((select public.obs_pode_editar()))', t);
    execute format('create policy crm_alterar on public.%I for update using ((select public.obs_pode_editar())) with check ((select public.obs_pode_editar()))', t);
    execute format('create policy crm_apagar on public.%I for delete using ((select public.obs_pode_editar()))', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
