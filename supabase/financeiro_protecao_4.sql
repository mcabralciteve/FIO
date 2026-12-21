-- =====================================================================
-- Financeiro — PROTEÇÃO NA BASE DE DADOS, parte 4: o custo por hora de cada pessoa (e de cada cargo)
-- (só cria coisas novas e COPIA os valores atuais; não apaga nem altera nada em `recursos`/`cargos`; seguro correr mais de uma vez)
--
-- O custo por hora revela salários. Passa para tabelas próprias; o preço de venda (a tarifa das propostas) fica onde está.
-- Quem lê o custo de uma pessoa:
--   * Administrador e quem tem o Financeiro em «Gerir»;
--   * quem tem o Comercial atribuído de forma EXPLÍCITA em Editar ou Gerir (marca «acesso ao CRM» na ficha, ou exceção em Acessos);
--     o acesso ao Comercial que vem só de ser diretor ou líder NÃO conta aqui (os líderes veem o seu departamento, não toda a gente);
--   * diretores de departamento (todas as pessoas) e líderes de equipa (as pessoas do seu departamento), se tiverem o Financeiro;
--   * gestores de projeto: as pessoas com tarefas nos seus projetos ou nas linhas do orçamento de horas dos seus projetos.
-- Só o Administrador escreve.
--
-- Nesta parte as colunas antigas (recursos.preco_custo, cargos.preco_custo) ficam como estão; a app passa a ler das tabelas novas.
-- A parte 5 (depois de tudo confirmado e com backup) esvazia-as.
-- Antes de correr: backup completo (Configurações → Backup).
-- =====================================================================

-- 0) Comercial atribuído de forma explícita (não o que vem só de ser líder/diretor): exceção em acessos_modulo, ou a marca de acesso ao CRM.
create or replace function public.app_comercial_explicito()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  with eu as (
    select r.id, r.crm_acesso, r.crm_so_ver from public.recursos r where r.auth_user_id = auth.uid() limit 1
  )
  select public.app_conta_ativa() and exists (select 1 from eu) and (
    public.app_e_admin()
    or coalesce(
         (select a.nivel from public.acessos_modulo a where a.recurso_id = (select id from eu) and a.modulo = 'comercial'),
         case when (select crm_acesso from eu) then (case when (select crm_so_ver from eu) then 'ver' else 'editar' end) else 'nao' end
       ) in ('editar', 'gerir')
  );
$function$;
grant execute on function public.app_comercial_explicito() to authenticated;

-- 1) «Posso ver o custo desta pessoa?»
create or replace function public.app_ve_custo_pessoa(p_recurso uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  with eu as (
    select r.id from public.recursos r where r.auth_user_id = auth.uid() limit 1
  )
  select public.app_conta_ativa() and (
    public.app_e_admin()
    or public.app_nivel_financeiro() = 'gerir'
    or public.app_comercial_explicito()
    or (
      public.app_nivel_financeiro() in ('ver', 'editar')
      and (
        exists (select 1 from public.departamentos d where d.diretor_id = (select id from eu))
        or exists (
          select 1 from public.recursos alvo
          join public.equipas ea on ea.id = alvo.equipa_id
          where alvo.id = p_recurso
            and (ea.lider_id = (select id from eu)
                 or (ea.departamento_id is not null and ea.departamento_id in (
                       select e2.departamento_id from public.equipas e2
                       where e2.lider_id = (select id from eu) and e2.departamento_id is not null)))
        )
      )
    )
    or exists (
      select 1 from public.projetos p
      join (select id as rid from eu) me on true
      where (p.gestor_id = me.rid or coalesce(p.gestor_ids, '[]'::jsonb) ? me.rid::text)
        and (
          exists (select 1 from public.tarefas t join public.tarefa_recursos tr on tr.tarefa_id = t.id
                  where t.projeto_id = p.id and tr.recurso_id = p_recurso)
          or exists (select 1 from jsonb_array_elements(coalesce(p.orcamento_horas->'linhas', '[]'::jsonb)) l
                     where l->>'recurso_id' = p_recurso::text)
        )
    )
  );
$function$;

-- 2) «Posso ver o custo dos cargos?» (tabela de cargos: o custo de base por cargo)
create or replace function public.app_ve_custo_cargos()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select public.app_conta_ativa() and (
    public.app_e_admin()
    or public.app_nivel_financeiro() in ('ver', 'editar', 'gerir')
    or public.app_comercial_explicito()
  );
$function$;

grant execute on function public.app_ve_custo_pessoa(uuid) to authenticated;
grant execute on function public.app_ve_custo_cargos() to authenticated;

-- 3) Tabelas protegidas
create table if not exists public.recursos_custos (
  recurso_id  uuid primary key references public.recursos(id) on delete cascade,
  preco_custo numeric not null default 0
);
create table if not exists public.cargos_custos (
  cargo_id    uuid primary key references public.cargos(id) on delete cascade,
  preco_custo numeric
);

alter table public.recursos_custos enable row level security;
alter table public.cargos_custos enable row level security;

drop policy if exists rc_ler on public.recursos_custos;
create policy rc_ler on public.recursos_custos for select using ((select public.app_ve_custo_pessoa(recurso_id)));
drop policy if exists rc_escrever on public.recursos_custos;
create policy rc_escrever on public.recursos_custos for all using ((select public.app_e_admin())) with check ((select public.app_e_admin()));

drop policy if exists cc_ler on public.cargos_custos;
create policy cc_ler on public.cargos_custos for select using ((select public.app_ve_custo_cargos()));
drop policy if exists cc_escrever on public.cargos_custos;
create policy cc_escrever on public.cargos_custos for all using ((select public.app_e_admin())) with check ((select public.app_e_admin()));

revoke all on public.recursos_custos from anon;
revoke all on public.cargos_custos from anon;
grant select, insert, update, delete on public.recursos_custos to authenticated;
grant select, insert, update, delete on public.cargos_custos to authenticated;

-- 4) Cada pessoa e cada cargo têm sempre a sua linha (assim «sem linha visível» quer dizer «não tens acesso»).
create or replace function public.custos_criar_linha()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if tg_table_name = 'recursos' then
    insert into public.recursos_custos (recurso_id) values (new.id) on conflict (recurso_id) do nothing;
  else
    insert into public.cargos_custos (cargo_id) values (new.id) on conflict (cargo_id) do nothing;
  end if;
  return new;
end;
$function$;

drop trigger if exists recursos_custos_novo on public.recursos;
create trigger recursos_custos_novo after insert on public.recursos for each row execute function public.custos_criar_linha();
drop trigger if exists cargos_custos_novo on public.cargos;
create trigger cargos_custos_novo after insert on public.cargos for each row execute function public.custos_criar_linha();

-- 5) Copia os valores atuais (só onde ainda não há linha; não sobrescreve nada).
insert into public.recursos_custos (recurso_id, preco_custo)
select r.id, coalesce(r.preco_custo, 0) from public.recursos r
on conflict (recurso_id) do nothing;

insert into public.cargos_custos (cargo_id, preco_custo)
select c.id, c.preco_custo from public.cargos c
on conflict (cargo_id) do nothing;
