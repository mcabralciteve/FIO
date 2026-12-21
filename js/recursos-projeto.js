// Vista "Recursos" do Gantt do Projeto: uma linha por pessoa com horas (orçamento, planeado, real, em falta, previsão final),
// custo, proveito e margem. Só leitura: não grava nada. Contas em js/recursos-projeto-logica.js. Os valores em euros só os vê
// quem administra a app, gere o projeto ou dirige o departamento de quem lá trabalha.
const RecursosProjeto = {
  vista: 'tarefas',        // 'tarefas' (a tabela e o mapa de sempre) ou 'recursos'
  abertas: new Set(),      // pessoas com o detalhe das tarefas aberto
  modo: 'total',           // 'total' (uma linha por pessoa) ou 'mes' (uma coluna por mês)
  metrica: 'horas',        // no modo mês: 'horas' | 'custo' | 'proveito' | 'margem'

  ligar() {
    const seg = document.getElementById('segVistaGantt');
    if (!seg) return;
    seg.addEventListener('click', ev => {
      const b = ev.target.closest('[data-vista]');
      if (b) this.definirVista(b.dataset.vista);
    });
    const corpo = document.getElementById('vistaRecursos');
    if (corpo) corpo.addEventListener('change', ev => {
      const s = ev.target.closest('select[data-metrica]');
      if (s) { this.metrica = s.value; this.render(); }
    });
    if (corpo) corpo.addEventListener('click', ev => {
      const m = ev.target.closest('[data-modo]');
      if (m) { this.modo = m.dataset.modo === 'mes' ? 'mes' : 'total'; this.render(); return; }
      const linha = ev.target.closest('tr[data-rp]');
      if (!linha) return;
      const id = linha.dataset.rp;
      if (this.abertas.has(id)) this.abertas.delete(id); else this.abertas.add(id);
      this.render();
    });
  },
  definirVista(v) {
    this.vista = v === 'recursos' ? 'recursos' : 'tarefas';
    this.render();
    // A tabela de tarefas e o mapa não se desenham enquanto estão escondidos: ao voltar, refazem-se.
    if (this.vista === 'tarefas' && typeof App !== 'undefined' && App.renderGanttAtual) { App.renderTabelaTarefas(); App.renderGanttAtual(); }
  },

  // Quem vê os euros: o administrador, o gestor do projeto e o diretor do departamento de quem trabalha nele.
  vejoValores(p) { return App.souAdmin() || ((App.souGestorDe(p.id) || App.souDiretorDoDepartamentoDoProjeto(p.id)) && App.meuNivelModulo('planeamento') !== 'nao'); },

  dados(p) {
    const orc = SugestaoGanttLogica.orcamentoDaCopia(p.orcamentoHoras);
    const fechado = p.estado === 'Concluído' || p.estado === 'Cancelado';
    const tarefas = [];
    (p.tarefas || []).filter(t => !App.temFilhos(p, t.id)).forEach(t => (t.recursoIds || []).forEach(rid => tarefas.push({
      id: t.id, nome: t.nome, recursoId: rid, planeado: App.horasAlocadas(t, rid), inicio: t.inicio, fim: t.fim,
      registado: App.horasJaRegistadasTarefa(p, t, rid), concluida: (t.progresso || 0) >= 100
    })));
    const registos = App.state.registos.filter(r => App.registoPertenceAoProjeto(r, p)).map(r => ({ pessoa: r.pessoa, data: r.data, horas: parseFloat(r.horas) || 0 }));
    const r = RecursosProjetoLogica.calcular({
      projeto: { valorVendido: p.valorVendido, horasVendidas: p.horasVendidas, tipoProjeto: p.tipoProjeto, ocupacao: PrevisaoLogica.ocupacao(p), concluido: p.estado === 'Concluído', fechado },
      recursos: App.state.recursos,
      orcamento: orc ? orc.linhas.map(l => ({ recursoId: l.recursoId, horas: l.horas })) : null,
      tarefas, registos
    });
    return { r, tarefas, registos, fechado };
  },

  h(n) { return n === null || n === undefined ? '—' : (Number(n) || 0).toLocaleString('pt-PT', { maximumFractionDigits: 1 }); },
  eur(n) { return n === null || n === undefined ? '—' : Math.round(Number(n) || 0).toLocaleString('pt-PT') + ' €'; },
  pct(n) { return n === null || n === undefined ? '—' : Math.round(n * 100) + '%'; },

  render() {
    const caixa = document.getElementById('vistaRecursos');
    const toolbar = document.querySelector('#tab-gantt .conteudo > .toolbar'), split = document.getElementById('splitGantt');
    const seg = document.getElementById('segVistaGantt');
    if (!caixa) return;
    const p = App.projetoAtivo();
    // Só quem pode ver os valores (administrador, gestor do projeto, diretor do departamento) tem esta vista: ela junta o
    // orçamento, o custo/hora e as horas de toda a equipa. Os outros ficam só com a tabela de tarefas.
    const permitido = !!p && this.vejoValores(p);
    if (seg) seg.style.display = permitido ? '' : 'none';
    if (!permitido && this.vista === 'recursos') this.vista = 'tarefas';
    if (seg) seg.querySelectorAll('[data-vista]').forEach(b => { const a = b.dataset.vista === this.vista; b.classList.toggle('ativo', a); b.setAttribute('aria-pressed', String(a)); });
    const ver = this.vista === 'recursos';
    caixa.style.display = ver ? '' : 'none';
    if (toolbar) toolbar.style.display = ver ? 'none' : '';
    if (split) split.style.display = ver ? 'none' : '';
    if (!ver) return;
    const d = this.dados(p);
    caixa.innerHTML = this.html(p, d.r, this.modo === 'mes' ? this.dadosMes(p, d) : null);
  },

  // Horas por pessoa e mês: as registadas (por data) e as que faltam, repartidas pelos dias de trabalho entre hoje e o fim de
  // cada tarefa, pela mesma regra da Capacidade (Capacidade.horasNoDia: respeita férias, feriados e outras atividades).
  dadosMes(p, d) {
    const L = RecursosProjetoLogica, hoje = DateUtil.todayISO();
    const reais = L.reaisPorMes(d.registos, App.state.recursos);
    const futuros = {};
    const oc = d.r.ocupacao > 0 && d.r.ocupacao < 1 ? d.r.ocupacao : 1; // I&D: só esta fração das horas planeadas ocupa a equipa (como em calcular)
    const somar = (rid, mesChave, horas) => { const o = futuros[rid] = futuros[rid] || {}; o[mesChave] = (o[mesChave] || 0) + horas; };
    if (!d.fechado) d.tarefas.forEach(t => {
      if (t.concluida) return;
      const falta = Math.max(0, t.planeado * oc - t.registado);
      if (!(falta > 0.005)) return;
      const inicio = t.inicio > hoje ? t.inicio : hoje, fim = t.fim < hoje ? hoje : t.fim;
      let repartido = 0;
      for (let dia = DateUtil.parseISO(inicio), guarda = 0, ate = DateUtil.parseISO(fim); dia <= ate && guarda < 1500; dia = DateUtil.addDays(dia, 1), guarda++) {
        const horas = Capacidade.horasNoDia(falta, inicio, fim, t.recursoId, dia);
        if (horas > 0) { somar(t.recursoId, DateUtil.toISO(dia).slice(0, 7), horas); repartido += horas; }
      }
      if (falta - repartido > 0.005) somar(t.recursoId, hoje.slice(0, 7), falta - repartido); // sem dias de trabalho: fica no mês atual
    });
    return L.porMes(d.r, reais, futuros);
  },

  html(p, r, mes) {
    const euros = true; // quem chega aqui já pode ver os valores (ver render)
    const { h, eur, pct } = this, esc = escapeHtml;
    const L = r.linhas;
    if (!L.length) return `<p class="hint">Ainda ninguém está atribuído a tarefas deste projeto, nem registou horas nele.</p>`;
    const cor = (cond) => cond ? ' class="rp-ex"' : '';
    const nCols = 6 + (euros ? (r.ehID ? 6 : 7) : 0);
    const cab1 = `<tr><th rowspan="2" class="rp-nome">Pessoa</th><th colspan="5" class="rp-grp">Horas</th>${euros ? `<th colspan="2" class="rp-grp">Custo</th><th colspan="2" class="rp-grp">Proveito</th><th colspan="2" class="rp-grp">Margem prevista</th>${r.ehID ? '' : '<th rowspan="2" class="rp-grp" title="Previsão final × preço de venda da pessoa: valor a preço de tabela, só como referência">A preço de tabela</th>'}` : ''}</tr>`;
    const cab2 = `<tr><th title="Horas desta pessoa no orçamento do projeto">Orçamento</th><th title="Horas atribuídas a esta pessoa nas tarefas do Gantt">Planeado</th><th title="Horas registadas neste projeto">Real</th><th title="O que falta fazer nas tarefas por concluir (planeado menos registado)">Falta</th><th title="Real + o que falta">Previsão final</th>${euros ? '<th title="Horas registadas × custo/hora atual">Real</th><th title="Previsão final × custo/hora atual">Previsão</th><th title="Valor reconhecido pelas horas já registadas">Real</th><th title="O valor vendido, repartido pelas horas da previsão final">Previsão</th><th>€</th><th>%</th>' : ''}</tr>`;
    const detalhe = (l) => {
      const tarefas = l.tarefas.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
      return `<tr class="rp-det"><td colspan="${nCols}"><table class="rp-sub"><thead><tr><th>Tarefa</th><th>Planeado</th><th>Registado</th><th>Falta</th></tr></thead><tbody>
        ${tarefas.map(t => `<tr><td>${esc(t.nome)}${t.concluida ? ' <span class="rp-ok">concluída</span>' : ''}</td><td>${h(t.planeado)}</td><td>${h(t.registado)}</td><td>${h(t.falta)}</td></tr>`).join('') || '<tr><td colspan="4" class="hint">Sem tarefas atribuídas.</td></tr>'}
        ${l.semTarefa > 0 ? `<tr><td><i>Registos sem tarefa associada</i></td><td></td><td>${h(l.semTarefa)}</td><td></td></tr>` : ''}
      </tbody></table></td></tr>`;
    };
    const corpo = L.map(l => {
      const chave = l.recursoId || '_sem';
      const aberta = this.abertas.has(chave);
      const exPlan = r.temOrcamento && l.orcamento !== null && l.planeado > l.orcamento + 0.5;
      const exReal = l.real > l.planeado + 0.5;
      return `<tr data-rp="${escapeAttr(chave)}" class="rp-linha${aberta ? ' aberta' : ''}">
        <td class="rp-nome"><span class="rp-seta">${Icones.svg(aberta ? 'chevron-down' : 'chevron-right', 14)}</span> <b>${esc(l.nome)}</b>${l.alertas.length ? ` <span class="rp-aviso" title="${escapeAttr(l.alertas.join('\n'))}">${Icones.svg('alert-triangle', 14)}</span>` : ''}${l.papel ? `<div class="rp-papel">${esc(l.papel)}</div>` : ''}</td>
        <td>${h(l.orcamento)}</td><td${cor(exPlan)}>${h(l.planeado)}</td><td${cor(exReal)}>${h(l.real)}</td><td>${h(l.falta)}</td><td><b>${h(l.previsao)}</b></td>
        ${euros ? `<td>${eur(l.custoReal)}</td><td>${eur(l.custoPrevisto)}${l.semCusto ? ' <span class="rp-aviso" title="Sem custo/hora definido">' + Icones.svg('alert-triangle', 14) + '</span>' : ''}</td><td>${eur(l.proveitoReal)}</td><td>${eur(l.proveitoPrevisto)}</td><td${l.margem !== null && l.margem < 0 ? ' class="rp-ex"' : ''}>${eur(l.margem)}</td><td>${pct(l.margemPct)}</td>${r.ehID ? '' : `<td class="rp-ref">${eur(l.tabela)}</td>`}` : ''}
      </tr>${aberta ? detalhe(l) : ''}`;
    }).join('');
    const t = r.total;
    const total = `<tr class="rp-total"><td class="rp-nome">Total</td><td>${h(t.orcamento)}</td><td>${h(t.planeado)}</td><td>${h(t.real)}</td><td>${h(t.falta)}</td><td>${h(t.previsao)}</td>
      ${euros ? `<td>${eur(t.custoReal)}</td><td>${eur(t.custoPrevisto)}</td><td>${eur(t.proveitoReal)}</td><td>${eur(t.proveitoPrevisto)}</td><td${t.margem !== null && t.margem < 0 ? ' class="rp-ex"' : ''}>${eur(t.margem)}</td><td>${pct(t.margemPct)}</td>${r.ehID ? '' : `<td class="rp-ref">${eur(t.tabela)}</td>`}` : ''}</tr>`;
    const avisos = [...r.alertasGerais, ...L.flatMap(l => l.alertas.map(a => `${l.nome}: ${a}`))];
    const resumo = [
      `${h(r.horasVendidas)} h vendidas`,
      euros && r.temValor ? `${eur(r.valorVendido)} vendidos${r.ehID ? '' : ` (${eur(r.euroHora)}/h)`}` : null,
      euros && r.temValor ? `${eur(r.reconhecido)} reconhecidos até agora` : null
    ].filter(Boolean).join(' · ');
    const modoMes = this.modo === 'mes';
    const botoes = [['total', 'Total'], ['mes', 'Por mês']].map(([v, rot]) => `<button type="button" class="seg-btn${this.modo === v ? ' ativo' : ''}" data-modo="${v}" aria-pressed="${this.modo === v}">${rot}</button>`).join('');
    const metricas = [['horas', 'Horas'], ['custo', 'Custo (€)'], ['proveito', 'Proveito (€)'], ['margem', 'Margem (€)']].filter(([v]) => r.temValor || v === 'horas' || v === 'custo');
    const seletor = modoMes ? `<label class="zoom-label rp-metrica">Mostrar <select data-metrica>${metricas.map(([v, rot]) => `<option value="${v}"${this.metrica === v ? ' selected' : ''}>${rot}</option>`).join('')}</select></label>` : '';
    const miolo = modoMes ? this.htmlMes(p, r, mes) : `
      <div class="table-scroll"><table class="rp-tabela"><thead>${cab1}${cab2}</thead><tbody>${corpo}${total}</tbody></table></div>
      <p class="hint rp-nota">Clica numa pessoa para ver as tarefas dela. <b>Planeado</b> = horas atribuídas nas tarefas; <b>Falta</b> = o que ainda não foi registado nas tarefas por concluir; <b>Previsão final</b> = real + falta.${r.ocupacao < 1 ? ` Neste I&amp;D só <b>${Math.round(r.ocupacao * 100)}%</b> das horas planeadas ocupam a equipa (ocupação prevista), por isso a <b>Falta</b> é ${Math.round(r.ocupacao * 100)}% do planeado menos o já registado.` : ''}
      ${euros ? `O <b>custo</b> usa o custo/hora atual de cada pessoa (não há histórico de custos). O <b>proveito</b> reparte o valor vendido do projeto pelas horas, como no Acompanhamento e na Previsão: o <i>real</i> é o que as horas registadas já reconhecem e a <i>previsão</i> o valor todo.${r.ehID ? ' Nos I&amp;D a repartição segue o custo das horas e a ocupação prevista conta nas horas reais; não há faturação.' : ''}` : ''}</p>`;
    return `
      <p class="rp-resumo"><b>${esc(App.rotuloProjetoCompleto(p))}</b> — ${resumo}</p>
      ${avisos.length ? `<div class="rp-avisos"><b>Atenção</b><ul>${avisos.map(a => `<li>${esc(a)}</li>`).join('')}</ul></div>` : ''}
      <div class="rp-modo"><div class="seg-planeamento">${botoes}</div>${seletor}</div>
      ${miolo}`;
  },

  MESES: ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'],
  rotuloMes(m) { return `${this.MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`; },

  // Tabela por mês: uma linha por pessoa, uma coluna por mês. Os meses passados mostram o que foi registado; o atual e os
  // seguintes juntam o que falta fazer (a mesma distribuição da Capacidade), por isso aparecem a itálico quando há previsão.
  htmlMes(p, r, mes) {
    const { h, eur } = this, esc = escapeHtml;
    if (!mes.meses.length) return '<p class="hint">Ainda não há horas registadas nem previstas para distribuir por meses.</p>';
    const k = this.metrica === 'custo' || (r.temValor && (this.metrica === 'proveito' || this.metrica === 'margem')) ? this.metrica : 'horas';
    const fmt = (v) => (v === null || v === undefined ? '—' : (!v ? '<span class="rp-zero">·</span>' : (k === 'horas' ? h(v) : eur(v))));
    const mesAtual = DateUtil.todayISO().slice(0, 7);
    const cab = `<tr><th class="rp-nome">Pessoa</th>${mes.meses.map(m => `<th class="${m === mesAtual ? 'rp-hoje' : ''}">${this.rotuloMes(m)}</th>`).join('')}<th class="rp-grp">Total</th></tr>`;
    const celula = (c) => {
      const prev = c.futuro > 0.005;
      const dica = `Registado ${h(c.real)} h${prev ? ` · Previsto ${h(c.futuro)} h` : ''}`;
      return `<td class="${prev ? 'rp-prev' : ''}${k === 'margem' && c.margem !== null && c.margem < 0 ? ' rp-ex' : ''}" title="${escapeAttr(dica)}">${fmt(c[k])}</td>`;
    };
    const linhas = mes.linhas.map(l => `<tr><td class="rp-nome"><b>${esc(l.nome)}</b></td>${mes.meses.map(m => celula(l.celulas[m])).join('')}<td class="rp-tot"><b>${fmt(l.total[k])}</b></td></tr>`).join('');
    const total = `<tr class="rp-total"><td class="rp-nome">Total</td>${mes.meses.map(m => celula(mes.total.celulas[m])).join('')}<td class="rp-tot">${fmt(mes.total.total[k])}</td></tr>`;
    const nota = {
      horas: 'Horas registadas nos meses passados e, a itálico, o que falta fazer, distribuído pelos dias de trabalho de cada pessoa até ao fim de cada tarefa (como na Capacidade). A soma de cada pessoa é a previsão final.',
      custo: 'Horas × custo/hora atual da pessoa (não há histórico de custos).',
      proveito: 'O proveito previsto de cada pessoa (o valor vendido repartido pelas horas) distribuído pelos meses na proporção das horas.',
      margem: 'Proveito previsto menos custo, mês a mês.'
    }[k];
    return `<div class="table-scroll"><table class="rp-tabela rp-mes"><thead>${cab}</thead><tbody>${linhas}${total}</tbody></table></div>
      <p class="hint rp-nota">${nota}${k !== 'horas' ? ' Os meses a itálico incluem horas ainda por fazer.' : ''} Passa o rato por um valor para ver o que foi registado e o que é previsto.</p>`;
  }
};
RecursosProjeto.ligar();
