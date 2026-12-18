-- Orçamentação: o tipo (modelo) de cada orçamento. 'servicos' = folha do DTD (inclui I&D, que se distingue pela taxa de financiamento);
-- 'academia' = ações de formação com o preço calculado a partir do custo (ver orcamentos_academia.sql).
-- ADITIVO: os orçamentos que já existem ficam 'servicos'. Pode correr-se mais de uma vez.
alter table public.crm_orcamentos add column if not exists modelo text not null default 'servicos';
alter table public.crm_orcamentos drop constraint if exists crm_orcamentos_modelo_check;
alter table public.crm_orcamentos add constraint crm_orcamentos_modelo_check check (modelo in ('servicos', 'academia'));

-- O RPC passa a gravar o modelo (só ao criar; um orçamento não muda de tipo).
create or replace function public.crm_gravar_orcamento(p jsonb)
returns uuid
language plpgsql
set search_path to 'public'
as $$
declare
  v_id uuid := (p->>'id')::uuid;
  v_estado text;
  a jsonb;
  l jsonb;
begin
  select estado into v_estado from crm_orcamentos where id = v_id;
  if v_estado is not null and v_estado <> 'rascunho' then
    raise exception 'Orçamento %: só um rascunho pode ser alterado (cria uma nova versão).', v_estado using errcode = 'P0001';
  end if;

  insert into crm_orcamentos (id, proposta_id, versao, modelo, titulo, estado, validade_dias, aluguer_saida, custo_km, total, margem, notas, criado_por, atualizado_em)
  values (v_id, (p->>'proposta_id')::uuid, coalesce((p->>'versao')::int, 1), case when p->>'modelo' = 'academia' then 'academia' else 'servicos' end,
          coalesce(p->>'titulo', ''), 'rascunho',
          coalesce((p->>'validade_dias')::int, 30), coalesce((p->>'aluguer_saida')::numeric, 45), coalesce((p->>'custo_km')::numeric, 0.16),
          coalesce((p->>'total')::numeric, 0), coalesce((p->>'margem')::numeric, 0), coalesce(p->>'notas', ''),
          nullif(p->>'criado_por', '')::uuid, now())
  on conflict (id) do update set
    titulo = excluded.titulo, validade_dias = excluded.validade_dias, aluguer_saida = excluded.aluguer_saida, custo_km = excluded.custo_km,
    total = excluded.total, margem = excluded.margem, notas = excluded.notas, atualizado_em = now();

  -- Áreas e linhas: apaga e volta a inserir (os ids mantêm-se; nada mais as referencia nesta fase).
  delete from crm_orc_areas where orcamento_id = v_id;
  for a in select * from jsonb_array_elements(coalesce(p->'areas', '[]'::jsonb)) loop
    insert into crm_orc_areas (id, orcamento_id, equipa_id, nome, ordem, custos_especificos)
    values ((a->>'id')::uuid, v_id, nullif(a->>'equipa_id', '')::uuid, coalesce(a->>'nome', ''), coalesce((a->>'ordem')::int, 0),
            coalesce((a->>'custos_especificos')::numeric, 0));
    for l in select * from jsonb_array_elements(coalesce(a->'linhas', '[]'::jsonb)) loop
      insert into crm_orc_linhas (id, area_id, seccao, ordem, descricao, recurso_id, dados)
      values ((l->>'id')::uuid, (a->>'id')::uuid, l->>'seccao', coalesce((l->>'ordem')::int, 0), coalesce(l->>'descricao', ''),
              nullif(l->>'recurso_id', '')::uuid, coalesce(l->'dados', '{}'::jsonb));
    end loop;
  end loop;
  return v_id;
end;
$$;

notify pgrst, 'reload schema';
