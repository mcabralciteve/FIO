-- Orçamentação da Academia CITEVE (fase 2): matriz de custos e parâmetros comerciais + "ação de formação" como nova secção do orçamento.
-- Estrutura ADITIVA: não apaga nem altera dados existentes. Pode correr-se mais de uma vez.
--  1. crm_orc_linhas aceita a secção 'acao' (uma ação de formação Academia; os campos e o resultado do cálculo ficam em "dados").
--  2. crm_orc_academia_matriz: a matriz de custos (valores de referência por hora, sala, e-learning, deslocação…), editável pelo admin.
--  3. crm_orc_academia_param: margens, custos gerais, % de coordenação… (uma linha) e listas de escolha (áreas temáticas, modalidades…).
--  4. projeto_calcular_horas_orcamento: as horas de uma ação (formador + coordenação + apoio administrativo) contam como horas do projeto.
-- Leitura: quem tem acesso ao CRM. Escrita: só administradores (como os restantes parâmetros da Orçamentação).
-- Os valores iniciais da matriz são os do ficheiro "AcademiaCITEVE_Orcamentacao_v3.html"; o admin ajusta-os em Configurações → Orçamentação.

alter table public.crm_orc_linhas drop constraint if exists crm_orc_linhas_seccao_check;
alter table public.crm_orc_linhas add constraint crm_orc_linhas_seccao_check
  check (seccao in ('consultoria', 'formacao', 'deslocacao', 'consumivel', 'produto', 'acao'));

create table if not exists public.crm_orc_academia_matriz (
  codigo text primary key,
  familia text not null default '',
  nome text not null,
  unidade text not null default '',                       -- hora, dia, km, noite, formando, 'custo real' (valor escrito em cada orçamento)…
  valor numeric not null default 0 check (valor >= 0),
  ativo boolean not null default true,
  categoria text not null default '',
  notas text not null default '',
  ordem int not null default 0,
  atualizado_em timestamptz not null default now()
);

create table if not exists public.crm_orc_academia_param (
  id int primary key default 1 check (id = 1),
  parametros jsonb not null default '{}'::jsonb,         -- minMargin, recommendedMargin, premiumMargin, maxDiscount, coordinationPct, adminHours, generalCostsPct
  listas jsonb not null default '{}'::jsonb,             -- areas, modalidades, locais… (vazio = as da app)
  atualizado_em timestamptz not null default now()
);
insert into public.crm_orc_academia_param (id, parametros) values (1,
  '{"minMargin":0.25,"recommendedMargin":0.35,"premiumMargin":0.5,"maxDiscount":0.15,"coordinationPct":0.1,"adminHours":1,"generalCostsPct":0.25}'::jsonb)
on conflict (id) do nothing;

insert into public.crm_orc_academia_matriz (codigo, familia, nome, unidade, valor, ativo, categoria, notas, ordem) values
  ('RH_FORM_INT_GEST', 'Recursos humanos', 'Formador interno — Gestor', 'hora', 45, true, 'Formador', 'Perfil interno simplificado', 1),
  ('RH_FORM_INT_SEN', 'Recursos humanos', 'Formador interno — Técnico Sénior', 'hora', 35, true, 'Formador', 'Perfil interno simplificado', 2),
  ('RH_FORM_INT_JUN', 'Recursos humanos', 'Formador interno — Técnico Júnior', 'hora', 25, true, 'Formador', 'Perfil interno simplificado', 3),
  ('RH_FORM_INT_OP', 'Recursos humanos', 'Formador interno — Técnico Operacional', 'hora', 15, true, 'Formador', 'Perfil interno simplificado', 4),
  ('RH_FORM_EXT_STD', 'Recursos humanos', 'Formador externo standard', 'hora', 65, true, 'Formador', '', 5),
  ('RH_FORM_EXT_PREM', 'Recursos humanos', 'Especialista externo premium', 'hora', 100, true, 'Formador', '', 6),
  ('RH_COORD_PED', 'Coordenação e gestão', 'Coordenação pedagógica', 'hora', 45, true, 'Coordenação', 'Preferencialmente calculado por regra automática', 7),
  ('RH_GEST_PROJ', 'Coordenação e gestão', 'Gestão de projeto/cliente', 'hora', 45, true, 'Coordenação', 'Usar em ações à medida/projetos complexos', 8),
  ('RH_DIAG', 'Coordenação e gestão', 'Diagnóstico inicial', 'hora', 40, true, 'Coordenação', 'Opcional', 9),
  ('RH_ID', 'Desenho pedagógico', 'Instructional designer', 'hora', 45, true, 'Conteúdos', 'Para e-learning/blended/conteúdos digitais', 10),
  ('RH_TEC_AV_H', 'Apoio técnico', 'Técnico audiovisual interno', 'hora', 40, true, 'Apoio técnico', 'Opcional avançado', 11),
  ('RH_ADM', 'Apoio administrativo', 'Apoio administrativo/certificação', 'hora', 25, true, 'Administrativo', 'Preferencialmente calculado por regra automática', 12),
  ('RH_FCT', 'Apoio administrativo', 'Apoio à estruturação FCT', 'hora', 40, true, 'Serviço específico', '', 13),
  ('ESP_SALA_TEORICA_H', 'Espaços', 'Sala Teórica', 'hora', 15, true, 'Sala', 'Matriz simplificada', 14),
  ('ESP_SALA_DSLC_H', 'Espaços', 'Sala DSLC', 'hora', 20, true, 'Sala', 'Matriz simplificada', 15),
  ('ESP_SALA_INFO_H', 'Espaços', 'Sala Informática', 'hora', 25, true, 'Sala', 'Matriz simplificada', 16),
  ('ESP_LAB_DSLC_H', 'Espaços', 'Laboratórios DSLC', 'hora', 25, true, 'Sala', 'Matriz simplificada', 17),
  ('DSLC_EST_DIA', 'Recursos técnicos avançados', 'Estúdio de gravação', 'dia', 400, true, 'Avançado', 'Usar para gravação/produção', 18),
  ('DSLC_EST_MEIO', 'Recursos técnicos avançados', 'Estúdio de gravação', 'meio-dia', 280, true, 'Avançado', 'Usar para gravação/produção', 19),
  ('DSLC_REG_DIA', 'Recursos técnicos avançados', 'Régie', 'dia', 600, true, 'Avançado', 'Usar para produção/eventos híbridos', 20),
  ('DSLC_REG_MEIO', 'Recursos técnicos avançados', 'Régie', 'meio-dia', 420, true, 'Avançado', 'Usar para produção/eventos híbridos', 21),
  ('TEC_AV_DIA', 'Apoio técnico', 'Técnico som/vídeo DSLC', 'dia', 200, true, 'Apoio técnico', '', 22),
  ('TEC_INF_DIA', 'Apoio técnico', 'Técnico apoio informático DSLC', 'dia', 150, true, 'Apoio técnico', '', 23),
  ('EQ_ADIC_UN', 'Equipamentos', 'Equipamento adicional DSLC', 'unidade', 65, true, 'Apoio técnico', '', 24),
  ('EQ_TEC_LAB_SESSAO', 'Equipamentos', 'Equipamento técnico/laboratório', 'sessão', 120, true, 'Apoio técnico', '', 25),
  ('POS_PROD_H', 'Produção de conteúdos', 'Pós-produção áudio/vídeo', 'hora', 75, true, 'Conteúdos', 'Usar em produção avançada', 26),
  ('PLAT_SYNC_ACAO', 'Tecnologia e plataformas', 'Plataforma síncrona', 'ação', 20, true, 'Plataforma', '', 27),
  ('PLAT_MOODLE_CONFIG', 'Tecnologia e plataformas', 'Configuração Moodle por edição', 'ação', 60, true, 'Plataforma', '', 28),
  ('PLAT_MOODLE_FORM', 'Tecnologia e plataformas', 'Plataforma Moodle', 'formando', 3, true, 'Plataforma', '', 29),
  ('PLAT_ELEARN_BASE_H', 'Tecnologia e plataformas', 'E-learning base - valor/hora', 'hora', 6, true, 'E-learning', '', 30),
  ('PLAT_ELEARN_BASE_MIN', 'Tecnologia e plataformas', 'E-learning base - mínimo por ação', 'ação', 50, true, 'E-learning', '', 31),
  ('PLAT_ELEARN_BASE_FORM', 'Tecnologia e plataformas', 'E-learning base - valor/formando', 'formando', 2, true, 'E-learning', '', 32),
  ('PLAT_ELEARN_STD_H', 'Tecnologia e plataformas', 'E-learning standard - valor/hora', 'hora', 10, true, 'E-learning', '', 33),
  ('PLAT_ELEARN_STD_MIN', 'Tecnologia e plataformas', 'E-learning standard - mínimo por ação', 'ação', 75, true, 'E-learning', '', 34),
  ('PLAT_ELEARN_STD_FORM', 'Tecnologia e plataformas', 'E-learning standard - valor/formando', 'formando', 3, true, 'E-learning', '', 35),
  ('PLAT_ELEARN_PREM_H', 'Tecnologia e plataformas', 'E-learning premium - valor/hora', 'hora', 15, true, 'E-learning', '', 36),
  ('PLAT_ELEARN_PREM_MIN', 'Tecnologia e plataformas', 'E-learning premium - mínimo por ação', 'ação', 120, true, 'E-learning', '', 37),
  ('PLAT_ELEARN_PREM_FORM', 'Tecnologia e plataformas', 'E-learning premium - valor/formando', 'formando', 5, true, 'E-learning', '', 38),
  ('LIC_SOFT_REAL', 'Tecnologia e plataformas', 'Licenças de software', 'custo real', 0, true, 'Custo real', 'Preencher manualmente quando aplicável', 39),
  ('CONT_PACK_BAS', 'Produção de conteúdos', 'Produção de conteúdos — Básico', 'pacote', 150, true, 'Conteúdos', 'Pacote simplificado', 40),
  ('CONT_PACK_STD', 'Produção de conteúdos', 'Produção de conteúdos — Standard', 'pacote', 400, true, 'Conteúdos', 'Pacote simplificado', 41),
  ('CONT_PACK_PREM', 'Produção de conteúdos', 'Produção de conteúdos — Premium', 'pacote', 900, true, 'Conteúdos', 'Pacote simplificado', 42),
  ('CONT_PACK_PERS', 'Produção de conteúdos', 'Produção de conteúdos — Personalizado', 'pacote', 0, true, 'Conteúdos', 'Preencher custo real na folha operacional', 43),
  ('CONT_H5P_SCORM', 'Produção de conteúdos', 'Interações H5P/SCORM', 'pacote', 90, true, 'Conteúdos', 'Add-on técnico opcional', 44),
  ('CONT_VIDEO', 'Produção de conteúdos', 'Vídeos', 'pacote', 300, true, 'Conteúdos', 'Add-on técnico opcional', 45),
  ('CONT_ADAPT_EXCL', 'Produção de conteúdos', 'Adaptação exclusiva ao cliente', 'pacote', 800, true, 'Conteúdos', 'Add-on técnico opcional', 46),
  ('MAT_PED_BAS', 'Materiais pedagógicos', 'Material pedagógico — Básico', 'formando', 5, true, 'Material', 'Matriz simplificada', 47),
  ('MAT_PED_STD', 'Materiais pedagógicos', 'Material pedagógico — Standard', 'formando', 10, true, 'Material', 'Matriz simplificada', 48),
  ('MAT_PED_PREM', 'Materiais pedagógicos', 'Material pedagógico — Premium', 'formando', 20, true, 'Material', 'Matriz simplificada', 49),
  ('SERV_EXTERNOS_REAL', 'Serviços externos', 'Serviços externos/fornecedores', 'custo real', 0, true, 'Custo real', 'Preencher manualmente quando aplicável', 50),
  ('ENSAIOS_LAB_REAL', 'Serviços externos', 'Ensaios laboratoriais', 'custo real', 0, true, 'Custo real', 'Preencher manualmente quando aplicável', 51),
  ('CONSUM_REAL', 'Consumíveis', 'Consumíveis técnicos/laboratório', 'custo real', 0, true, 'Custo real', 'Preencher manualmente quando aplicável', 52),
  ('DESL_KM_ATUAL', 'Deslocações e estadias', 'Quilometragem', 'km', 0.4, true, 'Deslocação', 'Referência ativa', 53),
  ('DESL_PORT_REAL', 'Deslocações e estadias', 'Portagens/estacionamento', 'custo real', 0, true, 'Custo real', '', 54),
  ('DESL_REF_STD', 'Deslocações e estadias', 'Refeição standard', 'refeição', 15, true, 'Deslocação', '', 55),
  ('DESL_REF_EXC', 'Deslocações e estadias', 'Refeição exceção', 'refeição', 20, true, 'Deslocação', 'Usar apenas em situações excecionais', 56),
  ('DESL_EST_NAC', 'Deslocações e estadias', 'Estadia território nacional', 'noite', 100, true, 'Deslocação', '', 57),
  ('DESL_TRANS_REAL', 'Deslocações e estadias', 'Comboio/avião/outros transportes', 'custo real', 0, true, 'Custo real', '', 58),
  ('DESL_EST_INT_REAL', 'Deslocações e estadias', 'Estadias internacionais', 'custo real', 0, true, 'Custo real', '', 59),
  ('RH_FORM_INT_STD', 'Recursos humanos', 'Formador interno — Standard', 'hora', 90, true, 'Formador', 'Nova categoria de formador interno solicitada', 60),
  ('RH_FORM_INT_PREM', 'Recursos humanos', 'Formador interno — Premium', 'hora', 120, true, 'Formador', 'Nova categoria de formador interno solicitada', 61)
on conflict (codigo) do nothing;

do $$
declare t text;
begin
  foreach t in array array['crm_orc_academia_matriz', 'crm_orc_academia_param'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "crm_ler" on public.%I', t);
    execute format('drop policy if exists "crm_admin_escrever" on public.%I', t);
    execute format('create policy "crm_ler" on public.%I for select using (public.crm_tem_acesso())', t);
    execute format('create policy "crm_admin_escrever" on public.%I for all using (public.crm_e_admin()) with check (public.crm_e_admin())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- Horas do projeto = horas do orçamento. Uma ação conta as horas do formador, da coordenação e do apoio administrativo
-- (o total vem do cálculo guardado na ação: dados.calc.horas).
create or replace function public.projeto_calcular_horas_orcamento(p_projeto uuid)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with linhas as (
    select a.orcamento_id, a.ordem as ordem_area, a.id as area_id, l.ordem, l.id, l.descricao, l.recurso_id,
      round(case l.seccao
              when 'consultoria' then public.orc_numero(l.dados->>'horas')
              when 'deslocacao' then public.orc_numero(l.dados->>'horas')
              when 'formacao' then public.orc_numero(l.dados->>'horas_prep') + public.orc_numero(l.dados->>'horas_sessao')
              when 'acao' then public.orc_numero(l.dados->'calc'->>'horas')
              else 0 end, 2) as horas,
      case when l.seccao = 'formacao'
           then public.orc_numero(l.dados->>'horas_prep') || ' h de preparação + ' || public.orc_numero(l.dados->>'horas_sessao') || ' h de sessão'
           when l.seccao = 'acao' then 'ação de formação (formador, coordenação e apoio)'
           else '' end as detalhe
    from public.crm_oportunidades o
    join public.crm_propostas pr on pr.oportunidade_id = o.id
    join public.crm_orcamentos c on c.proposta_id = pr.id
    join public.crm_orc_areas a on a.orcamento_id = c.id
    join public.crm_orc_linhas l on l.area_id = a.id
    where o.projeto_id = p_projeto
  ),
  escolhidos as (
    select distinct on (o.id) o.id as oportunidade_id, c.id, c.versao, c.estado
    from public.crm_oportunidades o
    join public.crm_propostas pr on pr.oportunidade_id = o.id
    join public.crm_orcamentos c on c.proposta_id = pr.id
    where o.projeto_id = p_projeto
      and c.estado <> 'rejeitado' and (c.estado = 'validado' or pr.estado <> 'rejeitada')
      and exists (select 1 from linhas x where x.orcamento_id = c.id and x.horas > 0)
    order by o.id, (c.estado = 'validado') desc, (pr.estado = 'aceite') desc, pr.versao desc, c.versao desc, c.atualizado_em desc
  )
  select case when count(*) = 0 then null else jsonb_build_object(
    'total', sum(l.horas),
    'orcamentos', (select jsonb_agg(jsonb_build_object('id', e2.id, 'versao', e2.versao, 'estado', e2.estado) order by e2.oportunidade_id) from escolhidos e2),
    'linhas', jsonb_agg(jsonb_build_object('descricao', l.descricao, 'recurso_id', l.recurso_id, 'horas', l.horas, 'detalhe', l.detalhe)
                        order by e.oportunidade_id, l.ordem_area, l.area_id, l.ordem, l.id)
  ) end
  from escolhidos e
  join linhas l on l.orcamento_id = e.id and l.horas > 0
$$;

notify pgrst, 'reload schema';
