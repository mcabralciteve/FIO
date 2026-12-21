// Orçamentação da Academia CITEVE — motor de cálculo (puro: sem DOM nem base de dados), testado em tests/orcamento-academia.test.js.
// Portado do "Orçamentação de Serviços" da Academia (HTML v3). Ao contrário da folha do DTD (valor/hora já com margem; o preço
// soma-se), aqui o PREÇO PARTE DO CUSTO: custos diretos + custos gerais, mais a margem pretendida (mínima, recomendada, premium).
//
// Uma "ação" é uma linha de orçamento (crm_orc_linhas, seccao 'acao', descricao = designação) numa área com modelo 'academia'.
// Os campos da ação ficam em `dados` (nomes do HTML original: hours, trainees, trainer, trainerHours, monitorRate, room…).
// O resultado do cálculo fica COPIADO em `dados.calc` (ver `snapshot`): é isso que o resto da app lê (totais, rubricas da
// faturação, horas, Excel) — assim um orçamento fechado nunca muda se a matriz de custos mudar depois, como o valor/hora
// copiado das Pessoas nas linhas do DTD. Num rascunho o editor volta a calcular a cada alteração.
//
// ctx = { matriz: [{ codigo, familia, nome, unidade, valor, ativo }], parametros: { minMargin, recommendedMargin, premiumMargin,
//   maxDiscount, coordinationPct, adminHours, generalCostsPct } }. Os valores reais (matriz e margens) vivem só na base de dados.
const OrcAcademia = {
  // Valores neutros, só para a app não rebentar enquanto a base de dados não tem os parâmetros; os reais definem-se em Configurações.
  PARAMETROS_PADRAO: { minMargin: 0.2, recommendedMargin: 0.3, premiumMargin: 0.4, maxDiscount: 0.1, coordinationPct: 0.1, adminHours: 1, generalCostsPct: 0.2 },
  LISTAS_PADRAO: {
    areas: ['Ambiente de Trabalho Saudável e Seguro', 'Competências Digitais e Inteligência Artificial', 'Sustentabilidade e Economia Circular', 'Tecnologias e Processos – Eficiência e Qualidade', 'Outra'],
    modalidades: ['Presencial — Academia', 'Presencial — Cliente', 'Online síncrona', 'E-learning assíncrona', 'Blended', 'Consultoria/serviço', 'Produção de conteúdos'],
    locais: ['Academia CITEVE', 'Instalações do cliente', 'Online', 'DSLC', 'Outro'],
    niveisElearning: ['Não aplicável', 'Base', 'Standard', 'Premium'],
    pacotesConteudos: ['Não aplicável', 'Básico', 'Standard', 'Premium', 'Personalizado']
  },
  NAO_APLICAVEL: 'Não aplicável',
  // Famílias da matriz de custos → rubrica da faturação (decisão 2026-12-18: repartir por rubricas). O que não está aqui conta como Formação.
  FAMILIA_RUBRICA: {
    'Deslocações e estadias': 'deslocacoes', 'Coordenação e gestão': 'consultoria',
    'Produção de conteúdos': 'produtos', 'Recursos técnicos avançados': 'produtos', 'Equipamentos': 'produtos',
    'Materiais pedagógicos': 'consumiveis', 'Consumíveis': 'consumiveis', 'Serviços externos': 'consumiveis'
  },
  RUBRICAS: ['consultoria', 'formacao', 'deslocacoes', 'consumiveis', 'produtos'],
  ESTADOS: { viavel: 'Viável', rever: 'Rever', critica: 'Crítica' },

  n(v) { const x = Number(String(v === null || v === undefined ? '' : v).replace(',', '.')); return Number.isFinite(x) ? x : 0; },
  clamp(v, min, max) { return Math.min(max, Math.max(min, v)); },
  tem(v) { return v !== null && v !== undefined && v !== ''; },
  // Euros → cêntimos inteiros (arredonda como o HTML original, sem erros de vírgula flutuante).
  cents(v) { const x = this.n(v); return Math.round((x + Math.sign(x) * Number.EPSILON * Math.max(1, Math.abs(x))) * 100); },

  // ---------- Matriz de custos ----------
  porCodigo(ctx, codigo) { return (ctx.matriz || []).find(r => r.codigo === codigo); },
  porNome(ctx, nome) { return (ctx.matriz || []).find(r => r.nome === nome); },
  taxaCodigo(ctx, codigo) { const r = this.porCodigo(ctx, codigo); return r && r.ativo !== false ? this.n(r.valor) : 0; },
  taxaNome(ctx, nome) { const r = this.porNome(ctx, nome); return r && r.ativo !== false ? this.n(r.valor) : 0; },
  elearning(ctx, nivel) {
    const k = { Base: 'BASE', Standard: 'STD', Premium: 'PREM' }[nivel];
    return k ? { h: this.taxaCodigo(ctx, `PLAT_ELEARN_${k}_H`), min: this.taxaCodigo(ctx, `PLAT_ELEARN_${k}_MIN`), pessoa: this.taxaCodigo(ctx, `PLAT_ELEARN_${k}_FORM`) } : { h: 0, min: 0, pessoa: 0 };
  },
  pacoteConteudos(ctx, pacote) {
    const k = { 'Básico': 'CONT_PACK_BAS', Standard: 'CONT_PACK_STD', Premium: 'CONT_PACK_PREM' }[pacote];
    return k ? this.taxaCodigo(ctx, k) : 0;
  },
  parametros(ctx) { return Object.assign({}, this.PARAMETROS_PADRAO, (ctx && ctx.parametros) || {}); },

  // ---------- Uma ação em branco ----------
  acaoNova() {
    return {
      area: '', modality: '', hours: 0, sessions: 1, trainees: 0, location: '', trainer: '', trainerHours: 0, monitorRate: null, custoInternoFormador: null,
      room: this.NAO_APLICAVEL, roomHours: 0, material: this.NAO_APLICAVEL, elearning: this.NAO_APLICAVEL, contentPackage: this.NAO_APLICAVEL, contentQty: 0, contentCustomCost: 0,
      coordination: 'Não', admin: 'Não', travel: 'Não', km: 0, meals: 0, nights: 0, parking: 0,
      externalServices: 0, licenses: 0, labTests: 0, consumables: 0, extras: [], discount: 0, manualFinalPrice: 0, notes: '',
      imputacao: { monitoria: [], travel: [] }
    };
  },

  // ---------- O cálculo de uma ação (porta fiel do calcAction do HTML) ----------
  calcAcao(a, ctx) {
    const p = this.parametros(ctx), n = v => this.n(v), tem = v => this.tem(v);
    const trainerHours = Math.max(0, n(a.trainerHours));
    const referenceRate = this.taxaNome(ctx, a.trainer);
    const trainerRate = tem(a.custoInternoFormador) && n(a.custoInternoFormador) >= 0 ? n(a.custoInternoFormador) : referenceRate;   // vazio = referência da matriz; 0 é um custo válido
    const trainerCost = trainerRate * trainerHours;
    const monitorRate = tem(a.monitorRate) ? Math.max(0, n(a.monitorRate)) : null;
    const monitorAmount = monitorRate === null ? 0 : this.cents(monitorRate * trainerHours) / 100;
    const monitorBase = monitorRate === null ? referenceRate * trainerHours : monitorAmount;
    const NA = this.NAO_APLICAVEL;
    const roomRate = !a.room || a.room === NA ? 0 : this.taxaNome(ctx, a.room), roomCost = roomRate * n(a.roomHours);
    const materialRate = !a.material || a.material === NA ? 0 : this.taxaNome(ctx, a.material), materialCost = materialRate * n(a.trainees);
    const el = this.elearning(ctx, a.elearning);
    const elearningCost = !a.elearning || a.elearning === NA ? 0 : Math.max(el.min, n(a.hours) * el.h + n(a.trainees) * el.pessoa);
    const contentUnit = this.pacoteConteudos(ctx, a.contentPackage);
    const contentCost = a.contentPackage === 'Personalizado' ? n(a.contentCustomCost) : (!a.contentPackage || a.contentPackage === NA ? 0 : contentUnit * n(a.contentQty || 1));
    const coordHours = a.coordination === 'Sim' ? n(a.hours) * n(p.coordinationPct) : 0, coordRate = this.taxaCodigo(ctx, 'RH_COORD_PED'), coordCost = coordHours * coordRate;
    const adminHours = a.admin === 'Sim' ? n(p.adminHours) : 0, adminRate = this.taxaCodigo(ctx, 'RH_ADM'), adminCost = adminHours * adminRate;
    const kmRate = this.taxaCodigo(ctx, 'DESL_KM_ATUAL'), mealRate = this.taxaCodigo(ctx, 'DESL_REF_STD'), nightRate = this.taxaCodigo(ctx, 'DESL_EST_NAC');
    const travelCost = a.travel === 'Sim' ? n(a.km) * kmRate + n(a.meals) * mealRate + n(a.nights) * nightRate + n(a.parking) : 0;
    const realCosts = n(a.externalServices) + n(a.licenses) + n(a.labTests) + n(a.consumables);
    let extrasCost = 0;
    const extraLines = (a.extras || []).map(x => {
      const r = this.porCodigo(ctx, x.code), unit = r && r.ativo !== false ? n(r.valor) : 0;
      const used = r && r.unidade === 'custo real' && n(x.override) > 0 ? n(x.override) : unit;
      const total = used * n(x.qty || 1);
      extrasCost += total;
      return Object.assign({}, x, { nome: r ? r.nome : x.code, unidade: r ? r.unidade : '', familia: r ? r.familia : '', valorUnit: used, total });
    });
    const otherDirect = roomCost + materialCost + elearningCost + contentCost + coordCost + adminCost + travelCost + realCosts + extrasCost;
    const direct = trainerCost + otherDirect;
    const extraTravelCost = extraLines.filter(x => String(x.code || '').startsWith('DESL_')).reduce((s, x) => s + x.total, 0);
    const generalCosts = direct * n(p.generalCostsPct), cost = direct + generalCosts;
    // A base comercial usa a referência da matriz ou a monitoria já fixada pelo utilizador (o custo interno do formador não entra no preço).
    const commercialCost = (otherDirect + (monitorRate === null ? referenceRate * trainerHours : 0)) * (1 + n(p.generalCostsPct));
    const safePrice = m => monitorAmount + (m < 1 && commercialCost > 0 ? commercialCost / (1 - m) : 0);
    const minimum = safePrice(n(p.minMargin)), recommended = safePrice(n(p.recommendedMargin)), premium = safePrice(n(p.premiumMargin));
    const discount = this.clamp(n(a.discount), 0, 0.99);
    const automatic = monitorAmount + (recommended - monitorAmount) * (1 - discount);
    const manualTooLow = n(a.manualFinalPrice) > 0 && this.cents(a.manualFinalPrice) < this.cents(monitorAmount);
    const final = n(a.manualFinalPrice) > 0 && !manualTooLow ? n(a.manualFinalPrice) : automatic;
    const finalCents = this.cents(final);
    const marginEuro = finalCents / 100 - cost, marginPct = finalCents > 0 ? marginEuro / (finalCents / 100) : 0;
    const estado = cost <= 0 ? '' : marginPct < n(p.minMargin) ? 'critica' : marginPct < n(p.recommendedMargin) ? 'rever' : 'viavel';
    const c = {
      trainerHours, trainerRate, trainerCost, referenceRate, monitorRate, monitorAmount, monitorBase, extraTravelCost, manualTooLow, finalCents,
      roomRate, roomCost, materialRate, materialCost, el, elearningCost, contentUnit, contentCost, coordHours, coordRate, coordCost, adminHours, adminRate, adminCost,
      kmRate, mealRate, nightRate, travelCost, realCosts, extrasCost, extraLines, direct, generalCosts, cost, minimum, recommended, premium, discount, automatic,
      final, marginEuro, marginPct, estado, desconto: n(a.discount), descontoMaximo: n(p.maxDiscount),
      perTrainee: n(a.trainees) > 0 ? final / n(a.trainees) : 0, perHour: n(a.hours) > 0 ? final / n(a.hours) : 0
    };
    c.rubricas = this.repartirRubricas(c, monitorRate === null ? referenceRate * trainerHours : 0);
    return c;
  },

  // Reparte o preço final pelas 5 rubricas da faturação, em cêntimos que somam exatamente o preço. A monitoria fixada ao cliente
  // vai toda para Formação; o resto reparte-se pelo peso do custo de cada componente (formador de referência incluído, se a
  // monitoria não estiver fixada). Sem custo nenhum, tudo em Formação.
  repartirRubricas(c, formadorReferencia) {
    const peso = { consultoria: 0, formacao: 0, deslocacoes: 0, consumiveis: 0, produtos: 0 };
    peso.formacao += c.roomCost + c.elearningCost + c.coordCost + c.adminCost + this.n(formadorReferencia);
    peso.deslocacoes += c.travelCost;
    peso.consumiveis += c.materialCost + c.realCosts;
    peso.produtos += c.contentCost;
    c.extraLines.forEach(x => { peso[this.FAMILIA_RUBRICA[x.familia] || 'formacao'] += x.total; });
    const monitoriaCents = c.monitorRate === null ? 0 : this.cents(c.monitorAmount);
    const restoCents = Math.max(0, c.finalCents - monitoriaCents);
    const total = this.RUBRICAS.reduce((s, k) => s + peso[k], 0);
    const cents = { consultoria: 0, formacao: monitoriaCents, deslocacoes: 0, consumiveis: 0, produtos: 0 };
    if (!(total > 0)) cents.formacao += restoCents;
    else {
      // Maior resto: cada rubrica leva a parte inteira e os cêntimos que sobram vão para as de maior resto.
      const brutos = this.RUBRICAS.map(k => ({ k, v: restoCents * peso[k] / total }));
      brutos.forEach(b => { b.i = Math.floor(b.v + 1e-9); b.r = b.v - b.i; cents[b.k] += b.i; });
      let sobra = restoCents - brutos.reduce((s, b) => s + b.i, 0);
      brutos.slice().sort((x, y) => y.r - x.r).forEach(b => { if (sobra > 0) { cents[b.k] += 1; sobra--; } });
    }
    // Se o preço final ficou abaixo da monitoria (não deve acontecer), a monitoria ajusta-se ao preço.
    if (c.finalCents < monitoriaCents) { cents.formacao = c.finalCents; }
    return cents;
  },

  // ---------- Imputação por departamento (percentagens em pontos-base: 10000 = 100%) ----------
  // Monitoria e deslocações antes dos acréscimos comerciais, repartidas pelas equipas; a parte não repartida fica "por imputar" (equipa_id '').
  imputacoes(a, c) {
    const bases = { monitoria: c.monitorBase, travel: c.travelCost + c.extraTravelCost }, out = [];
    ['monitoria', 'travel'].forEach(kind => {
      const linhas = ((a.imputacao || {})[kind] || []).filter(r => r && r.equipa_id), totalCents = this.cents(bases[kind]);
      let acumulado = 0, anterior = 0, atribuido = 0;
      linhas.forEach(r => {
        const bp = this.clamp(Math.round(this.n(r.shareBp)), 0, 10000 - atribuido);
        atribuido += bp; acumulado += bp;
        const alvo = Math.round(totalCents * acumulado / 10000);
        out.push({ tipo: kind, equipa_id: r.equipa_id, bp, cents: alvo - anterior });
        anterior = alvo;
      });
      if (atribuido < 10000 && totalCents - anterior !== 0) out.push({ tipo: kind, equipa_id: '', bp: 10000 - atribuido, cents: totalCents - anterior });
    });
    return out;
  },

  // ---------- O que fica guardado na ação ----------
  snapshot(a, ctx) {
    const c = this.calcAcao(a, ctx), e = v => Math.round((Number(v) + Number.EPSILON) * 100) / 100;
    return {
      v: 1, custo: e(c.cost), direto: e(c.direct), gerais: e(c.generalCosts), final: c.finalCents / 100, margem: e(c.marginEuro), margemPct: Math.round(c.marginPct * 10000) / 10000,
      estado: c.estado, minimo: e(c.minimum), recomendado: e(c.recommended), premium: e(c.premium),
      monitoria: e(c.monitorAmount), monitoriaFixada: c.monitorRate !== null, monitoriaBase: e(c.monitorBase), deslocacoes: e(c.travelCost + c.extraTravelCost),
      custos: { formador: e(c.trainerCost), sala: e(c.roomCost), material: e(c.materialCost), elearning: e(c.elearningCost), conteudos: e(c.contentCost), coordenacao: e(c.coordCost), administrativo: e(c.adminCost), deslocacao: e(c.travelCost), reais: e(c.realCosts), extras: e(c.extrasCost), gerais: e(c.generalCosts) },
      rubricas: Object.fromEntries(this.RUBRICAS.map(k => [k, c.rubricas[k] / 100])),
      horas: e(c.trainerHours + c.coordHours + c.adminHours),
      imputacao: this.imputacoes(a, c).map(r => ({ tipo: r.tipo, equipa_id: r.equipa_id, bp: r.bp, valor: r.cents / 100 })),
      descontoAcimaDoMaximo: c.desconto > c.descontoMaximo, precoManualAbaixoDaMonitoria: c.manualTooLow
    };
  },
  // Volta a calcular e a copiar o resultado para a ação (linha de orçamento: { descricao, dados }). Devolve o snapshot.
  atualizar(linha, ctx) {
    linha.dados = linha.dados || {};
    linha.dados.calc = this.snapshot(linha.dados, ctx);
    return linha.dados.calc;
  },
  numeroDaAcao(linhas) {
    const m = (linhas || []).reduce((mx, l) => Math.max(mx, this.n(((l.dados || {}).numero))), 0);
    return m + 1;
  },
  rotuloEstado(estado) { return Object.prototype.hasOwnProperty.call(this.ESTADOS, estado) ? this.ESTADOS[estado] : '—'; },
  // Para a classe CSS: o estado vem de dados.calc (gravado na base) e vai para o HTML, por isso só passam os conhecidos.
  classeEstado(estado) { return Object.prototype.hasOwnProperty.call(this.ESTADOS, estado) ? estado : 'nd'; }
};
if (typeof module !== 'undefined') module.exports = OrcAcademia;
