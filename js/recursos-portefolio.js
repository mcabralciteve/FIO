// Separador "Recursos" (Equipa): horas, custo, proveito e margem por pessoa ou por equipa, somando vários projetos, com o detalhe
// de cada projeto ao abrir uma linha. Só leitura. Usa as mesmas contas da vista Recursos de cada projeto
// (RecursosProjeto.dados/dadosMes) e soma-as em RecursosProjetoLogica.agregar. Só entram os projetos cujos valores o utilizador
// pode ver (administrador: todos; gestor: os seus; diretor: os do seu departamento).
const RecursosPortefolio = {
  agrupar: 'pessoa',     // 'pessoa' | 'equipa'
  equipa: '',            // filtro por equipa ('' = todas)
  tipo: '',              // '' | 'servicos' | 'id'
  estado: 'abertos',     // 'abertos' (sem concluídos nem cancelados) | 'todos'
  modo: 'total',         // 'total' | 'mes'
  metrica: 'horas',      // no modo mês: 'horas' | 'custo' | 'proveito' | 'margem'
  abertas: new Set(),    // grupos com o detalhe por projeto aberto

  ligar() {
    const corpo = document.getElementById('recursosPortefolioCorpo');
    if (!corpo) return;
    corpo.addEventListener('change', ev => {
      const s = ev.target.closest('select[data-rpf]');
      if (!s) return;
      const campo = s.dataset.rpf;
      this[campo] = s.value;
      if (campo === 'agrupar') { this.abertas.clear(); if (s.value === 'equipa') this.equipa = ''; }
      this.render();
    });
    corpo.addEventListener('click', ev => {
      const m = ev.target.closest('[data-modo]');
      if (m) { this.modo = m.dataset.modo === 'mes' ? 'mes' : 'total'; this.render(); return; }
      const abrir = ev.target.closest('[data-abrir-projeto]');
      if (abrir) { App.selecionarProjeto(abrir.dataset.abrirProjeto); App.irParaAba('gantt'); return; }
      const linha = ev.target.closest('tr[data-grupo]');
      if (!linha) return;
      const id = linha.dataset.grupo;
      if (this.abertas.has(id)) this.abertas.delete(id); else this.abertas.add(id);
      this.render();
    });
  },

  projetosVisiveis() {
    return Object.values(App.state.projetos).filter(p => {
      if (!RecursosProjeto.vejoValores(p)) return false;
      if (this.estado === 'abertos' && (p.estado === 'Concluído' || p.estado === 'Cancelado')) return false;
      return PrevisaoLogica.noSegmento(p, this.tipo);
    });
  },

  // Há pelo menos um projeto cujos valores posso ver? (decide se o separador aparece)
  possoVer() { return Object.values(App.state.projetos).some(p => RecursosProjeto.vejoValores(p)); },

  render() {
    const caixa = document.getElementById('recursosPortefolioCorpo');
    if (!caixa) return;
    const ativo = () => App.abaAtiva === 'recursosPortefolio';
    if (!ativo()) return;
    const calcular = () => {
      const mes = this.modo === 'mes';
      const recursos = App.state.recursos;
      const filtroEquipa = this.equipa;
      const projetos = this.projetosVisiveis().sort((a, b) => App.compararProjetos(a, b)).map(p => {
        const d = RecursosProjeto.dados(p);
        let res = d.r, dm = mes ? RecursosProjeto.dadosMes(p, d) : null;
        if (filtroEquipa) {
          const doEquipa = l => l.recursoId && (recursos.find(x => x.id === l.recursoId) || {}).equipaId === filtroEquipa;
          res = Object.assign({}, res, { linhas: res.linhas.filter(doEquipa) });
          if (dm) dm = Object.assign({}, dm, { linhas: dm.linhas.filter(doEquipa) });
        }
        return { id: p.id, nome: App.montarRotuloProjeto('', p.nome, p.idInterno), estado: p.estado, res, mes: dm };
      });
      return RecursosProjetoLogica.agregar(projetos, { agrupar: this.agrupar, recursos, equipas: App.state.equipas });
    };
    const r = typeof App.comCacheHorasReais === 'function' ? (() => { let x; App.comCacheHorasReais(() => { x = calcular(); }); return x; })() : calcular();
    caixa.innerHTML = this.html(r);
  },

  select(campo, valor, opcoes) {
    return `<select data-rpf="${campo}">${opcoes.map(([v, rot]) => `<option value="${escapeAttr(v)}"${String(valor) === String(v) ? ' selected' : ''}>${escapeHtml(rot)}</option>`).join('')}</select>`;
  },

  html(r) {
    const RP = RecursosProjeto, { h, eur, pct } = RP, esc = escapeHtml;
    const equipas = App.state.equipas.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    const filtros = `<div class="rpf-filtros">
      <label class="zoom-label">Agrupar por ${this.select('agrupar', this.agrupar, [['pessoa', 'Pessoa'], ['equipa', 'Equipa']])}</label>
      ${this.agrupar === 'pessoa' ? `<label class="zoom-label">Equipa ${this.select('equipa', this.equipa, [['', 'Todas'], ...equipas.map(e => [e.id, e.nome])])}</label>` : ''}
      <label class="zoom-label">Tipo ${this.select('tipo', this.tipo, [['', 'Todos'], ['servicos', 'Serviços'], ['id', 'I&D']])}</label>
      <label class="zoom-label">Projetos ${this.select('estado', this.estado, [['abertos', 'Em curso'], ['todos', 'Todos (incl. concluídos)']])}</label>
      <div class="seg-planeamento">${[['total', 'Total'], ['mes', 'Por mês']].map(([v, rot]) => `<button type="button" class="seg-btn${this.modo === v ? ' ativo' : ''}" data-modo="${v}" aria-pressed="${this.modo === v}">${rot}</button>`).join('')}</div>
      ${this.modo === 'mes' ? `<label class="zoom-label">Mostrar ${this.select('metrica', this.metrica, [['horas', 'Horas'], ['custo', 'Custo (€)'], ['proveito', 'Proveito (€)'], ['margem', 'Margem (€)']])}</label>` : ''}
    </div>`;
    const resumo = `<p class="rp-resumo">${r.nProjetos} ${r.nProjetos === 1 ? 'projeto' : 'projetos'}${r.projetosSemValor ? ` · ${r.projetosSemValor} sem valor vendido (contam nas horas e no custo, não no proveito)` : ''}</p>`;
    if (!r.grupos.length) return `${filtros}<p class="hint">${r.nProjetos ? 'Nenhuma pessoa corresponde ao filtro.' : 'Nenhum projeto com valores que possas ver corresponde a este filtro.'}</p>`;
    const miolo = this.modo === 'mes' ? this.htmlMes(r) : this.htmlTotal(r);
    return `${filtros}${resumo}${miolo}`;
  },

  htmlTotal(r) {
    const { h, eur, pct } = RecursosProjeto, esc = escapeHtml;
    const nome = this.agrupar === 'equipa' ? 'Equipa' : 'Pessoa';
    const cab = `<tr><th rowspan="2" class="rp-nome">${nome}</th><th colspan="5" class="rp-grp">Horas</th><th colspan="2" class="rp-grp">Custo</th><th colspan="2" class="rp-grp">Proveito</th><th colspan="2" class="rp-grp">Margem prevista</th></tr>
      <tr><th title="Horas no orçamento dos projetos">Orçamento</th><th title="Horas atribuídas nas tarefas do Gantt">Planeado</th><th>Real</th><th title="O que falta fazer nas tarefas por concluir">Falta</th><th title="Real + o que falta">Previsão final</th><th>Real</th><th>Previsão</th><th>Real</th><th>Previsão</th><th>€</th><th>%</th></tr>`;
    const cels = (t, negrito) => `<td>${h(t.orcamento)}</td><td>${h(t.planeado)}</td><td>${h(t.real)}</td><td>${h(t.falta)}</td><td>${negrito ? `<b>${h(t.previsao)}</b>` : h(t.previsao)}</td><td>${eur(t.custoReal)}</td><td>${eur(t.custoPrevisto)}</td><td>${eur(t.proveitoReal)}</td><td>${eur(t.proveitoPrevisto)}</td><td${t.margem !== null && t.margem < 0 ? ' class="rp-ex"' : ''}>${eur(t.margem)}</td><td>${pct(t.margemPct)}</td>`;
    const corpo = r.grupos.map(g => {
      const aberta = this.abertas.has(g.chave);
      const sub = aberta ? g.projetos.map(p => `<tr class="rpf-proj"><td class="rp-nome"><a href="#" data-abrir-projeto="${escapeAttr(p.id)}" title="Abrir este projeto no Gantt">${esc(p.nome)}</a>${p.estado === 'Concluído' || p.estado === 'Cancelado' ? ` <span class="rp-papel" style="margin:0">${esc(p.estado)}</span>` : ''}</td>${cels(p.total, false)}</tr>`).join('') : '';
      const extra = this.agrupar === 'equipa' && g.pessoas ? `<div class="rp-papel">${g.pessoas} ${g.pessoas === 1 ? 'pessoa' : 'pessoas'}</div>` : '';
      return `<tr data-grupo="${escapeAttr(g.chave)}" class="rp-linha${aberta ? ' aberta' : ''}"><td class="rp-nome"><span class="rp-seta">${Icones.svg(aberta ? 'chevron-down' : 'chevron-right', 14)}</span> <b>${esc(g.nome)}</b>${extra}</td>${cels(g.total, true)}</tr>${sub}`;
    }).join('');
    const total = `<tr class="rp-total"><td class="rp-nome">Total</td>${cels(r.total.total, true)}</tr>`;
    return `<div class="table-scroll"><table class="rp-tabela rpf-tabela"><thead>${cab}</thead><tbody>${corpo}${total}</tbody></table></div>
      <p class="hint rp-nota">Clica numa linha para ver os projetos. Só contam os projetos cujos valores podes ver e, no custo, o custo/hora de cada pessoa: o da época nas horas já feitas, o atual nas que faltam. O <b>proveito</b> reparte o valor vendido de cada projeto pelas horas (nos I&amp;D, pelo custo das horas), como na vista Recursos de cada projeto; os projetos sem valor vendido ficam de fora do proveito e da margem. Nos I&amp;D com ocupação prevista, o que falta fazer conta só essa fração das horas planeadas.</p>`;
  },

  htmlMes(r) {
    const { h, eur } = RecursosProjeto, esc = escapeHtml;
    if (!r.meses.length) return '<p class="hint">Ainda não há horas registadas nem previstas para distribuir por meses.</p>';
    const k = this.metrica === 'custo' || (r.temValor && (this.metrica === 'proveito' || this.metrica === 'margem')) ? this.metrica : 'horas';
    const fmt = (v) => (v === null || v === undefined ? '—' : (!v ? '<span class="rp-zero">·</span>' : (k === 'horas' ? h(v) : eur(v))));
    const mesAtual = DateUtil.todayISO().slice(0, 7);
    const vazio = { real: 0, futuro: 0, horas: 0, custo: 0, proveito: null, margem: null };
    const celula = (c) => {
      c = c || vazio;
      const prev = c.futuro > 0.005;
      return `<td class="${prev ? 'rp-prev' : ''}${k === 'margem' && c.margem !== null && c.margem < 0 ? ' rp-ex' : ''}" title="${escapeAttr(`Registado ${h(c.real)} h${prev ? ` · Previsto ${h(c.futuro)} h` : ''}`)}">${fmt(c[k])}</td>`;
    };
    const somaLinha = (celulas) => r.meses.reduce((s, m) => { const c = celulas[m]; if (c && c[k] !== null && c[k] !== undefined) s = (s || 0) + c[k]; return s; }, null);
    const cab = `<tr><th class="rp-nome">${this.agrupar === 'equipa' ? 'Equipa' : 'Pessoa'}</th>${r.meses.map(m => `<th class="${m === mesAtual ? 'rp-hoje' : ''}">${RecursosProjeto.rotuloMes(m)}</th>`).join('')}<th class="rp-grp">Total</th></tr>`;
    const corpo = r.grupos.map(g => {
      const aberta = this.abertas.has(g.chave);
      const sub = aberta ? g.projetos.map(p => `<tr class="rpf-proj"><td class="rp-nome"><a href="#" data-abrir-projeto="${escapeAttr(p.id)}" title="Abrir este projeto no Gantt">${esc(p.nome)}</a></td>${r.meses.map(m => celula(p.celulas[m])).join('')}<td class="rp-tot">${fmt(somaLinha(p.celulas))}</td></tr>`).join('') : '';
      return `<tr data-grupo="${escapeAttr(g.chave)}" class="rp-linha${aberta ? ' aberta' : ''}"><td class="rp-nome"><span class="rp-seta">${Icones.svg(aberta ? 'chevron-down' : 'chevron-right', 14)}</span> <b>${esc(g.nome)}</b></td>${r.meses.map(m => celula(g.celulas[m])).join('')}<td class="rp-tot"><b>${fmt(somaLinha(g.celulas))}</b></td></tr>${sub}`;
    }).join('');
    const total = `<tr class="rp-total"><td class="rp-nome">Total</td>${r.meses.map(m => celula(r.total.celulas[m])).join('')}<td class="rp-tot">${fmt(somaLinha(r.total.celulas))}</td></tr>`;
    return `<div class="table-scroll"><table class="rp-tabela rp-mes rpf-tabela"><thead>${cab}</thead><tbody>${corpo}${total}</tbody></table></div>
      <p class="hint rp-nota">Meses passados: o que foi registado. O mês atual e os seguintes, a itálico, juntam o que falta fazer, repartido pelos dias de trabalho de cada pessoa até ao fim de cada tarefa (como na Capacidade). Clica numa linha para ver os projetos; passa o rato por um valor para ver o registado e o previsto.</p>`;
  }
};
RecursosPortefolio.ligar();
