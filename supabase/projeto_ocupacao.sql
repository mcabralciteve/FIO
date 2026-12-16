-- Ocupação prevista dos projetos de I&D (%): parte das horas do orçamento que se espera gastar. Vazio = 100%.
-- Cada hora registada conta como 100/ocupacao horas no reconhecimento (js/previsao-logica.js, PrevisaoLogica.ocupacao).
-- SÓ ACRESCENTA uma coluna vazia a "projetos". Não apaga nem reescreve nada do que já existe.
alter table public.projetos add column if not exists ocupacao_prevista numeric;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'projetos_ocupacao_prevista_check') then
    alter table public.projetos add constraint projetos_ocupacao_prevista_check
      check (ocupacao_prevista is null or (ocupacao_prevista >= 1 and ocupacao_prevista <= 100));
  end if;
end $$;
