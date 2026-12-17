// Vista "Recursos" de um projeto — contas puras (sem DOM nem estado da app), testadas em tests/recursos-projeto-logica.test.js.
// Uma linha por pessoa com: horas do orçamento, planeadas no Gantt, reais, em falta e previsão final; custo, proveito e margem.
//
//   Planeado = horas atribuídas à pessoa nas tarefas (folhas) do Gantt.
//   Real     = horas registadas pela pessoa neste projeto (com ou sem tarefa associada).
//   Falta    = nas tarefas por concluir, o que está planeado e ainda não foi registado (nunca negativo). Projeto fechado: 0.
//   Previsão = Real + Falta.
//   Custo    = horas × custo/hora atual da pessoa (não há histórico de custos).
//   Proveito = o mesmo método do Acompanhamento e da Previsão: o valor vendido do projeto repartido pelas horas.
//              Real: valor × min(1, horas reais ÷ horas vendidas) (o valor inteiro se o projeto está concluído), repartido pela
//              quota de horas reais de cada pessoa. Previsão: o valor vendido todo, repartido pela quota da previsão.
//              Nos I&D a quota é a do custo das horas (horas × custo/hora), como no resto da app, e a ocupação prevista
//              faz cada hora real valer 1/ocupação horas do orçamento.
//   Tabela   = previsão × preço de venda da pessoa: o valor "a preço de tabela", só como referência (não existe nos I&D).
const RecursosProjetoLogica = {
  TOLERANCIA: 0.5, // horas: diferenças menores não geram aviso
  r2(n) { return Math.round((Number(n) || 0) * 100) / 100; },

  // projeto:   { valorVendido, horasVendidas, tipoProjeto, ocupacao (0 a 1), concluido, fechado (concluído ou cancelado) }
  // recursos:  [{ id, nome, papel, precoCusto, precoVenda }]
  // orcamento: [{ recursoId, horas }] ou null (projeto sem orçamento de horas)
  // tarefas:   [{ id, nome, recursoId, planeado, registado, concluida }]   (uma por tarefa-folha e pessoa)
  // registos:  [{ pessoa (nome), horas }]   (os registos deste projeto)
  calcular({ projeto, recursos, orcamento, tarefas, registos }) {
    const p = projeto || {}, r2 = n => this.r2(n), tol = this.TOLERANCIA;
    const id = p.tipoProjeto === 'id';
    const linhas = new Map();
    const porNome = new Map();
    (recursos || []).forEach(r => { if (!porNome.has(r.nome)) porNome.set(r.nome, r); });
    const nova = (r) => ({
      recursoId: r ? r.id : null, nome: r ? r.nome : 'Registos sem pessoa na lista', papel: r ? r.papel || '' : '',
      precoCusto: r ? Number(r.precoCusto) || 0 : 0, precoVenda: r ? Number(r.precoVenda) || 0 : 0,
      orcamento: null, planeado: 0, real: 0, falta: 0, tarefas: [], alertas: []
    });
    const linhaDe = (r) => {
      const chave = r ? r.id : '';
      if (!linhas.has(chave)) linhas.set(chave, nova(r));
      return linhas.get(chave);
    };
    const recursoPorId = new Map((recursos || []).map(r => [r.id, r]));

    const temOrcamento = Array.isArray(orcamento);
    let orcamentoSemPessoa = 0;
    (orcamento || []).forEach(l => {
      const h = Number(l.horas) || 0;
      if (!(h > 0)) return;
      const r = recursoPorId.get(l.recursoId);
      if (!r) { orcamentoSemPessoa += h; return; }
      const linha = linhaDe(r);
      linha.orcamento = (linha.orcamento || 0) + h;
    });

    (tarefas || []).forEach(t => {
      const r = recursoPorId.get(t.recursoId);
      if (!r) return;
      const linha = linhaDe(r);
      const planeado = Number(t.planeado) || 0, registado = Number(t.registado) || 0;
      const falta = p.fechado || t.concluida ? 0 : Math.max(0, planeado - registado);
      linha.planeado += planeado;
      linha.falta += falta;
      linha.tarefas.push({ tarefaId: t.id, nome: t.nome, planeado: r2(planeado), registado: r2(registado), falta: r2(falta), concluida: !!t.concluida });
    });

    let semPessoa = 0;
    (registos || []).forEach(reg => {
      const h = Number(reg.horas) || 0;
      if (!(h > 0)) return;
      const r = porNome.get(reg.pessoa);
      if (!r) { semPessoa += h; return; }
      linhaDe(r).real += h;
    });
    if (semPessoa > 0) linhaDe(null).real += semPessoa;

    const lista = [...linhas.values()];
    lista.forEach(l => {
      l.previsao = l.real + l.falta;
      const nasTarefas = l.tarefas.reduce((s, t) => s + t.registado, 0);
      l.semTarefa = Math.max(0, r2(l.real - nasTarefas));
      l.custoReal = l.real * l.precoCusto;
      l.custoPrevisto = l.previsao * l.precoCusto;
      l.semCusto = l.recursoId !== null && !(l.precoCusto > 0) && l.previsao > 0;
      l.tabela = id ? null : l.previsao * l.precoVenda;
    });

    // Proveito: o valor vendido repartido pelas quotas de horas (ou, nos I&D, do custo das horas).
    const valor = Number(p.valorVendido) || 0, vendidas = Number(p.horasVendidas) || 0;
    const temValor = valor > 0 && vendidas > 0;
    const ocupacao = p.ocupacao > 0 ? p.ocupacao : 1;
    const realTotal = lista.reduce((s, l) => s + l.real, 0);
    const reconhecido = !temValor ? 0 : (p.concluido ? valor : valor * Math.min(1, realTotal / ocupacao / vendidas));
    const quotas = (campo) => {
      const pesos = lista.map(l => id && l.recursoId !== null ? l[campo] * l.precoCusto : (id ? 0 : l[campo]));
      let soma = pesos.reduce((s, x) => s + x, 0);
      let uso = pesos;
      if (!(soma > 0)) { uso = lista.map(l => l[campo]); soma = uso.reduce((s, x) => s + x, 0); } // I&D sem custos: pelas horas
      return uso.map(x => (soma > 0 ? x / soma : 0));
    };
    const qReal = quotas('real'), qPrev = quotas('previsao');
    lista.forEach((l, i) => {
      l.proveitoReal = temValor ? reconhecido * qReal[i] : null;
      l.proveitoPrevisto = temValor ? valor * qPrev[i] : null;
      l.margem = temValor ? l.proveitoPrevisto - l.custoPrevisto : null;
      l.margemPct = temValor && l.proveitoPrevisto > 0 ? l.margem / l.proveitoPrevisto : null;
    });

    // Avisos por pessoa.
    lista.forEach(l => {
      if (l.recursoId === null) { l.alertas.push('Horas registadas por alguém que já não está na lista de pessoas.'); return; }
      if (temOrcamento) {
        if (l.orcamento === null && (l.planeado > 0 || l.real > 0)) l.alertas.push('Não está no orçamento do projeto.');
        else if (l.orcamento !== null && l.planeado === 0 && l.real === 0) l.alertas.push('Está no orçamento mas não tem tarefas nem horas.');
        else if (l.orcamento !== null && l.planeado > l.orcamento + tol) l.alertas.push(`Planeado ${r2(l.planeado - l.orcamento)} h acima do orçamento.`);
        else if (l.orcamento !== null && l.previsao > l.orcamento + tol) l.alertas.push(`Previsão ${r2(l.previsao - l.orcamento)} h acima do orçamento.`);
      }
      if (l.real > l.planeado + tol) l.alertas.push(l.planeado > 0 ? `Real ${r2(l.real - l.planeado)} h acima do planeado.` : 'Tem horas registadas e nenhuma tarefa planeada.');
      if (l.semCusto) l.alertas.push('Sem custo/hora definido: o custo fica a zero.');
    });

    lista.sort((a, b) => b.previsao - a.previsao || b.planeado - a.planeado || String(a.nome).localeCompare(String(b.nome), 'pt'));

    const soma = (campo) => lista.reduce((s, l) => s + (l[campo] || 0), 0);
    const total = {
      orcamento: temOrcamento ? soma('orcamento') + orcamentoSemPessoa : null,
      planeado: soma('planeado'), real: soma('real'), falta: soma('falta'), previsao: soma('previsao'),
      custoReal: soma('custoReal'), custoPrevisto: soma('custoPrevisto'),
      proveitoReal: temValor ? soma('proveitoReal') : null, proveitoPrevisto: temValor ? soma('proveitoPrevisto') : null,
      tabela: id ? null : soma('tabela')
    };
    total.margem = temValor ? total.proveitoPrevisto - total.custoPrevisto : null;
    total.margemPct = temValor && total.proveitoPrevisto > 0 ? total.margem / total.proveitoPrevisto : null;

    const alertasGerais = [];
    if (orcamentoSemPessoa > 0) alertasGerais.push(`${r2(orcamentoSemPessoa)} h do orçamento não têm pessoa atribuída.`);
    if (temOrcamento && total.planeado > total.orcamento + tol) alertasGerais.push(`O Gantt planeia ${r2(total.planeado)} h e o orçamento tem ${r2(total.orcamento)} h.`);
    else if (temOrcamento && total.previsao > total.orcamento + tol) alertasGerais.push(`A previsão final (${r2(total.previsao)} h) passa o orçamento (${r2(total.orcamento)} h).`);
    if (!temOrcamento && vendidas > 0 && total.previsao > vendidas + tol) alertasGerais.push(`A previsão final (${r2(total.previsao)} h) passa as horas vendidas (${r2(vendidas)} h).`);

    // Tudo arredondado só à saída, para os totais não acumularem erros de arredondamento.
    const arred = (o) => { Object.keys(o).forEach(k => { if (typeof o[k] === 'number') o[k] = k === 'margemPct' ? Math.round(o[k] * 1000) / 1000 : r2(o[k]); }); return o; };
    lista.forEach(arred);
    arred(total);
    return {
      linhas: lista, total, temOrcamento, temValor, alertasGerais, ehID: id,
      euroHora: temValor ? r2(valor / vendidas) : null, valorVendido: r2(valor), horasVendidas: r2(vendidas), reconhecido: r2(reconhecido)
    };
  },

  // ---------- Por mês ----------
  // Chave de uma pessoa nas tabelas por mês: o id do recurso, ou '' para os registos sem pessoa na lista.
  chavePessoa(recursoId) { return recursoId || ''; },

  // Horas registadas por pessoa e mês. registos: [{ pessoa (nome), data 'AAAA-MM-DD', horas }] → { chavePessoa: { 'AAAA-MM': horas } }
  reaisPorMes(registos, recursos) {
    const porNome = new Map();
    (recursos || []).forEach(r => { if (!porNome.has(r.nome)) porNome.set(r.nome, r); });
    const out = {};
    (registos || []).forEach(reg => {
      const h = Number(reg.horas) || 0;
      if (!(h > 0) || !/^\d{4}-\d\d/.test(reg.data || '')) return;
      const r = porNome.get(reg.pessoa), chave = this.chavePessoa(r ? r.id : null), mes = reg.data.slice(0, 7);
      (out[chave] = out[chave] || {})[mes] = ((out[chave] || {})[mes] || 0) + h;
    });
    return out;
  },

  // Todos os meses 'AAAA-MM' de "de" a "ate", inclusive.
  mesesEntre(de, ate) {
    const out = [];
    let [a, m] = de.split('-').map(Number);
    const [fa, fm] = ate.split('-').map(Number);
    for (let guarda = 0; (a < fa || (a === fa && m <= fm)) && guarda < 600; guarda++) {
      out.push(`${a}-${String(m).padStart(2, '0')}`);
      if (++m > 12) { m = 1; a++; }
    }
    return out;
  },

  // A mesma conta de calcular(), mês a mês. "reais" são as horas já registadas; "futuros" as horas que faltam, repartidas pelos
  // meses em que se espera fazê-las (quem chama usa a mesma distribuição da Capacidade). Cada pessoa soma, no fim, a sua previsão
  // final. O custo é horas × custo/hora; o proveito previsto da pessoa reparte-se pelos meses na proporção das horas.
  // Devolve { meses, linhas: [{ recursoId, nome, celulas: { mês: { real, futuro, horas, custo, proveito, margem } }, total }], total }.
  porMes(res, reais, futuros) {
    const r2 = n => this.r2(n);
    reais = reais || {}; futuros = futuros || {};
    const horasDe = (chave, mes) => (((reais[chave] || {})[mes]) || 0) + (((futuros[chave] || {})[mes]) || 0);
    const todos = new Set();
    res.linhas.forEach(l => {
      const chave = this.chavePessoa(l.recursoId);
      [reais[chave], futuros[chave]].forEach(o => Object.keys(o || {}).forEach(m => { if (horasDe(chave, m) > 0) todos.add(m); }));
    });
    const ordenados = [...todos].sort();
    const meses = ordenados.length ? this.mesesEntre(ordenados[0], ordenados[ordenados.length - 1]) : [];
    const vazio = () => ({ real: 0, futuro: 0, horas: 0, custo: 0, proveito: res.temValor ? 0 : null, margem: res.temValor ? 0 : null });
    const somar = (a, b) => { ['real', 'futuro', 'horas', 'custo'].forEach(k => { a[k] += b[k]; }); if (res.temValor) { a.proveito += b.proveito; a.margem += b.margem; } };
    const total = { celulas: {}, total: vazio() };
    meses.forEach(m => { total.celulas[m] = vazio(); });
    const linhas = res.linhas.map(l => {
      const chave = this.chavePessoa(l.recursoId);
      const somaHoras = meses.reduce((s, m) => s + horasDe(chave, m), 0);
      const celulas = {}, linhaTotal = vazio();
      meses.forEach(m => {
        const real = ((reais[chave] || {})[m]) || 0, futuro = ((futuros[chave] || {})[m]) || 0, horas = real + futuro;
        const custo = horas * l.precoCusto;
        const proveito = res.temValor ? (somaHoras > 0 ? l.proveitoPrevisto * horas / somaHoras : 0) : null;
        const c = { real, futuro, horas, custo, proveito, margem: res.temValor ? proveito - custo : null };
        celulas[m] = c; somar(linhaTotal, c); somar(total.celulas[m], c);
      });
      somar(total.total, linhaTotal);
      return { recursoId: l.recursoId, nome: l.nome, celulas, total: linhaTotal };
    });
    const arred = (c) => { Object.keys(c).forEach(k => { if (c[k] !== null) c[k] = r2(c[k]); }); return c; };
    linhas.forEach(l => { Object.values(l.celulas).forEach(arred); arred(l.total); });
    Object.values(total.celulas).forEach(arred); arred(total.total);
    return { meses, linhas, total, temValor: res.temValor };
  }
};
if (typeof module !== 'undefined') module.exports = RecursosProjetoLogica;
