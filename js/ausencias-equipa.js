// Ausências → Vista de Equipa: mapa com uma linha por pessoa, barras por tipo de ausência e quantas pessoas estão disponíveis em
// cada dia; ao clicar numa barra ou num dia abre o detalhe ao lado. As regras estão em js/ausencias-equipa-logica.js.
// Os filtros Direção/Área/Colaborador são os da Lista (App.filtrosAusencias).
const AusEquipa = {
  ano: null, mes: null, meses: 1, soComAusencias: false,
  sel: null,            // { dia: iso } | { barra: id da ausência } | null
  MESES: ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'],

  data(iso) { return DateUtil.formatShort(DateUtil.parseISO(iso)); },
  periodo(b) { return this.data(b.dataInicio) + (b.dataFim !== b.dataInicio ? ' a ' + this.data(b.dataFim) : ''); },
  dias(n) { return `${n} ${n === 1 ? 'dia útil' : 'dias úteis'}`; },
  irParaHoje() { const h = DateUtil.parseISO(DateUtil.todayISO()); this.ano = h.getFullYear(); this.mes = h.getMonth(); this.sel = null; this._mostrarHoje = true; },
  navegar(n) { const d = new Date(this.ano, this.mes + n, 1); this.ano = d.getFullYear(); this.mes = d.getMonth(); this.sel = null; this.render(); },

  // As pessoas que se podem ver, com os filtros aplicados (e o seletor Colaborador preenchido).
  pessoas(de) {
    const e = App.els, f = App.filtrosAusencias;
    const visiveis = App.escopoAusenciasPermitido().filter(r => PreenchimentoDiaLogica.contaNoDia(r, de));
    const daOrg = App.aplicarFiltroOrg(e.fAusDept, e.fAusEquipa, visiveis, f).slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    e.fAusPessoa.innerHTML = '<option value="">Todos</option>' + daOrg.map(r => `<option value="${escapeAttr(r.id)}">${escapeHtml(r.nome)}</option>`).join('');
    e.fAusPessoa.value = daOrg.some(r => r.id === f.pessoa) ? f.pessoa : '';
    f.pessoa = e.fAusPessoa.value;
    const lista = daOrg.filter(r => !f.pessoa || r.id === f.pessoa).map(r => ({ r, o: App.orgDoRecurso(r) }));
    const variosDep = new Set(lista.map(x => x.o.deptId)).size > 1;
    return lista.map(({ r, o }) => ({ id: r.id, nome: r.nome, ativo: r.ativo, dataSaida: r.dataSaida, grupo: o.equipaId ? (variosDep && o.deptId ? o.deptNome + ' · ' : '') + o.equipaNome : '' }));
  },

  render() {
    const el = document.getElementById('ausEquipaMapa');
    if (!el || !App.els.fAusPessoa) return;
    if (this.ano === null) this.irParaHoje();
    const { de, ate } = AusEquipaLogica.periodo(this.ano, this.mes, this.meses), bloq = iso => App.motivoDiaBloqueadoFerias(iso);
    const m = this._m = AusEquipaLogica.mapa({ de, ate, pessoas: this.pessoas(de), ausencias: App.state.ausencias, bloqueado: bloq });
    const mensal = this.meses === 1, hoje = DateUtil.todayISO(), fim = DateUtil.parseISO(ate);
    const barras = m.linhas.flatMap(l => l.barras);
    if (this.sel && !(this.sel.dia ? m.totais[this.sel.dia] : barras.some(b => b.id === this.sel.barra))) this.sel = null;

    document.getElementById('ausEquipaPeriodo').textContent = mensal ? `${this.MESES[this.mes]} ${this.ano}`
      : `${this.MESES[this.mes].slice(0, 3)}${fim.getFullYear() !== this.ano ? ' ' + this.ano : ''} a ${this.MESES[fim.getMonth()].slice(0, 3).toLowerCase()} ${fim.getFullYear()}`;
    document.querySelectorAll('[data-aeq-meses]').forEach(b => { const s = Number(b.dataset.aeqMeses) === this.meses; b.classList.toggle('btn-primary', s); b.setAttribute('aria-pressed', s); });
    document.getElementById('ausEquipaSo').checked = this.soComAusencias;
    // Legenda: os tipos disponíveis e os que aparecem neste período.
    const L = AusConfig.tipos(), usados = new Set(barras.map(b => AusConfigLogica.tipoDe(b.tipo, L).nome));
    document.getElementById('ausEquipaTipos').innerHTML = L.filter(t => t.ativo || usados.has(t.nome)).map(t => { const c = AusConfig.marca(t.nome); return `<span><i class="${c.cls}" style="${c.estilo}"></i>${escapeHtml(t.nome)}</span>`; }).join('');
    document.getElementById('ausEquipaNota').hidden = !mensal || m.linhas.length < 2;

    // Em 3 meses só se desenham as colunas com fundo próprio (bloqueadas e hoje): com muitas pessoas seriam milhares de células.
    const fundos = m.dias.map((iso, i) => ({ iso, i, motivo: bloq(iso) })).filter(x => mensal || x.motivo || x.iso === hoje);
    const cls = x => `aeq-c${x.motivo ? ' p' : ''}${x.iso === hoje ? ' h' : ''}`;
    const fundo = fundos.map(x => `<div class="${cls(x)}" style="grid-column:${x.i + 2}"></div>`).join('');
    const linha = (c, html, extra) => `<div class="aeq-l${c ? ' ' + c : ''}" style="${extra || ''}">${html}</div>`;
    const LETRAS = 'DSTQQSS';
    const cab = mensal
      ? fundos.map(x => `<div class="${cls(x)}" style="grid-column:${x.i + 2}" title="${escapeAttr(x.motivo)}">${x.i + 1}<small>${LETRAS[DateUtil.parseISO(x.iso).getDay()]}</small></div>`).join('')
      : m.dias.map((iso, i) => ({ iso, i })).filter(x => x.iso.endsWith('-01')).map(x => { const d = DateUtil.parseISO(x.iso); return `<div class="aeq-c" style="grid-column:${x.i + 2}/span ${new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()}">${this.MESES[d.getMonth()]}</div>`; }).join('');
    const linhas = m.linhas.filter(l => !this.soComAusencias || l.barras.length), aRetirar = AusPedidos.ativo() ? AusPedidosLogica.idsARetirar(AusPedidos.pedidos) : new Set();
    const comGrupos = new Set(m.linhas.map(l => l.pessoa.grupo)).size > 1;
    let html = linha('aeq-cab', '<div class="aeq-nome">Pessoa</div>' + cab), grupo = null;
    linhas.forEach(l => {
      if (comGrupos && l.pessoa.grupo !== grupo) { grupo = l.pessoa.grupo; html += `<div class="aeq-grupo"><span>${escapeHtml(grupo || 'Sem equipa')}</span></div>`; }
      html += linha('', `<div class="aeq-nome" title="${escapeAttr(l.pessoa.nome)}">${escapeHtml(l.pessoa.nome)}</div>${fundo}${l.barras.map(b => this.htmlBarra(b, mensal, aRetirar.has(b.id))).join('')}`, `grid-template-rows:repeat(${l.faixas},minmax(36px,auto));`);
    });
    if (!linhas.length) html += `<p class="aeq-vazio">${m.linhas.length ? 'Ninguém tem ausências neste período.' : 'Sem pessoas para mostrar com estes filtros.'}</p>`;
    if (mensal && m.linhas.length > 1) {
      html += linha('aeq-tot', `<div class="aeq-nome">Disponíveis<small>de ${m.linhas.length} pessoas</small></div>` + fundos.map(x => {
        const t = m.totais[x.iso];
        if (!t) return `<div class="${cls(x)}" style="grid-column:${x.i + 2}"></div>`;
        const s = this.sel && this.sel.dia === x.iso;
        return `<button type="button" class="${cls(x)}${t.pouco ? ' pouco' : ''}${s ? ' sel' : ''}" style="grid-column:${x.i + 2}" data-aeq-dia="${x.iso}" aria-pressed="${!!s}" aria-label="${this.data(x.iso)}: ${t.disponiveis} de ${t.total} disponíveis">${t.disponiveis}</button>`;
      }).join(''));
    }
    el.style.setProperty('--n', m.dias.length);
    el.style.setProperty('--d', mensal ? '27px' : '9px');
    el.innerHTML = html;
    if (this._mostrarHoje && el.offsetParent) {      // em ecrãs estreitos, começa com o dia de hoje à vista
      this._mostrarHoje = false;
      const h = el.querySelector('.aeq-c.h'), n = el.querySelector('.aeq-nome');
      if (h && n) el.scrollLeft = Math.max(0, h.offsetLeft - n.offsetWidth - 40);
    }
    this.renderDetalhe(bloq, aRetirar);
  },
  htmlBarra(b, mensal, sai) {
    const s = !!this.sel && this.sel.barra === b.id, m = AusConfig.marca(b.tipo);
    const texto = !mensal ? '' : b.tam > 4 ? `${b.tipo} · ${b.dias} d` : b.tam > 2 ? b.tipo : '';
    const rotulo = `${b.pessoa.nome}: ${b.tipo}, ${this.periodo(b)}, ${this.dias(b.dias)}${b.pendente ? ', por aprovar' : ''}${sai ? ', com pedido para retirar' : ''}`;
    return `<button type="button" class="aeq-b ${m.cls}${b.pendente ? ' pend' : ''}${sai ? ' sai' : ''}${b.vemDeAntes ? ' esq' : ''}${b.continua ? ' drt' : ''}" style="${m.estilo}grid-column:${b.col + 2}/span ${b.tam};grid-row:${b.faixa + 1}" data-aeq-barra="${escapeAttr(b.id)}" aria-pressed="${s}" aria-label="${escapeAttr(rotulo)}" title="${escapeAttr(rotulo)}">${escapeHtml(texto)}</button>`;
  },
  renderDetalhe(bloq, aRetirar) {
    const el = document.getElementById('ausEquipaDetalhe');
    el.hidden = !this.sel;
    el.parentElement.classList.toggle('ve-com-detalhe', !!this.sel);
    if (!this.sel) { el.innerHTML = ''; return; }
    const item = b => `<li><b>${escapeHtml(b.pessoa.nome)}</b><small>${escapeHtml(b.tipo)}, ${this.periodo(b)}${b.pendente ? ' · por aprovar' : ''}</small></li>`;
    const topo = (t, s) => `<div class="ve-det-topo"><div><h3>${escapeHtml(t)}</h3><p class="hint">${escapeHtml(s)}</p></div><button type="button" class="ib" data-aeq-fechar title="Fechar" aria-label="Fechar o detalhe">${Icones.svg('x', 18)}</button></div>`;
    if (this.sel.dia) {
      const t = this._m.totais[this.sel.dia], d = DateUtil.parseISO(this.sel.dia);
      el.innerHTML = topo(`${d.getDate()} de ${this.MESES[d.getMonth()].toLowerCase()}`, `${t.disponiveis} de ${t.total} disponíveis`)
        + (t.ausentes.length ? `<b>Ausentes</b><ul class="aeq-lista">${t.ausentes.map(item).join('')}</ul>` : '<p>Ninguém ausente.</p>');
      return;
    }
    const b = this._m.linhas.flatMap(l => l.barras).find(x => x.id === this.sel.barra), p = AusPedidos.pedidos.find(x => (x.criadas || []).includes(b.id) && AusPedidosLogica.aberto(x));
    const estado = !b.pendente ? 'Aprovada' : p ? AusPedidosLogica.rotulo(p, App.state, AusPedidos.processos, DateUtil.todayISO()).texto : 'Por aprovar';
    const juntos = AusEquipaLogica.nosMesmosDias(b, this._m.linhas, bloq);
    el.innerHTML = topo(b.pessoa.nome, b.pessoa.grupo || 'Sem equipa')
      + `<p><b>${escapeHtml(b.tipo)}</b>, ${this.periodo(b)}<br>${this.dias(b.dias)}<br>${escapeHtml(estado)}${aRetirar.has(b.id) ? '<br>Há um pedido em aprovação para a retirar.' : ''}</p>
        ${b.pendente && AusPedidos.podeAprovacoes() ? '<button type="button" class="btn btn-sm" data-aeq-aprovacoes>Abrir em Aprovações</button>' : ''}
        ${juntos.length ? `<h4>Ausentes nos mesmos dias, na equipa</h4><ul class="aeq-lista">${juntos.map(item).join('')}</ul>` : ''}`;
  },
  aoClicar(ev) {
    const b = ev.target.closest('button');
    if (!b) return;
    if ('aeqAprovacoes' in b.dataset) { AusPedidos.irPara('aprovacoes'); return; }
    if ('aeqFechar' in b.dataset) { this.sel = null; this.render(); return; }
    const dia = b.dataset.aeqDia, barra = b.dataset.aeqBarra;
    if (!dia && !barra) return;
    const igual = this.sel && (dia ? this.sel.dia === dia : this.sel.barra === barra);
    this.sel = igual ? null : dia ? { dia } : { barra };
    this.render();
    const novo = [...document.querySelectorAll('#ausEquipaMapa button')].find(x => dia ? x.dataset.aeqDia === dia : x.dataset.aeqBarra === barra);
    if (novo) { novo.focus({ preventScroll: true }); novo.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    if (this.sel && window.matchMedia('(max-width:1100px)').matches) document.getElementById('ausEquipaDetalhe').scrollIntoView({ block: 'nearest' });
  },
  ligar() {
    const id = x => document.getElementById(x);
    if (!id('ausEquipaMapa')) return;
    id('ausEquipaArea').addEventListener('click', ev => this.aoClicar(ev));
    id('btnEquipaAusMesAnt').addEventListener('click', () => this.navegar(-1));
    id('btnEquipaAusMesSeg').addEventListener('click', () => this.navegar(1));
    id('btnEquipaAusHoje').addEventListener('click', () => { this.irParaHoje(); this.render(); });
    id('ausEquipaSo').addEventListener('change', ev => { this.soComAusencias = ev.target.checked; this.render(); });
    document.querySelectorAll('[data-aeq-meses]').forEach(b => b.addEventListener('click', () => { this.meses = Number(b.dataset.aeqMeses); this.sel = null; this.render(); }));
  }
};
