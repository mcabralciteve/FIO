-- =====================================================================
-- Pessoas (tabela `recursos`) — PROTEÇÃO NA BASE DE DADOS
-- (só cria um gatilho; não altera nem apaga nenhum dado; seguro correr mais de uma vez)
--
-- O problema: a política de `recursos` deixava QUALQUER conta ativa alterar QUALQUER pessoa. E é em `recursos.acesso` que a base
-- decide quem é Administrador (app_e_admin) — por isso uma conta sem direitos podia pôr-se como Administrador (ou mudar
-- o acesso ao CRM, o custo por hora, a equipa, a data de saída…).
--
-- A regra, para quem NÃO é Administrador:
--   * não cria nem apaga pessoas;
--   * na sua própria linha só muda as preferências: nome, lembretes_email e resumo_secoes;
--   * em todo o resto (as outras pessoas, e os outros campos da sua linha) a alteração é ignorada em silêncio (a linha fica como
--     estava), como já acontece com as equipas e os departamentos — assim nenhuma página antiga rebenta.
-- O Administrador e as Edge Functions (service role) e o SQL Editor continuam a poder tudo.
--
-- Antes de correr: backup completo (Configurações → Backup).
-- =====================================================================

create or replace function public.recursos_proteger()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
declare
  v_nome text; v_lembretes boolean; v_resumo jsonb; v_meu boolean;
begin
  -- Administrador, service role e SQL Editor: sem restrições.
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') or public.app_e_admin() then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    raise exception 'Só o Administrador pode eliminar pessoas.' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    -- Um upsert de uma pessoa que já existe passa por aqui antes de cair no UPDATE (que é tratado em baixo).
    if exists (select 1 from public.recursos where id = new.id) then return new; end if;
    raise exception 'Só o Administrador pode criar pessoas.' using errcode = '42501';
  end if;

  -- UPDATE
  v_meu := old.auth_user_id is not null and old.auth_user_id = auth.uid();
  if not v_meu then return old; end if;

  v_nome := new.nome; v_lembretes := new.lembretes_email; v_resumo := new.resumo_secoes;
  new := old;
  new.nome := v_nome;
  new.lembretes_email := v_lembretes;
  new.resumo_secoes := v_resumo;
  return new;
end;
$function$;

drop trigger if exists a_proteger on public.recursos;
create trigger a_proteger
  before insert or update or delete on public.recursos
  for each row execute function public.recursos_proteger();
