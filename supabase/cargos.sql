-- ============================================================================
-- Cargos como tabela própria, ligada às pessoas
--
-- Até agora o cargo era texto livre em cada pessoa (recursos.papel). Passa a haver uma lista central de cargos
-- (Configurações → Pessoas → Cargos) e cada pessoa aponta para um (recursos.cargo_id).
--
-- Só ACRESCENTA: uma tabela (com o preço de custo de base de cada cargo), uma coluna e as regras de acesso. "recursos.papel" mantém-se (a app grava lá o nome do
-- cargo, para tudo o que já o mostra continuar igual). Preenche a lista a partir dos textos que já existem: um cargo por
-- cada nome distinto (sem distinguir maiúsculas) e liga cada pessoa ao seu. Pode correr-se mais do que uma vez.
-- Ver quem lê e escreve: todos os utilizadores com conta ativa leem; só o Administrador cria, altera ou elimina.
-- ============================================================================

create table if not exists public.cargos (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  ordem integer not null default 0,
  -- Preço de custo de base do cargo (€/h): sugerido quando se dá este cargo a uma pessoa que ainda não tem custo.
  -- Vazio = o cargo não tem preço de base. O custo de cada pessoa continua a ser o dela (recursos.preco_custo).
  preco_custo numeric check (preco_custo is null or preco_custo >= 0)
);
create unique index if not exists cargos_nome_unico on public.cargos (lower(btrim(nome)));

alter table public.recursos add column if not exists cargo_id uuid references public.cargos(id) on delete set null;

-- Preenchimento a partir do texto atual.
insert into public.cargos (nome)
select distinct on (lower(btrim(papel))) btrim(papel)
from public.recursos
where btrim(papel) <> ''
order by lower(btrim(papel)), btrim(papel)
on conflict do nothing;

update public.recursos r
set cargo_id = c.id
from public.cargos c
where r.cargo_id is null
  and btrim(r.papel) <> ''
  and lower(btrim(c.nome)) = lower(btrim(r.papel));

-- Acesso.
alter table public.cargos enable row level security;
drop policy if exists "cargos_ler" on public.cargos;
create policy "cargos_ler" on public.cargos for select using ((select public.app_conta_ativa()));
drop policy if exists "cargos_escrever_admin" on public.cargos;
create policy "cargos_escrever_admin" on public.cargos for all
  using ((select public.app_e_admin())) with check ((select public.app_e_admin()));

grant select, insert, update, delete on public.cargos to authenticated, service_role;

notify pgrst, 'reload schema';
