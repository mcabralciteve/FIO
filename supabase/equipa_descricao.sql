-- Descrição de cada equipa (texto livre, opcional).
-- Só cria uma coluna nova (vazia para as que já existem) — seguro correr mais de uma vez.
alter table public.equipas
  add column if not exists descricao text not null default '';
