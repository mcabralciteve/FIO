-- Orçamento de horas por área (projetos de I&D). Só acrescenta uma coluna; correr uma vez no SQL Editor.
-- [{"equipaId": uuid, "horas": n}] — a app usa-o para repartir pelas áreas o que falta reconhecer e a faturação.
alter table public.projetos add column if not exists horas_area jsonb;
comment on column public.projetos.horas_area is 'Orçamento de horas por área (projetos de I&D): [{"equipaId": uuid, "horas": n}]';
