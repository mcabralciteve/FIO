// Previsão de reconhecimento e faturação — contas puras (sem DOM nem estado da app), testadas em tests/previsao-logica.test.js.
//
// Fase A: só o que já está CONTRATADO (projetos):
//   Reconhecimento = o valor por reconhecer (valor vendido − o que as horas já feitas reconheceram, pelo mesmo método do
//                    Acompanhamento Financeiro: valorVendido × horas registadas ÷ horas vendidas) repartido pelos meses conforme
//                    as horas que faltam no plano (Gantt), a €/h = valor vendido ÷ horas vendidas; o que não tem horas no
//                    plano reparte-se pelos dias úteis que faltam até ao fim do projeto;
//   Faturação      = as faturas por emitir, no mês previsto (as em atraso passam para o mês atual).
// A mesma estrutura serve, na Fase B, para as oportunidades ponderadas.
const PrevisaoLogica = {
  _utc(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); },
  _iso(dt) { return dt.toISOString().slice(0, 10); },
  r2(n) { return Math.round(n * 100) / 100; },

  TIPOS_PROJETO: { servicos: 'Serviços', id: 'I&D' },
  // Segmento do Planeamento (Gantt, Projetos, Portefólio, Acompanhamento): '' = todos; 'servicos' | 'id'; 'sem' = por classificar.
  // Só conta o tipo definido no próprio projeto (o mesmo critério da Capacidade).
  segmentoDoProjeto(p) { const t = (p && p.tipoProjeto) || ''; return t === 'servicos' || t === 'id' ? t : 'sem'; },
  noSegmento(p, segmento) { return !segmento || this.segmentoDoProjeto(p) === segmento; },
  contarSegmentos(lista) {
    const c = { total: lista.length, servicos: 0, id: 0, sem: 0 };
    lista.forEach(p => { c[this.segmentoDoProjeto(p)]++; });
    return c;
  },
  // Tipo efetivo de um projeto: o que está definido no próprio projeto; senão o do tipo da oportunidade ligada no CRM (pelo
  // nome: "…I&D…" → I&D, "…Serviços…" → Serviços); senão "Sem tipo". "origem" diz de onde veio (para pedir a classificação).
  tipoDeProjeto({ tipoProjeto, tipoCrmNome }) {
    if (tipoProjeto && this.TIPOS_PROJETO[tipoProjeto]) return { codigo: tipoProjeto, rotulo: this.TIPOS_PROJETO[tipoProjeto], origem: 'projeto' };
    const n = String(tipoCrmNome || '').trim();
    if (n) {
      if (/i\s*&\s*d|investiga/i.test(n)) return { codigo: 'id', rotulo: this.TIPOS_PROJETO.id, origem: 'crm' };
      if (/servi/i.test(n)) return { codigo: 'servicos', rotulo: this.TIPOS_PROJETO.servicos, origem: 'crm' };
      return { codigo: '', rotulo: n, origem: 'crm' };
    }
    return { codigo: '', rotulo: 'Sem tipo', origem: 'nenhuma' };
  },

  // 'AAAA-MM' do mês de "hojeISO" e dos n-1 seguintes.
  mesesHorizonte(hojeISO, n) {
    const out = [];
    const c = this._utc(hojeISO.slice(0, 7) + '-01');
    for (let i = 0; i < n; i++) { out.push(this._iso(c).slice(0, 7)); c.setUTCMonth(c.getUTCMonth() + 1); }
    return out;
  },
  vazio(meses) { const o = {}; meses.forEach(m => { o[m] = 0; }); return o; },
  // Os doze meses 'AAAA-MM' de um ano civil.
  mesesDoAno(ano) { return Array.from({ length: 12 }, (_, i) => `${ano}-${String(i + 1).padStart(2, '0')}`); },
  // Anos que se podem ver: desde o mais antigo com dados (no máximo 5 anos para trás) até "aFrente" anos depois do atual.
  anosComDados(datas, hojeISO, aFrente) {
    const atual = Number(hojeISO.slice(0, 4));
    let primeiro = atual;
    (datas || []).forEach(d => { const a = /^20\d\d-/.test(d || '') ? Number(d.slice(0, 4)) : atual; if (a < primeiro && a >= atual - 5) primeiro = a; });
    return Array.from({ length: atual + (aFrente === undefined ? 2 : aFrente) - primeiro + 1 }, (_, i) => primeiro + i);
  },

  // ---------- Orçamento de horas por área (projetos de I&D) ----------
  // p.horasArea: [{ equipaId, horas }]. Só conta nos projetos de I&D. Devolve { equipaId: horas } ou null (sem orçamento por área).
  // O que as áreas não cobrem do total de horas vendidas (quando o total vem do orçamento do Comercial) fica na área do projeto.
  orcamentoPorArea(p) {
    if (!p || p.tipoProjeto !== 'id') return null;
    const out = {};
    let soma = 0;
    (p.horasArea || []).forEach(l => {
      if (!l || !l.equipaId || !(l.horas > 0)) return;
      out[l.equipaId] = (out[l.equipaId] || 0) + l.horas;
      soma += l.horas;
    });
    if (!(soma > 0)) return null;
    const resto = (p.horasVendidas || 0) - soma;
    if (resto > 0.005) out[p.equipaId || ''] = (out[p.equipaId || ''] || 0) + resto;
    return out;
  },

  // Fração de cada área no orçamento por área (somam 1). null sem orçamento por área.
  quotas(porArea) {
    const total = Object.values(porArea || {}).reduce((s, h) => s + h, 0);
    if (!(total > 0)) return null;
    return Object.fromEntries(Object.entries(porArea).map(([eq, h]) => [eq, h / total]));
  },

  // Por que áreas se reparte o que falta reconhecer e ainda não tem horas no Gantt: o que cada uma ainda tem por planear
  // (orçamento − registadas − por fazer no Gantt). Se nenhuma tem saldo, pelas quotas do orçamento.
  //   registadas: { equipaId: horas }; tarefas: [{ horasPorEquipa: { equipaId: horas por fazer } }]
  pesosPorPrever({ porArea, registadas, tarefas }) {
    if (!porArea) return null;
    const usadas = Object.assign({}, registadas);
    (tarefas || []).forEach(t => Object.entries(t.horasPorEquipa || {}).forEach(([eq, h]) => { usadas[eq] = (usadas[eq] || 0) + h; }));
    const saldo = {};
    Object.entries(porArea).forEach(([eq, h]) => { const s = h - (usadas[eq] || 0); if (s > 0.005) saldo[eq] = s; });
    return this.quotas(saldo) || this.quotas(porArea);
  },

  // ---------- I&D: a receita reparte-se pelas áreas segundo o CUSTO ----------
  // O financiamento é sobre os custos com pessoal, por isso a parte de cada área num I&D é a do seu custo (horas × custo/hora),
  // e não a das suas horas. Devolve (equipaId, pessoa?) → peso de UMA hora: o custo/hora da pessoa; sem pessoa (ou sem custo na
  // ficha), o custo médio da equipa e, na falta dele, o de todos. null nos outros projetos (ou sem custos): contam as horas.
  //   ativos: recursos { equipaId, precoCusto, custosAntes } que fazem as médias.
  // Com a data (3.º argumento) usa os custos desse mês: uma mudança de custo não altera a repartição dos meses anteriores.
  C() { return typeof CustosLogica !== 'undefined' ? CustosLogica : require('./custos-logica.js'); },
  pesoDaHora(p, ativos) {
    if (!p || p.tipoProjeto !== 'id') return null;
    const medias = mes => {
      const soma = {}, n = {};
      let total = 0, k = 0;
      (ativos || []).forEach(r => {
        const c = r.custoOculto ? 0 : this.C().noMes(r, mes);
        if (!(c > 0)) return;
        const eq = r.equipaId || '';
        soma[eq] = (soma[eq] || 0) + c; n[eq] = (n[eq] || 0) + 1;
        total += c; k++;
      });
      return { k, geral: k ? total / k : 0, daEquipa: eq => (n[eq] ? soma[eq] / n[eq] : 0) };
    };
    const atual = medias(''), porMes = new Map();
    if (!atual.k) return null;
    return (equipaId, pessoa, data) => {
      const mes = String(data || '').slice(0, 7);
      if (!porMes.has(mes)) porMes.set(mes, mes ? medias(mes) : atual);
      const m = porMes.get(mes);
      return (pessoa && this.C().noMes(pessoa, mes)) || m.daEquipa(equipaId) || m.geral || atual.geral;   // mês sem custo nenhum: todas as horas pesam o mesmo
    };
  },
  // { equipaId: horas } → o mesmo pesado pelo custo de cada equipa. Sem peso (não é I&D) ou sem horas, fica como está.
  ponderar(porEquipa, peso, data) {
    if (!porEquipa || !peso) return porEquipa;
    return Object.fromEntries(Object.entries(porEquipa).map(([eq, h]) => [eq, h * peso(eq, null, data)]));
  },

  // A parte "k" (0 a 1) de um resultado de faturacaoContratada.
  escalarFaturas(fat, k) {
    return {
      porMes: Object.fromEntries(Object.entries(fat.porMes).map(([m, v]) => [m, v * k])),
      emAtraso: fat.emAtraso * k, nEmAtraso: k > 0 ? fat.nEmAtraso : 0, foraDoHorizonte: fat.foraDoHorizonte * k,
      depois: fat.depois * k, semData: fat.semData * k, total: fat.total * k
    };
  },

  // ---------- Realizado (meses já passados e o que já aconteceu no mês atual) ----------
  // De UM projeto, em cada um dos "meses" até ao atual: o reconhecido pelas horas registadas — o mesmo método do Acompanhamento
  // Financeiro, com o fecho no mês da data de conclusão — e as faturas emitidas (pelo mês de emissão). No mês atual conta tudo o que
  // está registado, mesmo com data mais à frente, para que realizado + previsto dê o valor do projeto. Os meses futuros ficam a zero.
  //   horas: [{ data, equipaId, valor, peso? }]; faturas: [{ emitida, dataEmissao, valor }]; dataConclusao: só nos concluídos.
  //   Com "peso" (I&D: horas × custo/hora, ver pesoDaHora), o valor de cada mês reparte-se pelas equipas pelo peso; quanto se
  //   reconhece continua a vir das horas.
  //   ocupacao (0 a 1, I&D): cada hora registada conta como 1/ocupacao horas do orçamento.
  // Devolve { rec, fat, recPorEquipa: { equipaId: { mês: € } } }. A parte de cada equipa num mês é a sua quota das horas desse mês
  // (num mês sem horas — o do fecho —, a das horas acumuladas; sem horas nenhumas, fica na equipa do projeto).
  // "quotas" (orçamento por área): onde fica o que se reconhece sem horas nenhumas, em vez da equipa do projeto; pode ser uma
  // função do mês ('AAAA-MM'), para usar os custos da época.
  realizadoDoProjeto({ valorVendido, horasVendidas, equipaProjeto, horas, faturas, dataConclusao, hojeISO, meses, quotas, ocupacao }) {
    const mesHoje = hojeISO.slice(0, 7);
    const rec = this.vazio(meses), fat = this.vazio(meses), recPorEquipa = {};
    const mesDe = iso => { const m = String(iso || '').slice(0, 7); return m > mesHoje ? mesHoje : m; };
    (faturas || []).forEach(f => {
      if (!f.emitida || !f.dataEmissao || !(f.valor > 0)) return;
      const m = mesDe(f.dataEmissao);
      if (m in fat) fat[m] += f.valor;
    });
    if (!(valorVendido > 0) || !(horasVendidas > 0)) return { rec, fat, recPorEquipa };
    const porMes = {}, pesoMes = {};                        // mês → { equipa → horas } e o mesmo com o peso de cada uma
    (horas || []).forEach(h => {
      const m = mesDe(h.data), eq = h.equipaId || equipaProjeto || '';
      const alvo = porMes[m] || (porMes[m] = {}), pesos = pesoMes[m] || (pesoMes[m] = {});
      alvo[eq] = (alvo[eq] || 0) + (h.valor || 0);
      pesos[eq] = (pesos[eq] || 0) + (h.peso !== undefined ? h.peso : (h.valor || 0));
    });
    const fecho = dataConclusao ? mesDe(dataConclusao) : '';
    const soma = o => Object.values(o).reduce((t, v) => t + v, 0);
    const acumEq = {};
    let acum = 0, anterior = 0;
    [...new Set([...Object.keys(porMes), ...(fecho ? [fecho] : []), ...meses])].filter(m => m <= mesHoje).sort().forEach(m => {
      const doMes = pesoMes[m] || {};
      Object.entries(porMes[m] || {}).forEach(([, h]) => { acum += h; });
      Object.entries(doMes).forEach(([eq, w]) => { acumEq[eq] = (acumEq[eq] || 0) + w; });
      const total = fecho && fecho <= m ? valorVendido : valorVendido * Math.min(1, acum / (ocupacao > 0 ? ocupacao : 1) / horasVendidas);
      const doValor = total - anterior;
      anterior = total;
      if (!(m in rec) || Math.abs(doValor) < 0.005) return;
      rec[m] = doValor;
      const base = soma(doMes) > 0 ? doMes : (acum > 0 ? acumEq : ((typeof quotas === 'function' ? quotas(m) : quotas) || { [equipaProjeto || '']: 1 }));
      const t = soma(base);
      Object.entries(base).forEach(([eq, h]) => { const parte = recPorEquipa[eq] || (recPorEquipa[eq] = this.vazio(meses)); parte[m] += doValor * h / t; });
    });
    return { rec, fat, recPorEquipa };
  },

  // Reparte "horas" de uma tarefa pelos meses, em partes iguais por dia útil de max(inicio, hoje) a fim. Uma tarefa que já
  // devia ter acabado (fim antes de hoje) mas ainda tem horas por fazer põe-nas no mês atual. Devolve { 'AAAA-MM': horas }.
  distribuirHorasPorMes(inicio, fim, horas, hojeISO) {
    const out = {};
    if (!(horas > 0)) return out;
    const mesHoje = hojeISO.slice(0, 7);
    if (!fim || fim < hojeISO) { out[mesHoje] = horas; return out; }
    const ini = inicio && inicio > hojeISO ? inicio : hojeISO;
    const dias = [];
    for (let d = this._utc(ini), f = this._utc(fim), g = 0; d <= f && g < 4000; d.setUTCDate(d.getUTCDate() + 1), g++) {
      const dow = d.getUTCDay();
      if (dow !== 0 && dow !== 6) dias.push(this._iso(d).slice(0, 7));
    }
    if (!dias.length) { out[ini.slice(0, 7)] = horas; return out; }      // só fins de semana: vai para o mês de início
    dias.forEach(m => { out[m] = (out[m] || 0) + horas / dias.length; });
    return out;
  },

  // Reconhecimento do backlog de UM projeto. tarefas: [{ inicio, fim, horasPorFazer }] (já descontado o que foi registado).
  // O backlog SEM horas no plano reparte-se pelos dias úteis que faltam no "prazo" do projeto ({ inicio, fim }), em partes iguais (a partir
  // de hoje, ou do início se for futuro); com o fim já ultrapassado conta no mês atual. Sem prazo (null ou sem fim) fica fora dos meses.
  //   porMes = tudo; porMesSemHoras = a parte (incluída em porMes) distribuída pelo prazo; situacaoPrazo: 'prazo' | 'atraso' | 'sem'.
  // Devolve null se o projeto não tem valor e horas vendidas (sem isso não há nada para reconhecer).
  reconhecimentoBacklog({ valorVendido, horasVendidas, horasRegistadas, tarefas, prazo, hojeISO, meses }) {
    if (!(valorVendido > 0) || !(horasVendidas > 0)) return null;
    const euroHora = valorVendido / horasVendidas;
    const reconhecidoHoje = valorVendido * Math.min(1, (horasRegistadas || 0) / horasVendidas);
    const porReconhecer = Math.max(0, valorVendido - reconhecidoHoje);
    const horasPorMes = {};
    (tarefas || []).forEach(t => {
      const d = this.distribuirHorasPorMes(t.inicio, t.fim, t.horasPorFazer, hojeISO);
      Object.entries(d).forEach(([m, h]) => { horasPorMes[m] = (horasPorMes[m] || 0) + h; });
    });
    const valorPlano = Object.values(horasPorMes).reduce((s, h) => s + h, 0) * euroHora;
    // O plano nunca pode reconhecer mais do que o valor que falta: se as horas por fazer excedem o backlog, reduz-se proporcionalmente.
    const fator = valorPlano > porReconhecer && valorPlano > 0 ? porReconhecer / valorPlano : 1;
    const porMes = this.vazio(meses);
    let dentro = 0;
    Object.entries(horasPorMes).forEach(([m, h]) => {
      const v = h * euroHora * fator;
      if (m in porMes) { porMes[m] += v; dentro += v; }
    });
    const calendarizado = Math.min(valorPlano, porReconhecer);
    const naoCalendarizado = Math.max(0, porReconhecer - calendarizado);            // backlog sem horas previstas no plano
    const fimPrazo = (prazo && prazo.fim) || '';
    const situacaoPrazo = !fimPrazo ? 'sem' : (fimPrazo < hojeISO ? 'atraso' : 'prazo');
    const porMesSemHoras = this.vazio(meses);
    if (fimPrazo) {
      Object.entries(this.distribuirHorasPorMes(prazo.inicio, fimPrazo, naoCalendarizado, hojeISO)).forEach(([m, v]) => {
        if (m in porMes) { porMesSemHoras[m] += v; porMes[m] += v; dentro += v; }
      });
    }
    return {
      euroHora, reconhecidoHoje, porReconhecer, porMes, porMesSemHoras, situacaoPrazo, fimPrazo,
      dentroDoHorizonte: dentro, calendarizado, naoCalendarizado,
      cobertura: porReconhecer > 0 ? calendarizado / porReconhecer : 1
    };
  },

  // Reparte o reconhecimento do backlog de UM projeto pelas EQUIPAS dos consultores (um projeto da DCS pode ter consultores da RPA:
  // cada equipa vê no mapa a sua parte). "rec" é o resultado de reconhecimentoBacklog; tarefas: [{ inicio, fim, horasPorEquipa:
  // { equipaId: horasPorFazer } }]. Em cada mês, o valor reconhecido reparte-se pelas horas por fazer de cada equipa nesse mês; a parte
  // do backlog com horas previstas reparte-se pelo total de horas por fazer de cada equipa; o que NÃO tem horas previstas (sem
  // consultor) fica na equipa do projeto, nos meses por onde foi distribuído (porMesSemHoras). Consultor sem equipa conta como da equipa do projeto (quem chama já o resolve em horasPorEquipa).
  // Com "pesosSemHoras" (orçamento de horas por área, ver pesosPorPrever), o que não tem horas previstas reparte-se por essas áreas.
  // A soma das partes é sempre igual ao projeto inteiro. Devolve { equipaId: { porMes, dentroDoHorizonte, calendarizado, naoCalendarizado, porReconhecer } }.
  repartirPorEquipa({ rec, tarefas, equipaProjeto, hojeISO, meses, pesosSemHoras }) {
    if (!rec) return {};
    const eqP = equipaProjeto || '';
    const horasEq = {};                                   // equipa → { mês → horas }, em TODOS os meses (também fora do horizonte)
    (tarefas || []).forEach(t => Object.entries(t.horasPorEquipa || {}).forEach(([eq, h]) => {
      const d = this.distribuirHorasPorMes(t.inicio, t.fim, h, hojeISO);
      const alvo = horasEq[eq] || (horasEq[eq] = {});
      Object.entries(d).forEach(([m, x]) => { alvo[m] = (alvo[m] || 0) + x; });
    }));
    const totalMes = {}, totalEq = {};
    let totalH = 0;
    Object.entries(horasEq).forEach(([eq, ms]) => Object.entries(ms).forEach(([m, x]) => {
      totalMes[m] = (totalMes[m] || 0) + x; totalEq[eq] = (totalEq[eq] || 0) + x; totalH += x;
    }));
    const out = {};
    const parte = eq => out[eq] || (out[eq] = { porMes: this.vazio(meses), porMesSemHoras: this.vazio(meses), dentroDoHorizonte: 0, calendarizado: 0, naoCalendarizado: 0, porReconhecer: 0 });
    if (!(totalH > 0) && !pesosSemHoras) {                // nenhuma hora prevista por consultor: tudo na equipa do projeto
      Object.assign(parte(eqP), { porMes: Object.assign({}, rec.porMes), porMesSemHoras: Object.assign({}, rec.porMesSemHoras), dentroDoHorizonte: rec.dentroDoHorizonte, calendarizado: rec.calendarizado, naoCalendarizado: rec.naoCalendarizado, porReconhecer: rec.porReconhecer });
      return out;
    }
    Object.keys(totalEq).forEach(eq => {
      const p = parte(eq);
      meses.forEach(m => {
        if (!(totalMes[m] > 0)) return;
        const v = (rec.porMes[m] - rec.porMesSemHoras[m]) * ((horasEq[eq][m] || 0) / totalMes[m]);
        p.porMes[m] = v; p.dentroDoHorizonte += v;
      });
      p.calendarizado = rec.calendarizado * totalEq[eq] / totalH;
    });
    Object.entries(pesosSemHoras || { [eqP]: 1 }).forEach(([eq, k]) => {
      const p = parte(eq);
      p.naoCalendarizado = rec.naoCalendarizado * k;
      meses.forEach(m => {
        const v = rec.porMesSemHoras[m] * k;
        p.porMesSemHoras[m] = v; p.porMes[m] += v; p.dentroDoHorizonte += v;
      });
    });
    Object.keys(out).forEach(eq => {
      out[eq].porReconhecer = out[eq].calendarizado + out[eq].naoCalendarizado;
      if (out[eq].porReconhecer < 0.005 && out[eq].dentroDoHorizonte < 0.005) delete out[eq];   // equipa sem nada neste projeto
    });
    return out;
  },
  // Reconhecimento só de algumas equipas (as partes escolhidas), com a mesma forma que reconhecimentoBacklog. "rec" é o do projeto inteiro
  // (de onde vêm reconhecidoHoje, euroHora…); "partes" são os valores de repartirPorEquipa a incluir (pode ser nenhuma = zeros).
  recDasPartes(rec, partes, meses) {
    const s = f => partes.reduce((t, p) => t + f(p), 0);
    const r = Object.assign({}, rec, {
      porMes: this.somar(partes.map(p => p.porMes), meses), porMesSemHoras: this.somar(partes.map(p => p.porMesSemHoras), meses), dentroDoHorizonte: s(p => p.dentroDoHorizonte),
      calendarizado: s(p => p.calendarizado), naoCalendarizado: s(p => p.naoCalendarizado), porReconhecer: s(p => p.porReconhecer)
    });
    r.cobertura = r.porReconhecer > 0 ? r.calendarizado / r.porReconhecer : 1;
    return r;
  },

  // ---------- Faturação dos projetos de I&D ----------
  // Os projetos de I&D não têm faturação: apresentam-se as despesas e o ponto de situação, e o valor reconhece-se pela execução.
  // "Sem faturação" = é de I&D, ou está marcado assim no projeto.
  semFaturacao(p) { return !!p && (p.tipoProjeto === 'id' || !!p.semFaturacao); },

  // ---------- Ocupação prevista (projetos de I&D) ----------
  // O financiamento paga o orçamento de horas mesmo que a equipa o faça em menos tempo. "ocupacaoPrevista" (%) diz quanto do
  // tempo orçamentado se espera gastar: a 60%, cada hora registada vale 1/0,6 h do orçamento (no reconhecimento) e das horas do
  // orçamento só 60% custam tempo — o resto fica livre para serviços. Sem percentagem, ou fora do I&D, vale 100%.
  ocupacao(p) {
    const v = p && p.tipoProjeto === 'id' ? Number(p.ocupacaoPrevista) : 0;
    return v > 0 && v < 100 ? v / 100 : 1;
  },
  // Horas do orçamento que as horas registadas representam.
  horasEquivalentes(p, horas) { return (horas || 0) / this.ocupacao(p); },
  // Capacidade libertada em cada mês por UMA parte do reconhecimento previsto: horas do orçamento desse mês × (1 − ocupação).
  horasLibertadas(porMes, euroHora, ocupacao, meses) {
    const out = this.vazio(meses);
    if (!(euroHora > 0) || !(ocupacao > 0 && ocupacao < 1)) return out;
    meses.forEach(m => { out[m] = ((porMes && porMes[m]) || 0) / euroHora * (1 - ocupacao); });
    return out;
  },

  // Faturas por emitir de UM projeto, por mês. faturas: [{ dataPrevista, valor, emitida }]. As com data anterior ao mês atual
  // ficam no mês atual ("em atraso"); as que caem fora dos "meses" ficam de fora ("foraDoHorizonte"; "depois" = as posteriores ao
  // último desses meses); as sem data são "semData".
  faturacaoContratada({ faturas, hojeISO, meses }) {
    const porMes = this.vazio(meses);
    const mesHoje = hojeISO.slice(0, 7);
    const r = { porMes, emAtraso: 0, nEmAtraso: 0, foraDoHorizonte: 0, depois: 0, semData: 0, total: 0 };
    const ultimo = meses[meses.length - 1];
    (faturas || []).forEach(f => {
      if (f.emitida || !(f.valor > 0)) return;
      r.total += f.valor;
      if (!f.dataPrevista) { r.semData += f.valor; return; }
      let m = f.dataPrevista.slice(0, 7);
      if (m < mesHoje) { m = mesHoje; r.emAtraso += f.valor; r.nEmAtraso++; }
      if (m in porMes) porMes[m] += f.valor; else { r.foraDoHorizonte += f.valor; if (m > ultimo) r.depois += f.valor; }
    });
    return r;
  },

  // ---------- Fase B: oportunidades ponderadas ----------
  // Meses 'AAAA-MM': somar/diferença.
  addMeses(mes, n) {
    const [a, m] = mes.split('-').map(Number);
    const t = a * 12 + (m - 1) + n;
    return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
  },
  diffMeses(de, ate) {
    const [a1, m1] = de.split('-').map(Number), [a2, m2] = ate.split('-').map(Number);
    return (a2 * 12 + m2) - (a1 * 12 + m1);
  },

  // Último dia ('AAAA-MM-DD') de um mês 'AAAA-MM'.
  ultimoDiaDoMes(mes) {
    const [a, m] = mes.split('-').map(Number);
    return this._iso(new Date(Date.UTC(a, m, 0)));
  },
  // Datas do projeto que nasce de uma oportunidade: do dia 1 do mês de início ao último dia do último mês de trabalho.
  datasDoTrabalho(inicioMes, duracao) {
    const dur = Math.max(1, Math.round(duracao || 1));
    return { inicio: inicioMes + '-01', fim: this.ultimoDiaDoMes(this.addMeses(inicioMes, dur - 1)) };
  },

  // ---------- Plano de faturação por marcos ----------
  // Cada fatura do plano está ligada a um marco do projeto: 'adjudicacao' (data prevista de fecho), 'execucao' (quando o trabalho
  // chega a X%: início + X% da duração, em dias — um projeto de 60 dias com 50% dá o dia 30), 'final' (último dia do trabalho).
  // Sem marco = outra data (ou o mês fixo do plano de antes). Uma data escrita à mão (dataFixa) vale sempre mais que o marco.
  MARCOS: { adjudicacao: 'Adjudicação', execucao: 'X% de execução', final: 'Final do projeto' },
  diasEntre(de, ate) { return Math.round((Date.parse(ate + 'T00:00:00Z') - Date.parse(de + 'T00:00:00Z')) / 86400000); },
  somarDias(iso, n) { return this._iso(new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000)); },
  // Data (AAAA-MM-DD) de uma fatura do plano. f: { marco, execPct, mes, dataFixa }; ctx: { fechoISO, inicioMes, duracao }.
  dataDoMarco(f, ctx) {
    if (f.dataFixa) return f.dataFixa;
    const t = this.datasDoTrabalho(ctx.inicioMes, ctx.duracao);
    if (f.marco === 'adjudicacao') return ctx.fechoISO || t.inicio;
    if (f.marco === 'final') return t.fim;
    if (f.marco === 'execucao') {
      const pct = Math.max(0, Math.min(100, Number(f.execPct) || 0));
      return this.somarDias(t.inicio, Math.round(this.diasEntre(t.inicio, t.fim) * pct / 100));
    }
    return this.ultimoDiaDoMes(f.mes);   // mês fixo
  },
  // Plano de faturação com as datas: [{ marco, execPct, pct, dataFixa, data, mes }] por ordem de data. linhas: [{ marco, execPct, mes, pct, dataFixa }].
  resolverPlano(linhas, ctx) {
    return (linhas || []).map(f => {
      const data = this.dataDoMarco(f, ctx);
      return Object.assign({ marco: f.marco || null, execPct: f.marco === 'execucao' ? (Number(f.execPct) || 0) : null, pct: Number(f.pct) || 0, dataFixa: f.dataFixa || null, data, mes: data.slice(0, 7) },
        f.descricao ? { descricao: f.descricao } : {});
    }).sort((a, b) => a.data.localeCompare(b.data));
  },
  // Texto curto de um marco ("Adjudicação", "50% de execução", "Final do projeto"; sem marco: "Outra data" ou "Mês fixo").
  rotuloMarco(f) {
    if (f.marco === 'execucao') return `${Math.round((Number(f.execPct) || 0) * 100) / 100}% de execução`;
    return this.MARCOS[f.marco] || (f.dataFixa ? 'Outra data' : 'Mês fixo');
  },

  // Início do trabalho de uma oportunidade: o previsto (se definido), senão "N meses depois da data prevista de fecho" (N do
  // tipo), senão o mês seguinte ao atual. origem: 'definido' | 'defeito' | 'sem-fecho'.
  inicioDaOportunidade({ inicioPrevisto, dataFecho, aposFecho, hojeISO }) {
    if (inicioPrevisto) return { mes: inicioPrevisto.slice(0, 7), origem: 'definido' };
    if (dataFecho) return { mes: this.addMeses(dataFecho.slice(0, 7), aposFecho === undefined || aposFecho === null ? 1 : aposFecho), origem: 'defeito' };
    return { mes: this.addMeses(hojeISO.slice(0, 7), 1), origem: 'sem-fecho' };
  },

  // Reconhecimento e faturação de UMA oportunidade, já com o peso (probabilidade, ou 1) aplicado.
  //   inicioMes: 'AAAA-MM'; duracao: meses; plano: [{ mes: 'AAAA-MM', pct }] (vazio = a faturação acompanha o trabalho, com
  //   "atrasoFat" meses de atraso). Um trabalho cujo início já passou conta só os meses que faltam a partir do mês atual; um que já
  //   devia ter acabado fica no mês atual. O que cai fora dos "meses" do horizonte não entra (devolve-se em "foraDoHorizonte").
  oportunidadeNoMapa({ valor, peso, inicioMes, duracao, plano, atrasoFat, hojeISO, meses, semFaturacao }) {
    const total = (valor || 0) * (peso === undefined ? 1 : peso);
    const mesHoje = hojeISO.slice(0, 7);
    const dur = Math.max(1, Math.round(duracao || 1));
    const fimMes = this.addMeses(inicioMes, dur - 1);
    const ini = inicioMes < mesHoje ? mesHoje : inicioMes;
    const n = fimMes < mesHoje ? 1 : this.diffMeses(ini, fimMes) + 1;
    const calendario = [];                                   // [{ mes, valor }] de todo o trabalho (mesmo fora do horizonte)
    for (let i = 0; i < n; i++) calendario.push({ mes: this.addMeses(ini, i), valor: total / n });
    const rec = this.vazio(meses), fat = this.vazio(meses);
    let recFora = 0, fatFora = 0;
    calendario.forEach(c => { if (c.mes in rec) rec[c.mes] += c.valor; else recFora += c.valor; });
    const temPlano = !semFaturacao && !!(plano && plano.length);
    const planoSoma = temPlano ? plano.reduce((s, p) => s + (Number(p.pct) || 0), 0) : 100;
    if (temPlano) {
      plano.forEach(p => {
        const m = p.mes < mesHoje ? mesHoje : p.mes;
        const v = total * (Number(p.pct) || 0) / 100;
        if (m in fat) fat[m] += v; else fatFora += v;
      });
    } else if (!semFaturacao) {
      calendario.forEach(c => { const m = this.addMeses(c.mes, atrasoFat === undefined ? 1 : atrasoFat); if (m in fat) fat[m] += c.valor; else fatFora += c.valor; });
    }
    return { rec, fat, total, inicio: ini, meses: n, temPlano, planoSoma, recFora, fatFora };
  },

  // ---------- Rentabilidade: custos das pessoas ----------
  // Dias úteis (segunda a sexta, sem feriados) do mês "mes", entre desdeISO e ateISO (ambos opcionais e inclusive).
  diasUteisDoMes(mes, feriados, desdeISO, ateISO) {
    let ini = mes + '-01', fim = this.ultimoDiaDoMes(mes);
    if (desdeISO && desdeISO > ini) ini = desdeISO;
    if (ateISO && ateISO < fim) fim = ateISO;
    let n = 0;
    for (let d = ini; d <= fim; d = this.somarDias(d, 1)) {
      const dow = this._utc(d).getUTCDay();
      if (dow !== 0 && dow !== 6 && !(feriados && feriados.has(d))) n++;
    }
    return n;
  },
  // Uma pessoa conta no custo do que está filtrado? Com equipa, segue a equipa (casaEquipa). Sem equipa (o caso dos diretores), conta no
  // seu departamento inteiro: nunca numa área; com o âmbito limitado a algumas áreas, só se tiver todas as desse departamento.
  //   pessoa: { equipaId, deptId } (deptId = o da pessoa, ver PessoasLogica.departamentoDaPessoa); ambito: Set de equipas ou null (tudo).
  pessoaConta({ equipaId, deptId }, { equipa, dept, ambito, equipas, casaEquipa }) {
    if (equipaId) return casaEquipa(equipaId);
    if (equipa || (dept && deptId !== dept)) return false;
    if (!ambito) return true;
    const doDept = (equipas || []).filter(e => deptId && e.departamentoId === deptId);
    return doDept.length > 0 && doDept.every(e => ambito.has(e.id));
  },
  // Custo da equipa por mês: cada pessoa custa dias úteis × horasDia × custo/hora — férias incluídas (o salário é pago), feriados não.
  // Por omissão o mês atual conta só a partir de hoje (o que falta); com desdeISO = '' os meses contam inteiros (mapa do ano civil,
  // que inclui o já realizado). Quem tem data de saída conta até esse dia; uma pessoa inativa sem data de saída não conta.
  // Cada mês usa o custo que a pessoa tinha nesse mês. pessoas: [{ id, precoCusto, custosAntes, ativo, dataSaida }].
  custoEquipa({ pessoas, meses, hojeISO, feriados, horasDia, desdeISO }) {
    const porMes = this.vazio(meses), semCusto = [];
    const desde = desdeISO === undefined ? hojeISO : desdeISO;
    const corte = desde || (meses.length ? meses[0] + '-01' : hojeISO);
    let nPessoas = 0;
    const dias = new Map();                                        // "mês|até" → dias úteis (quase toda a gente partilha o mesmo)
    (pessoas || []).forEach(p => {
      if (p.dataSaida ? p.dataSaida < corte : p.ativo === false) return;
      if (p.custoOculto) return;                                   // o custo desta pessoa não é visível a quem vê o mapa: não conta nem avisa
      if (!(p.precoCusto > 0)) { semCusto.push(p.id); return; }
      nPessoas++;
      meses.forEach(m => {
        const chave = m + '|' + (p.dataSaida || '');
        if (!dias.has(chave)) dias.set(chave, this.diasUteisDoMes(m, feriados, desde, p.dataSaida || null));
        porMes[m] += dias.get(chave) * (horasDia || 8) * this.C().noMes(p, m);
      });
    });
    return { porMes, nPessoas, semCusto };
  },
  // Soma a "alvo" ({ mês: € }) o custo das horas por fazer de uma pessoa numa tarefa, repartidas como no reconhecimento.
  acumularCusto(alvo, inicio, fim, horas, custoHora, hojeISO) {
    if (!(horas > 0) || !(custoHora > 0)) return alvo;
    Object.entries(this.distribuirHorasPorMes(inicio, fim, horas, hojeISO)).forEach(([m, h]) => { if (m in alvo) alvo[m] += h * custoHora; });
    return alvo;
  },
  diferenca(a, b, meses) { const o = {}; meses.forEach(m => { o[m] = (a[m] || 0) - (b[m] || 0); }); return o; },
  // Margem em % da receita (null quando praticamente não há receita).
  margemPct(margem, receita) { return receita > 49 ? margem / receita * 100 : null; },

  // Soma séries mensais ({ 'AAAA-MM': valor }) de várias linhas.
  somar(series, meses) {
    const out = this.vazio(meses);
    series.forEach(s => meses.forEach(m => { out[m] += (s && s[m]) || 0; }));
    return out;
  },
  acumular(serie, meses) { let a = 0; const out = {}; meses.forEach(m => { a += serie[m] || 0; out[m] = a; }); return out; },
  total(serie, meses) { return meses.reduce((s, m) => s + (serie[m] || 0), 0); }
};
if (typeof module !== 'undefined') module.exports = PrevisaoLogica;
