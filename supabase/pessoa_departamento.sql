-- Departamento próprio de cada pessoa.
-- Até aqui o departamento de uma pessoa só existia através da sua equipa: sem equipa, não havia onde o guardar.
-- Isto acrescenta uma coluna (vazia para toda a gente) — só cria coisas novas, seguro correr mais de uma vez.
-- Regra na app: se a pessoa tem equipa, o departamento é o da equipa; senão, o desta coluna.
alter table public.recursos
  add column if not exists departamento_id uuid references public.departamentos(id) on delete set null;
