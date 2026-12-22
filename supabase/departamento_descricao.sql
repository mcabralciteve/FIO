-- Descrição de cada departamento (texto livre, opcional).
-- Só cria uma coluna nova (vazia para os que já existem) — seguro correr mais de uma vez.
alter table public.departamentos
  add column if not exists descricao text not null default '';
