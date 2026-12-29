// Regras de cálculo da Orçamentação — puras (sem DOM nem base de dados), testadas em tests/orcamento-logica.test.js.
// Espelham a "Folha de Orçamentação — DTD" (Excel): 5 secções por área (departamento/equipa) e o "Resumo do
// Orçamento". Convenção da folha, mantida aqui: o valor/hora de cada consultor JÁ inclui custos indiretos e margem
// (por isso o preço final NÃO volta a aplicar overhead nem margem — só soma); a margem é só informativa.
//
// Um orçamento, em memória:
//   { id, proposta_id, versao, titulo, estado, validade_dias, aluguer_saida, custo_km, notas,
//     areas: [ { id, equipa_id, nome, ordem, custos_especificos, linhas: [ { id, seccao, ordem, descricao, recurso_id, dados } ] } ] }
// "dados" por secção:
//   consultoria: { horas, valor_hora, custo_hora }
//   formacao:    { horas_sessao, horas_prep, valor_hora, custo_hora }
//   deslocacao:  { saidas, km, portagens, refeicoes, estadias, outros, horas, valor_hora, custo_hora }
//   consumivel:  { valor }
//   produto:     { quantidade, preco_custo, preco_venda, desconto }   (desconto em %)
//   acao:        ação de formação da Academia (ver js/orcamento-academia.js): os campos do formulário mais "calc", o resultado do cálculo
//                COPIADO ({ final, custo, margem, rubricas: {consultoria,…}, horas… }). É de "calc" que as contas daqui leem.
const OrcLogica = {
  SECCOES: [
    { k: 'consultoria', rotulo: 'Horas de consultoria / trabalho' },
    { k: 'formacao', rotulo: 'Horas de formação (com preparação)' },
    { k: 'deslocacao', rotulo: 'Deslocações' },
    { k: 'consumivel', rotulo: 'Consumíveis' },
    { k: 'produto', rotulo: 'Produtos' },
    { k: 'acao', rotulo: 'Ações de formação (Academia)' }
  ],
  // Dois tipos de orçamento: o dos serviços (folha do DTD: 5 secções por área, ou I&D quando há taxa de financiamento) e o da
  // Academia (ações de formação, preço a partir do custo). Não se misturam: cada orçamento é de um tipo (orc.modelo).
  ehAcademia(orc) { return !!orc && orc.modelo === 'academia'; },
  // Um orçamento com ações (sem ser da Academia) continua a mostrá-las, para nada ficar escondido.
  seccoesDe(orc) {
    if (this.ehAcademia(orc)) return this.SECCOES.filter(s => s.k === 'acao');
    const temAcao = ((orc && orc.areas) || []).some(a => (a.linhas || []).some(l => l.seccao === 'acao'));
    return this.SECCOES.filter(s => s.k !== 'acao' || temAcao);
  },
  ESTADOS: { rascunho: 'Rascunho', enviado: 'Enviado', validado: 'Validado', rejeitado: 'Rejeitado', anulado: 'Anulado' },
  // Áreas de serviço da vista do cliente (as 5 linhas do "Âmbito e Investimento"); são também as rubricas
  // sobre as quais se preverá faturar.
  RUBRICAS: [
    { k: 'consultoria', rotulo: 'Consultoria e Diagnóstico', descricao: 'Horas de consultoria técnica dedicadas ao projeto' },
    { k: 'formacao', rotulo: 'Formação', descricao: 'Ações de formação e capacitação da equipa' },
    { k: 'deslocacoes', rotulo: 'Deslocações e Logística', descricao: 'Deslocações, viagens e logística associada à execução' },
    { k: 'consumiveis', rotulo: 'Consumíveis e Materiais', descricao: 'Materiais e consumíveis necessários à execução' },
    { k: 'produtos', rotulo: 'Produtos e Equipamentos', descricao: 'Fornecimento de produtos e equipamentos associados ao projeto' }
  ],

  n(v) { const x = Number(String(v === null || v === undefined ? '' : v).replace(',', '.')); return Number.isFinite(x) ? x : 0; },
  arred(v) { return Math.round((Number(v) + Number.EPSILON) * 100) / 100; },

  // ---------- Custo protegido ----------
  // O custo/hora de cada linha de horas vive numa tabela que só lê quem pode ver o custo dessa pessoa (supabase/orcamentos_custos_1.sql).
  // Quem não o vê recebe a linha marcada com custoOculto (só na memória: nunca se grava): a linha mantém o preço, mas fica sem custo
  // nem margem (null, nunca «0»). Numa candidatura de I&D o preço É o custo, por isso o orçamento fica só de leitura.
  SECCOES_HORAS: ['consultoria', 'formacao', 'deslocacao'],
  linhaOculta(linha) { return !!linha && !!linha.custoOculto && this.SECCOES_HORAS.includes(linha.seccao); },
  temCustoOculto(orc) { return (orc.areas || []).some(a => (a.linhas || []).some(l => this.linhaOculta(l))); },
  soLeituraPorCusto(orc) { return this.porFinanciamento(orc) && this.temCustoOculto(orc); },

  // ---------- Uma linha ----------
  // params: { aluguer_saida, custo_km } do orçamento.
  calcLinha(linha, params) {
    const d = linha.dados || {}, n = v => this.n(v), p = params || {};
    switch (linha.seccao) {
      case 'consultoria': {
        const horas = n(d.horas), vh = n(d.valor_hora), ch = n(d.custo_hora);
        return { valor: horas * vh, margem: this.linhaOculta(linha) ? null : horas * (vh - ch) };   // null = não vês o custo desta linha
      }
      case 'formacao': {
        // (sessão + preparação) × valor/hora é o custo total; o valor/hora efetivo é esse total por hora de SESSÃO.
        const s = n(d.horas_sessao), pr = n(d.horas_prep), vh = n(d.valor_hora), ch = n(d.custo_hora);
        const custoTotal = (s + pr) * vh;
        const vhEfetivo = s > 0 ? custoTotal / s : 0;
        return { custoTotal, vhEfetivo, valor: s * vhEfetivo, margem: this.linhaOculta(linha) ? null : (s + pr) * (vh - ch) };
      }
      case 'deslocacao': {
        const despesas = n(d.saidas) * n(p.aluguer_saida) + n(d.km) * n(p.custo_km) + n(d.portagens) + n(d.refeicoes) + n(d.estadias) + n(d.outros);
        const horas = n(d.horas), vh = n(d.valor_hora), ch = n(d.custo_hora);
        const margemH = this.linhaOculta(linha) ? null : horas * (vh - ch);
        return { despesas, valorHoras: horas * vh, margemHoras: margemH, valor: despesas + horas * vh, margem: margemH };
      }
      case 'consumivel':
        return { valor: n(d.valor), margem: 0 };
      case 'produto': {
        const q = n(d.quantidade), pc = n(d.preco_custo), pv = n(d.preco_venda), desc = n(d.desconto);
        const pvFinal = pv * (1 - desc / 100);
        const custo = q * pc, venda = q * pvFinal;
        return { pvFinal, custo, valor: venda, margem: venda - custo, margemPct: venda ? (venda - custo) / venda : 0, margemNominalPct: pv ? (pv - pc) / pv : 0 };
      }
      case 'acao': {
        // O preço da ação parte do custo (não é horas × valor/hora): o resultado vem copiado em dados.calc e reparte-se pelas rubricas.
        const c = d.calc || {}, r = c.rubricas || {};
        return { valor: n(c.final), margem: n(c.margem), custo: n(c.custo), rubricas: { consultoria: n(r.consultoria), formacao: n(r.formacao), deslocacoes: n(r.deslocacoes), consumiveis: n(r.consumiveis), produtos: n(r.produtos) } };
      }
      default: return { valor: 0, margem: 0 };
    }
  },

  // ---------- I&D: taxa de financiamento e de ocupação prevista (coluna taxa_alocacao) ----------
  // Um orçamento com taxa de financiamento (candidaturas de I&D) lê-se assim: custo orçamentado (horas × custo/hora, mais
  // despesas, materiais e custos específicos); receita prevista = custo × financiamento; custo real previsto = custo das
  // HORAS × taxa de ocupação prevista + o resto (não depende do tempo gasto); margem = receita − custo real.
  porFinanciamento(orc) { return this.n(orc && orc.taxa_financiamento) > 0; },
  taxaAlocacao(orc) { const t = this.n(orc && orc.taxa_alocacao); return t > 0 && t <= 100 ? t : 100; },
  custoLinha(linha, params) {
    const d = linha.dados || {}, n = v => this.n(v);
    switch (linha.seccao) {
      case 'consultoria': return { horas: n(d.horas) * n(d.custo_hora), outros: 0 };
      case 'formacao': return { horas: (n(d.horas_sessao) + n(d.horas_prep)) * n(d.custo_hora), outros: 0 };
      case 'deslocacao': return { horas: n(d.horas) * n(d.custo_hora), outros: this.calcLinha(linha, params).despesas };
      case 'consumivel': return { horas: 0, outros: n(d.valor) };
      case 'produto': return { horas: 0, outros: n(d.quantidade) * n(d.preco_custo) };
      case 'acao': return { horas: 0, outros: n((d.calc || {}).custo) };
      default: return { horas: 0, outros: 0 };
    }
  },
  calcAreaFinanciada(area, params) {
    // Sem o custo de alguma linha não há custo, receita nem margem desta área: nada de contas com 0 (ver SECCOES_HORAS).
    if ((area.linhas || []).some(l => this.linhaOculta(l))) {
      return { custoOculto: true, custo: null, custoHoras: null, custoReal: null, custosEspecificos: this.n(area.custos_especificos), precoFinal: null, margem: null, margemPct: null,
        bases: { consultoria: 0, formacao: 0, deslocacoes: 0, consumiveis: 0, produtos: 0 }, consultoria: 0, formacao: 0, consumiveis: 0, produtos: 0,
        deslocacaoHoras: 0, despesas: 0, horasVendaveis: 0, margemHoras: null, margemProdutos: 0, margemHorasPct: 0, margemProdutosPct: 0 };
    }
    const f = this.n(params.taxa_financiamento) / 100, a = this.taxaAlocacao(params) / 100;
    const bases = { consultoria: 0, formacao: 0, deslocacoes: 0, consumiveis: 0, produtos: 0 };
    const rubrica = { consultoria: 'consultoria', formacao: 'formacao', deslocacao: 'deslocacoes', consumivel: 'consumiveis', produto: 'produtos' };
    let custoHoras = 0, custoOutros = 0;
    (area.linhas || []).forEach(l => {
      const c = this.custoLinha(l, params);
      custoHoras += c.horas; custoOutros += c.outros;
      if (rubrica[l.seccao]) bases[rubrica[l.seccao]] += c.horas + c.outros;
    });
    const custosEspecificos = this.n(area.custos_especificos);
    const custo = custoHoras + custoOutros + custosEspecificos;
    const precoFinal = custo * f, custoReal = custoHoras * a + custoOutros + custosEspecificos, margem = precoFinal - custoReal;
    return {
      custo, custoHoras, custoReal, custosEspecificos, precoFinal, margem, margemPct: precoFinal ? margem / precoFinal : 0, bases,
      consultoria: bases.consultoria, formacao: bases.formacao, consumiveis: bases.consumiveis, produtos: bases.produtos,
      deslocacaoHoras: 0, despesas: bases.deslocacoes, horasVendaveis: custoHoras, margemHoras: margem, margemProdutos: 0,
      margemHorasPct: 0, margemProdutosPct: 0
    };
  },

  // ---------- Uma área (um "separador" da folha) ----------
  calcArea(area, params) {
    if (this.porFinanciamento(params)) return this.calcAreaFinanciada(area, params);
    const t = { consultoria: 0, formacao: 0, deslocacaoHoras: 0, despesas: 0, consumiveis: 0, produtos: 0, margemHoras: 0, margemProdutos: 0, margemAcoes: 0 };
    let acoesForaDaBase = 0;     // da ação, o que cai em despesas e consumíveis (fora da base da margem, como nas outras secções)
    let semMargem = false;       // alguma linha sem custo à vista: a margem da área não se pode calcular
    (area.linhas || []).forEach(l => {
      const c = this.calcLinha(l, params);
      if (l.seccao === 'consultoria') { t.consultoria += c.valor; if (c.margem === null) semMargem = true; else t.margemHoras += c.margem; }
      else if (l.seccao === 'formacao') { t.formacao += c.valor; if (c.margem === null) semMargem = true; else t.margemHoras += c.margem; }
      else if (l.seccao === 'deslocacao') { t.deslocacaoHoras += c.valorHoras; t.despesas += c.despesas; if (c.margemHoras === null) semMargem = true; else t.margemHoras += c.margemHoras; }
      else if (l.seccao === 'consumivel') t.consumiveis += c.valor;
      else if (l.seccao === 'produto') { t.produtos += c.valor; t.margemProdutos += c.margem; }
      else if (l.seccao === 'acao') {
        const r = c.rubricas;
        t.consultoria += r.consultoria; t.formacao += r.formacao; t.despesas += r.deslocacoes; t.consumiveis += r.consumiveis; t.produtos += r.produtos;
        t.margemAcoes += c.margem; acoesForaDaBase += r.deslocacoes + r.consumiveis;
      }
    });
    const custosEspecificos = this.n(area.custos_especificos);
    const horasVendaveis = t.consultoria + t.formacao + t.deslocacaoHoras;
    const precoFinal = horasVendaveis + t.produtos + t.despesas + t.consumiveis + custosEspecificos;
    const margem = semMargem ? null : t.margemHoras + t.margemProdutos + t.margemAcoes;
    const baseMargem = horasVendaveis + t.produtos + acoesForaDaBase;
    return {
      ...t, custosEspecificos, horasVendaveis, precoFinal, margem, margemPct: semMargem ? null : (baseMargem ? margem / baseMargem : 0),
      semMargem, margemHoras: semMargem ? null : t.margemHoras,
      margemHorasPct: semMargem ? null : (horasVendaveis ? t.margemHoras / horasVendaveis : 0), margemProdutosPct: t.produtos ? t.margemProdutos / t.produtos : 0,
      // Bases por rubrica ANTES de repartir os custos específicos (ver propostaCliente).
      bases: { consultoria: t.consultoria, formacao: t.formacao, deslocacoes: t.deslocacaoHoras + t.despesas, consumiveis: t.consumiveis, produtos: t.produtos }
    };
  },

  // ---------- O orçamento todo ("Resumo Geral") ----------
  calcOrcamento(orc) {
    const params = { aluguer_saida: orc.aluguer_saida, custo_km: orc.custo_km, taxa_financiamento: orc.taxa_financiamento, taxa_alocacao: orc.taxa_alocacao };
    const areas = (orc.areas || []).map(a => ({ area: a, ...this.calcArea(a, params) }));
    const soma = k => areas.reduce((s, a) => s + a[k], 0);
    if (this.porFinanciamento(orc)) {
      // Alguma área sem o custo à vista: o preço é o gravado (a pessoa não o recalcula) e não há custo nem margem.
      if (areas.some(a => a.custoOculto)) {
        return { areas, custoOculto: true, custo: null, custoReal: null, total: this.n(orc.total), margem: null, margemPct: null,
          horasVendaveis: 0, produtos: 0, despesas: 0, consumiveis: 0, custosEspecificos: soma('custosEspecificos') };
      }
      const total = soma('precoFinal'), margem = soma('margem');
      return {
        areas, custo: soma('custo'), custoReal: soma('custoReal'), total, margem, margemPct: total ? margem / total : 0,
        horasVendaveis: soma('horasVendaveis'), produtos: soma('produtos'), despesas: soma('despesas'), consumiveis: soma('consumiveis'), custosEspecificos: soma('custosEspecificos')
      };
    }
    const horasVendaveis = soma('horasVendaveis'), produtos = soma('produtos');
    const semMargem = areas.some(a => a.margem === null), margem = semMargem ? null : soma('margem');
    return {
      areas, horasVendaveis, produtos, despesas: soma('despesas'), consumiveis: soma('consumiveis'), custosEspecificos: soma('custosEspecificos'),
      margem, margemPct: semMargem ? null : ((horasVendaveis + produtos) ? margem / (horasVendaveis + produtos) : 0), total: soma('precoFinal'), semMargem
    };
  },

  // ---------- Imputação por departamento (ações da Academia) ----------
  // A monitoria e as deslocações de cada ação repartem-se pelas equipas (departamentos) que as realizam (dados.calc.imputacao, em €).
  // O resto do preço (margem, custos gerais, salas, materiais…) fica na Academia. equipa_id '' = ainda por imputar.
  // Devolve { departamentos: [{ equipaId, monitoria, travel, total }], porImputar: { monitoria, travel, total }, total } (euros, 2 casas).
  imputacaoPorDepartamento(orc) {
    const m = new Map(), por = { monitoria: 0, travel: 0 };
    (orc.areas || []).forEach(a => (a.linhas || []).forEach(l => {
      if (l.seccao !== 'acao') return;
      ((l.dados && l.dados.calc && l.dados.calc.imputacao) || []).forEach(r => {
        const v = Math.round(this.n(r.valor) * 100), k = r.tipo === 'travel' ? 'travel' : 'monitoria';
        if (!r.equipa_id) { por[k] += v; return; }
        const e = m.get(r.equipa_id) || { equipaId: r.equipa_id, monitoria: 0, travel: 0 };
        e[k] += v; m.set(r.equipa_id, e);
      });
    }));
    const eur = v => v / 100;
    const departamentos = [...m.values()].map(e => ({ equipaId: e.equipaId, monitoria: eur(e.monitoria), travel: eur(e.travel), total: eur(e.monitoria + e.travel) })).sort((a, b) => b.total - a.total);
    const total = [...m.values()].reduce((s, e) => s + e.monitoria + e.travel, 0) + por.monitoria + por.travel;
    return { departamentos, porImputar: { monitoria: eur(por.monitoria), travel: eur(por.travel), total: eur(por.monitoria + por.travel) }, total: eur(total) };
  },

  // ---------- Vista do cliente ("Proposta Cliente") ----------
  // Sem overhead, custos específicos, margem nem valores/hora. Os custos específicos de cada área ficam repartidos pelas
  // rubricas em proporção ao seu peso (fator de imputação = preço final ÷ soma das bases diretas) — como na folha.
  propostaCliente(orc) {
    const calc = this.calcOrcamento(orc);
    const inv = { consultoria: 0, formacao: 0, deslocacoes: 0, consumiveis: 0, produtos: 0 };
    calc.areas.forEach(a => {
      const diretos = Object.values(a.bases).reduce((s, v) => s + v, 0);
      if (diretos > 0) { const f = a.precoFinal / diretos; Object.keys(inv).forEach(k => { inv[k] += a.bases[k] * f; }); }
      else inv.consultoria += a.precoFinal;                      // área só com custos específicos: não há onde os repartir
    });
    const investimento = {};
    this.RUBRICAS.forEach(r => { investimento[r.k] = this.arred(inv[r.k]); });
    const total = this.arred(Object.values(investimento).reduce((s, v) => s + v, 0));
    const lista = (...seccoes) => (orc.areas || []).flatMap(a => (a.linhas || []).filter(l => seccoes.includes(l.seccao) && String(l.descricao || '').trim()).map(l => String(l.descricao).trim()));
    return {
      investimento, total,
      porArea: calc.areas.map(a => ({ nome: a.area.nome || '—', total: this.arred(a.precoFinal) })),
      escopo: { consultoria: lista('consultoria'), formacao: lista('formacao', 'acao'), produtos: lista('produto') }
    };
  },

  // ---------- Linhas novas / valores por omissão ----------
  // consultor: recurso { id, nome, precoVenda, precoCusto } — o valor/hora fica COPIADO para a linha.
  dadosNovos(seccao) {
    return {
      consultoria: { horas: 0, valor_hora: 0, custo_hora: 0 }, formacao: { horas_sessao: 0, horas_prep: 0, valor_hora: 0, custo_hora: 0 },
      deslocacao: { saidas: 0, km: 0, portagens: 0, refeicoes: 0, estadias: 0, outros: 0, horas: 0, valor_hora: 0, custo_hora: 0 },
      consumivel: { valor: 0 }, produto: { quantidade: 1, preco_custo: 0, preco_venda: 0, desconto: 0 }
    }[seccao] || {};   // 'acao': os campos vêm de OrcAcademia.acaoNova() (ver Orc.linhaNova)
  },
  // aoCusto (candidaturas de I&D): a linha vale o custo, porque o financiamento é sobre os custos com pessoal.
  // Se a pessoa não vê o custo deste consultor (recurso.custoOculto), a linha fica sem custo (custoOculto): só leva o preço de venda.
  // Numa candidatura (aoCusto) o preço É o custo, por isso quem o não vê não pode usar esse consultor (ver consultorUsavel).
  aplicarConsultor(linha, recurso, aoCusto) {
    linha.recurso_id = recurso ? recurso.id : null;
    if (linha.dados) { delete linha.dados.perfil; delete linha.dados.perfil_nome; }
    if (this.SECCOES_HORAS.includes(linha.seccao)) {
      const oculto = !!(recurso && recurso.custoOculto);
      linha.custoOculto = oculto;
      linha.dados.valor_hora = recurso ? this.n(aoCusto ? (oculto ? 0 : recurso.precoCusto) : recurso.precoVenda) : 0;
      if (oculto) delete linha.dados.custo_hora; else linha.dados.custo_hora = recurso ? this.n(recurso.precoCusto) : 0;
    }
    return linha;
  },
  consultorUsavel(recurso, aoCusto) { return !(aoCusto && recurso && recurso.custoOculto); },

  // Perfil genérico de uma equipa, para quando ainda não se sabe quem vai fazer: média do preço de venda e do custo por hora
  // das pessoas dadas (as ativas da equipa). Quem não tem o valor preenchido não entra na respetiva média.
  perfilMedio(pessoas) {
    const media = k => { const v = (pessoas || []).map(r => this.n(r[k])).filter(x => x > 0); return v.length ? this.arred(v.reduce((s, x) => s + x, 0) / v.length) : 0; };
    // custoOculto: basta uma pessoa sem custo à vista para a média do custo não ser fiável (não se mostra nem se grava).
    return { n: (pessoas || []).length, precoVenda: media('precoVenda'), precoCusto: media('precoCusto'), custoOculto: (pessoas || []).some(r => r.custoOculto) };
  },
  // A linha fica sem consultor, marcada com o perfil (dados.perfil: a equipa, ou um perfil de js/orc-perfis.js) e com os valores COPIADOS.
  // Um perfil da lista leva também o nome (dados.perfil_nome), para o Excel e para as horas do projeto.
  aplicarPerfil(linha, perfilId, perfil, aoCusto) {
    this.aplicarConsultor(linha, { id: null, precoVenda: perfil.precoVenda, precoCusto: perfil.precoCusto, custoOculto: perfil.custoOculto }, aoCusto);
    linha.dados.perfil = perfilId;
    if (perfil.nome) linha.dados.perfil_nome = perfil.nome;
    return linha;
  },

  // ---------- Estados ----------
  // rascunho -> enviado | validado ; enviado -> validado | rejeitado ; rejeitado -> enviado ; validado -> enviado (só Admin)
  // anulado (a oportunidade recuou de «Proposta enviada»; só a base o põe) -> rascunho (reativar)
  // Só um validado por proposta (a base de dados também o garante).
  podeTransitar(de, para, ctx) {
    ctx = ctx || {};
    if (para === 'validado' && ctx.outroValidado) return false;
    const mapa = { rascunho: ['enviado', 'validado'], enviado: ['validado', 'rejeitado'], rejeitado: ['enviado'], anulado: ['rascunho'], validado: ctx.souAdmin ? ['enviado'] : [] };
    return (mapa[de] || []).includes(para);
  },
  // O valor de uma proposta é o reflexo dos seus orçamentos — sem orçamento, não tem valor. Conta o validado (adjudicado);
  // enquanto nenhum for validado, o Ativo; sem nenhum marcado, o da versão mais recente que não esteja rejeitada.
  // É a mesma ordem das funções da base (supabase/crm/crm_orcamento_ativo.sql). resumos: [{ versao, estado, total, ativo }].
  orcamentoDaProposta(resumos) {
    const v = (resumos || []).find(o => o.estado === 'validado');
    if (v) return v;
    const vivos = (resumos || []).filter(o => o.estado !== 'rejeitado' && o.estado !== 'anulado').sort((a, b) => (b.ativo ? 1 : 0) - (a.ativo ? 1 : 0) || b.versao - a.versao);
    return vivos.length ? vivos[0] : null;
  },
  // O Ativo é uma marca à parte do estado, no máximo um por proposta. Só conta enquanto vale: com outro já validado, manda esse.
  ehAtivo(o, resumos) { const v = o && o.ativo ? this.orcamentoDaProposta(resumos) : null; return !!v && v.id === o.id; },
  podeAtivar(o, resumos) {
    return !!o && !this.ehAtivo(o, resumos) && !['rejeitado', 'anulado'].includes(o.estado) && !(resumos || []).some(x => x.estado === 'validado' && x.id !== o.id);
  },
  // Só se envia o orçamento que vale para a proposta (é esse que a base marca como enviado). Devolve o outro que está à frente, ou null.
  outroAFrente(o, resumos) {
    const v = this.orcamentoDaProposta((resumos || []).filter(x => x.id !== o.id).concat(Object.assign({}, o, { ativo: !!((resumos || []).find(x => x.id === o.id) || o).ativo })));
    return v && v.id !== o.id ? v : null;
  },
  // Quadro dos orçamentos: uma coluna por estado, com o total e os mais recentes primeiro.
  colunas(resumos) {
    return Object.keys(this.ESTADOS).map(estado => {
      const orcamentos = (resumos || []).filter(o => o.estado === estado).sort((a, b) => String(b.criado_em || '').localeCompare(String(a.criado_em || '')));
      return { estado, orcamentos, total: orcamentos.reduce((s, o) => s + this.n(o.total), 0) };
    });
  },
  valorDaProposta(resumos) {
    const o = this.orcamentoDaProposta(resumos);
    return o ? { valor: this.n(o.total), versao: o.versao, estado: o.estado } : { valor: 0, versao: null, estado: null };
  },
  // Preço final de cada área do orçamento, para a base de dados repartir o valor da oportunidade por área: [{ id, valor }] (€, 2 casas).
  // Uma área sem preço calculável (linhas com o custo reservado) fica com valor null: a base mantém o que lá estiver.
  valoresPorArea(orc) {
    const c = this.calcOrcamento(orc);
    return (c.areas || []).map(a => ({ id: a.area.id, valor: a.precoFinal === null || a.precoFinal === undefined || !isFinite(a.precoFinal) ? null : this.arred(a.precoFinal) }));
  },
  // Só o rascunho se edita; os restantes são registos fechados (para alterar, nova versão).
  editavel(orc) { return orc.estado === 'rascunho'; },
  proximaVersao(orcamentos, propostaId) {
    return orcamentos.filter(o => o.proposta_id === propostaId).reduce((m, o) => Math.max(m, Number(o.versao) || 0), 0) + 1;
  },
  // Problemas que impedem enviar/validar (erros) e coisas a rever (avisos).
  verificar(orc) {
    const erros = [], avisos = [];
    if (this.ehAcademia(orc)) { if (!(orc.areas || []).some(a => (a.linhas || []).some(l => l.seccao === 'acao'))) erros.push('Acrescenta pelo menos uma ação de formação.'); }
    else if (!(orc.areas || []).length) erros.push('Acrescenta pelo menos uma área (departamento).');
    const calc = this.calcOrcamento(orc);
    if (!(calc.total > 0)) erros.push('O orçamento tem preço final 0 €.');
    (orc.areas || []).forEach(a => (a.linhas || []).forEach(l => {
      const d = l.dados || {};
      const fin = this.porFinanciamento(orc);
      if (['consultoria', 'formacao'].includes(l.seccao) && !this.linhaOculta(l) && !this.n(fin ? d.custo_hora : d.valor_hora)) avisos.push(`${a.nome}: "${l.descricao || this.rotuloSeccao(l.seccao)}" sem ${fin ? 'custo' : 'valor'}/hora.`);
      if (l.seccao === 'consultoria' && !this.n(d.horas)) avisos.push(`${a.nome}: "${l.descricao || 'consultoria'}" sem horas.`);
      if (l.seccao === 'produto' && this.n(d.preco_venda) < this.n(d.preco_custo)) avisos.push(`${a.nome}: "${l.descricao || 'produto'}" vende abaixo do custo.`);
      if (l.seccao === 'acao') {
        const c = d.calc || {}, nome = `${a.nome}: ação "${l.descricao || 'sem nome'}"`;
        if (!this.n(c.final)) avisos.push(`${nome} sem preço (falta o formador, as horas ou o custo).`);
        else if (c.estado === 'critica') avisos.push(`${nome} com margem abaixo do mínimo (${this.pct(c.margemPct)}).`);
        else if (c.estado === 'rever') avisos.push(`${nome} com margem abaixo da recomendada (${this.pct(c.margemPct)}).`);
        if (c.descontoAcimaDoMaximo) avisos.push(`${nome} com desconto acima do máximo permitido.`);
        if (c.precoManualAbaixoDaMonitoria) avisos.push(`${nome}: o preço manual é inferior à monitoria — foi ignorado.`);
      }
    }));
    return { erros, avisos };
  },
  rotuloSeccao(k) { return (this.SECCOES.find(s => s.k === k) || {}).rotulo || k; },

  // Cópia para uma nova versão (rascunho): novos ids, mesmos valores (os valores/hora congelados mantêm-se).
  duplicar(orc, gerarId, versao) {
    return {
      ...orc, id: gerarId(), versao, estado: 'rascunho', validado_em: null, criado_em: null, atualizado_em: null,
      areas: (orc.areas || []).map(a => ({ ...a, id: gerarId(), linhas: (a.linhas || []).map(l => ({ ...l, id: gerarId(), dados: JSON.parse(JSON.stringify(l.dados || {})) })) }))
    };
  },

  // ---------- Faturação sobre o orçamento validado (Fase 2) ----------
  // Horas totais do orçamento (consultoria + formação com preparação + horas de deslocação): as "horas vendidas" do projeto.
  horasOrcamento(orc) {
    let h = 0;
    (orc.areas || []).forEach(a => (a.linhas || []).forEach(l => {
      const d = l.dados || {};
      if (l.seccao === 'consultoria') h += this.n(d.horas);
      else if (l.seccao === 'formacao') h += this.n(d.horas_sessao) + this.n(d.horas_prep);
      else if (l.seccao === 'deslocacao') h += this.n(d.horas);
      else if (l.seccao === 'acao') h += this.n((d.calc || {}).horas);
    }));
    return h;
  },
  // Horas de cada área (equipa) do orçamento: [{ equipaId, horas }].
  horasPorArea(orc) {
    const m = new Map();
    (orc.areas || []).forEach(a => {
      const h = a.equipa_id ? this.horasOrcamento({ areas: [a] }) : 0;
      if (h > 0) m.set(a.equipa_id, this.arred((m.get(a.equipa_id) || 0) + h));
    });
    return [...m].map(([equipaId, horas]) => ({ equipaId, horas }));
  },
  // Cópia do orçamento que fica no projeto: total e valor de cada rubrica (os da vista do cliente, que somam o total).
  baseDoOrcamento(orc) {
    if (this.soLeituraPorCusto(orc)) throw new Error('Não tens acesso ao custo de todas as pessoas deste orçamento de I&D: pede a alguém que o veja para o usar no projeto.');
    const pc = this.propostaCliente(orc);
    return {
      orcamentoId: orc.id, versao: orc.versao, total: pc.total, horas: this.arred(this.horasOrcamento(orc)), porArea: this.horasPorArea(orc),
      taxaAlocacao: this.porFinanciamento(orc) ? this.taxaAlocacao(orc) : null, taxaFinanciamento: this.porFinanciamento(orc) ? this.n(orc.taxa_financiamento) : null,
      rubricas: this.RUBRICAS.map(r => ({ k: r.k, rotulo: r.rotulo, valor: pc.investimento[r.k] }))
    };
  },
  // Uma linha de fatura por rubrica: { k, tipo: 'percentagem'|'valor', percentagem, valor } -> €.
  valorLinhaRubrica(linha, rubricas) {
    if (linha.tipo === 'valor') return this.arred(this.n(linha.valor));
    const r = (rubricas || []).find(x => x.k === linha.k);
    return r ? this.arred(this.n(r.valor) * this.n(linha.percentagem) / 100) : 0;
  },
  valorRubricas(linhas, rubricas) {
    return this.arred((linhas || []).reduce((s, l) => s + this.valorLinhaRubrica(l, rubricas), 0));
  },
  // Quanto já está previsto por rubrica nas OUTRAS faturas "por rubricas" (as faturas só por % do valor vendido não
  // se repartem por rubricas, por isso não contam aqui).
  planeadoPorRubrica(faturas, rubricas, ignorarId) {
    const m = {};
    (rubricas || []).forEach(r => { m[r.k] = 0; });
    (faturas || []).filter(f => f.tipo === 'rubricas' && f.id !== ignorarId).forEach(f => (f.rubricas || []).forEach(l => {
      if (l.k in m) m[l.k] = this.arred(m[l.k] + this.valorLinhaRubrica(l, rubricas));
    }));
    return m;
  },
  // Rubricas em que esta fatura, somada às outras, ultrapassa o orçamento: [{ k, rotulo, excesso }].
  excessosRubricas(linhas, rubricas, faturas, idAtual) {
    const outros = this.planeadoPorRubrica(faturas, rubricas, idAtual), excessos = [];
    (rubricas || []).forEach(r => {
      const nesta = this.arred((linhas || []).filter(l => l.k === r.k).reduce((s, l) => s + this.valorLinhaRubrica(l, rubricas), 0));
      const exc = this.arred(outros[r.k] + nesta - this.n(r.valor));
      if (exc > 0.005) excessos.push({ k: r.k, rotulo: r.rotulo, excesso: exc });
    });
    return excessos;
  },

  // ---------- Formatação ----------
  // null = valor reservado (custo/margem sem acesso): mostra-se «—», nunca «0 €».
  euro(v) { return v === null ? '—' : (Number(v) || 0).toLocaleString('pt-PT', { style: 'currency', currency: 'EUR' }); },
  pct(v) { return v === null ? '—' : `${(Math.round((Number(v) || 0) * 1000) / 10).toLocaleString('pt-PT')}%`; }
};
if (typeof module !== 'undefined') module.exports = OrcLogica;
