-- Orçamento primeiro: uma oportunidade pode existir sem conta (cliente) até ser associada.
-- O "Novo orçamento" cria a oportunidade e a proposta v1 sozinho; a conta e o nome associam-se depois.
-- Só relaxa uma restrição (não mexe em dados existentes). Para desfazer, quando nenhuma oportunidade estiver sem conta:
--   alter table public.crm_oportunidades alter column conta_id set not null;
alter table public.crm_oportunidades alter column conta_id drop not null;
