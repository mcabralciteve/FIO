// Vista "Recursos" do Gantt do Projeto: uma linha por pessoa com horas (orçamento, planeado, real, em falta, previsão final),
// custo, proveito e margem. Só leitura: não grava nada. Contas em js/recursos-projeto-logica.js. Os valores em euros só os vê
// quem administra a app, gere o projeto ou dirige o departamento de quem lá trabalha.
const RecursosProjeto = {
  vista: 'tarefas',        // 'tarefas' (a tabela e o mapa de sempre) ou 'recursos'
  abertas: new Set(),      // pessoas com o detalhe das tarefas aberto

  ligar() {
    const seg = document.getElementById('segVistaGantt');
    if (!seg) return;
    seg.addEventListener('click', ev => {
      const b = ev.target.closest('[data-vista]');
      if (b) this.definirVista(b.dataset.vista);
    });
    const corpo = document.getElementById('vistaRecursos');
    if (corpo) corpo.addEventListener('click', ev => {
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
  vejoValores(p) { return App.souAdmin() || App.souGestorDe(p.id) || App.souDiretorDoDepartamentoDoProjeto(p.id); },

  dados(p) {
    const orc = SugestaoGanttLogica.orcamentoDaCopia(p.orcamentoHoras);
    const fechado = p.estado === 'Concluído' || p.estado === 'Cancelado';
    const tarefas = [];
    (p.tarefas || []).filter(t => !App.temFilhos(p, t.id)).forEach(t => (t.recursoIds || []).forEach(rid => tarefas.push({
      id: t.id, nome: t.nome, recursoId: rid, planeado: App.horasAlocadas(t, rid),
      registado: App.horasJaRegistadasTarefa(p, t, rid), concluida: (t.progresso || 0) >= 100
    })));
    return RecursosProjetoLogica.calcular({
      projeto: { valorVendido: p.valorVendido, horasVendidas: p.horasVendidas, tipoProjeto: p.tipoProjeto, ocupacao: PrevisaoLogica.ocupacao(p), concluido: p.estado === 'Concluído', fechado },
      recursos: App.state.recursos,
      orcamento: orc ? orc.linhas.map(l => ({ recursoId: l.recursoId, horas: l.horas })) : null,
      tarefas,
      registos: App.state.registos.filter(r => App.registoPertenceAoProjeto(r, p)).map(r => ({ pessoa: r.pessoa, horas: parseFloat(r.horas) || 0 }))
    });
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
    caixa.innerHTML = this.html(p, this.dados(p));
  },

  html(p, r) {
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
        <td class="rp-nome"><span class="rp-seta">${aberta ? '▾' : '▸'}</span> <b>${esc(l.nome)}</b>${l.alertas.length ? ` <span class="rp-aviso" title="${escapeAttr(l.alertas.join('\n'))}">⚠</span>` : ''}${l.papel ? `<div class="rp-papel">${esc(l.papel)}</div>` : ''}</td>
        <td>${h(l.orcamento)}</td><td${cor(exPlan)}>${h(l.planeado)}</td><td${cor(exReal)}>${h(l.real)}</td><td>${h(l.falta)}</td><td><b>${h(l.previsao)}</b></td>
        ${euros ? `<td>${eur(l.custoReal)}</td><td>${eur(l.custoPrevisto)}${l.semCusto ? ' <span class="rp-aviso" title="Sem custo/hora definido">⚠</span>' : ''}</td><td>${eur(l.proveitoReal)}</td><td>${eur(l.proveitoPrevisto)}</td><td${l.margem !== null && l.margem < 0 ? ' class="rp-ex"' : ''}>${eur(l.margem)}</td><td>${pct(l.margemPct)}</td>${r.ehID ? '' : `<td class="rp-ref">${eur(l.tabela)}</td>`}` : ''}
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
    return `
      <p class="rp-resumo"><b>${esc(App.rotuloProjetoCompleto(p))}</b> — ${resumo}</p>
      ${avisos.length ? `<div class="rp-avisos"><b>Atenção</b><ul>${avisos.map(a => `<li>${esc(a)}</li>`).join('')}</ul></div>` : ''}
      <div class="table-scroll"><table class="rp-tabela"><thead>${cab1}${cab2}</thead><tbody>${corpo}${total}</tbody></table></div>
      <p class="hint rp-nota">Clica numa pessoa para ver as tarefas dela. <b>Planeado</b> = horas atribuídas nas tarefas; <b>Falta</b> = o que ainda não foi registado nas tarefas por concluir; <b>Previsão final</b> = real + falta.
      ${euros ? `O <b>custo</b> usa o custo/hora atual de cada pessoa (não há histórico de custos). O <b>proveito</b> reparte o valor vendido do projeto pelas horas, como no Acompanhamento e na Previsão: o <i>real</i> é o que as horas registadas já reconhecem e a <i>previsão</i> o valor todo.${r.ehID ? ' Nos I&amp;D a repartição segue o custo das horas e a ocupação prevista conta nas horas reais; não há faturação.' : ''}` : ''}</p>`;
  }
};
RecursosProjeto.ligar();
