// Equipa → Alocações. Com uma pessoa escolhida: o mês dela em calendário. Com "Todas": um mapa com uma linha por pessoa.
// Ao clicar num dia abre o detalhe ao lado. As regras estão em js/alocacoes-logica.js; as horas vêm de js/capacidade.js.
// Quem se pode ver: App.recursosPermitidosRegisto() (Administrador toda a gente; Gestor quem está nos seus projetos), sempre com
// o quadro completo da pessoa e não só os projetos de quem está a ver.
const Alocacoes = {
  sel: null,            // { pessoa: id, iso } do dia aberto no detalhe
  ultima: '',           // última pessoa vista, para o botão "Pessoa"
  soSobre: false,
  MESES: ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'],
  DIAS: ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'],
  h(n) { return AlocacoesLogica.h(n); },

  // Preenche os seletores e devolve as pessoas que passam nos filtros de Departamento e Equipa.
  filtros() {
    const e = App.els, f = App.filtrosAlocacoes, projetos = App.projetosAlocacaoPermitidos();
    const daOrg = App.aplicarFiltroOrg(e.fAlocDept, e.fAlocEquipa, App.recursosAtivos(App.recursosPermitidosRegisto()), f);
    const preencher = (el, todos, opcoes, valor, valido) => { el.innerHTML = `<option value="">${todos}</option>` + opcoes; el.value = valido ? valor : ''; };
    preencher(e.fAlocPessoa, 'Todas', App.opcoesPessoasPorDepartamento(daOrg, r => r.id), f.pessoa, daOrg.some(r => r.id === f.pessoa));
    preencher(e.fAlocProjeto, 'Todos', projetos.slice().sort((a, b) => App.compararProjetos(a, b)).map(p => `<option value="${escapeAttr(p.id)}">${escapeHtml(App.rotuloProjetoCompleto(p))}</option>`).join(''), f.projeto, projetos.some(p => p.id === f.projeto));
    const clientes = [...new Set(projetos.map(p => p.cliente).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt'));
    preencher(e.fAlocCliente, 'Todos', clientes.map(c => `<option value="${escapeAttr(c)}">${escapeHtml(c)}</option>`).join(''), f.cliente, clientes.includes(f.cliente));
    App.filtrosAlocacoes = { dept: e.fAlocDept.value, equipa: e.fAlocEquipa.value, pessoa: e.fAlocPessoa.value, projeto: e.fAlocProjeto.value, cliente: e.fAlocCliente.value };
    return daOrg.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
  },
  // Passa no filtro de Projeto/Cliente? As horas e a cor do dia são sempre as do dia todo: o filtro só destaca.
  passa(g) { const f = App.filtrosAlocacoes; return (!f.projeto || g.projetoId === f.projeto) && (!f.cliente || g.cliente === f.cliente); },
  comFiltro() { const f = App.filtrosAlocacoes; return !!(f.projeto || f.cliente); },

  diasDe(r, isos, hojeISO) {
    const criticos = isos.some(iso => iso >= hojeISO) ? Capacidade.intervalosCriticos({ id: r.id }) : [];
    return isos.map(iso => {
      const data = DateUtil.parseISO(iso);
      const itens = Capacidade.tarefasAtivasNoDia(data, r.id).map(({ projeto, tarefa }) => ({
        projetoId: projeto.id, projeto: projeto.nome, cliente: projeto.cliente || '', tarefa: tarefa.nome, fim: tarefa.fim, horas: Capacidade.horasTarefaNoDia(projeto, tarefa, r.id, data)
      })).filter(x => x.horas > 0);
      return AlocacoesLogica.dia({
        iso, hojeISO, itens, motivo: App.diaBloqueadoRegisto(iso, r), capacidade: Capacidade.capacidadeDiaria(data, r),
        classe: horas => Capacidade.classeDia(data, r.id, criticos, horas)
      });
    });
  },

  render() {
    const el = App.els.calendarioAlocacoes;
    if (!el) return;
    if (!App.souGestorDeAlgumProjeto() && !App.souLiderDeAlgumaEquipa()) return; // sem acesso (o separador nem devia estar visível)
    // Nunca reaproveitar um cache da Capacidade anterior à última alteração a ausências, feriados ou tarefas.
    Capacidade.limparCaches();
    App.limparCacheDiasUteisEntre();
    this.legenda();
    if (!App.alocMesAtual) { const hoje = new Date(); App.alocMesAtual = { ano: hoje.getFullYear(), mes: hoje.getMonth() }; }
    const { ano, mes } = App.alocMesAtual, pessoas = this.filtros(), escolhida = pessoas.find(r => r.id === App.filtrosAlocacoes.pessoa);
    this._ids = pessoas.map(r => r.id);
    if (escolhida) this.ultima = escolhida.id;
    const de = new Date(ano, mes, 1), ate = new Date(ano, mes + 1, 0), hojeISO = DateUtil.todayISO();
    if (escolhida) { de.setDate(1 - de.getDay()); ate.setDate(ate.getDate() + 6 - ate.getDay()); }
    const isos = [];
    for (let c = de; c <= ate; c = DateUtil.addDays(c, 1)) isos.push(DateUtil.toISO(c));
    const linhas = (escolhida ? [escolhida] : pessoas).map(r => ({ r, dias: this.diasDe(r, isos, hojeISO) }));

    const lateral = el.scrollLeft;
    App.els.alocMesLabel.textContent = `${this.MESES[mes]} ${ano}`;
    document.querySelectorAll('[data-aloc-vista]').forEach(b => { const s = (b.dataset.alocVista === 'pessoa') === !!escolhida; b.classList.toggle('btn-primary', s); b.setAttribute('aria-pressed', s); });
    document.getElementById('alocSo').checked = this.soSobre;
    document.getElementById('alocSoLinha').hidden = !!escolhida;
    document.getElementById('alocNota').textContent = (escolhida
      ? 'De hoje para a frente são horas previstas: o que falta de cada tarefa, repartido pelos dias úteis até ao prazo. '
      : 'Cada número são as horas de projeto da pessoa nesse dia. Clica num nome para abrir o mês dessa pessoa. ')
      + 'Nos dias passados são as horas registadas, sem cor. Sobre-alocado quer dizer que o trabalho não cabe até aos prazos.'
      + (this.comFiltro() ? ' Com um projeto ou cliente escolhido, as horas e a cor continuam a ser as do dia todo.' : '');
    el.className = escolhida ? 'calendario-registos' : 'aeq-mapa aloc-mapa';
    el.innerHTML = escolhida ? this.htmlCalendario(linhas[0], mes, hojeISO) : this.htmlMapa(linhas, isos, hojeISO);
    if (!escolhida) {
      el.style.setProperty('--n', isos.length);
      const h = el.querySelector('.aeq-c.h'), n = el.querySelector('.aeq-nome');
      if (this._mostrarHoje && el.offsetParent) { this._mostrarHoje = false; if (h) el.scrollLeft = Math.max(0, h.offsetLeft - n.offsetWidth - 40); }
      else el.scrollLeft = lateral;
    }
    const linha = this.sel && linhas.find(l => l.r.id === this.sel.pessoa), dia = linha && linha.dias.find(d => d.iso === this.sel.iso);
    if (!dia) this.sel = null;
    this.renderDetalhe(linha && linha.r, dia, !!escolhida);
  },
  // Os mesmos limiares e cores da Capacidade, mais os dois estados que só existem aqui.
  legenda() {
    App.renderLegendaOcupacao('legendaOcupacao');
    const el = document.getElementById('legendaOcupacao');
    if (el.lastElementChild) el.lastElementChild.remove();      // "Sem capacidade/alocação": aqui divide-se em dois
    el.insertAdjacentHTML('beforeend', '<span><span class="legend-swatch" style="background:var(--branco);"></span> Sem alocação, ou dia passado (horas registadas)</span><span><span class="legend-swatch aloc-parado"></span> Fim de semana, feriado ou ausência</span>');
  },
  marca(r, d, hojeISO) { return `${d.iso === hojeISO ? ' hoje' : ''}${this.sel && this.sel.pessoa === r.id && this.sel.iso === d.iso ? ' ve-sel' : ''}`; },
  rotulo(r, d) {
    const x = DateUtil.parseISO(d.iso);
    return `${r.nome}, ${x.getDate()} de ${this.MESES[x.getMonth()].toLowerCase()}: ${this.h(d.horas)} horas${d.texto ? ', ' + d.texto : ''}`;
  },
  barra(d) { return `<span class="ve-barra"><i style="width:${d.capacidade > 0 ? Math.min(100, Math.round(d.horas / d.capacidade * 100)) : 100}%"></i></span>`; },

  htmlCalendario({ r, dias }, mes, hojeISO) {
    return '<div class="cal-cabecalho aloc-cols">' + this.DIAS.map(d => `<div>${d.slice(0, 3)}</div>`).join('') + '</div><div class="cal-grelha aloc-cols">' + dias.map(d => {
      const x = DateUtil.parseISO(d.iso), fds = x.getDay() % 6 === 0;
      const classes = `cal-dia aloc-dia aloc-${d.estado}${x.getMonth() !== mes ? ' fora-mes' : ''}${fds ? ' aloc-fds' : ''}${this.marca(r, d, hojeISO)}`;
      const numero = `<span class="cal-dia-numero">${x.getDate()}<span class="aloc-semana"> ${this.DIAS[x.getDay()].toLowerCase()}</span>${d.iso === hojeISO ? ' <span class="ve-hoje">Hoje</span>' : ''}</span>`;
      if (!d.horas) return `<div class="${classes}">${numero}<span class="ve-texto">${escapeHtml(d.motivo === 'Fim de semana' ? '' : d.texto)}</span></div>`;
      const projetos = d.projetos.filter(g => this.passa(g)), mais = projetos.length - 3;
      return `<div class="${classes}" role="button" tabindex="0" data-aloc-dia="${d.iso}" data-aloc-pessoa="${escapeAttr(r.id)}" aria-label="${escapeAttr(this.rotulo(r, d))}. Ver tarefas">
        <span class="aloc-topo">${numero}<span class="aloc-horas">${this.h(d.horas)}<small>${d.passado || !d.capacidade ? ' h' : '/' + this.h(d.capacidade) + ' h'}</small></span></span>
        ${d.passado ? '' : this.barra(d)}<span class="ve-texto${d.passado ? '' : ' aloc-forte'}">${escapeHtml(d.texto)}</span>
        ${projetos.slice(0, 3).map(g => `<span class="aloc-proj" title="${escapeAttr(g.projeto + (g.cliente ? ' (' + g.cliente + ')' : ''))}"><i style="background:${App.corPessoaCalendario(g.projeto)}"></i><span>${escapeHtml(g.projeto)}</span><b>${this.h(g.horas)}</b></span>`).join('')}
        ${mais > 0 ? `<span class="aloc-mais">+${mais} projeto${mais > 1 ? 's' : ''}</span>` : ''}
      </div>`;
    }).join('') + '</div>';
  },

  htmlMapa(linhas, isos, hojeISO) {
    const parado = iso => App.motivoDiaBloqueadoFerias(iso), cls = iso => `aeq-c${parado(iso) ? ' p' : ''}${iso === hojeISO ? ' h' : ''}`;
    const orgs = new Map(linhas.map(l => [l.r.id, App.orgDoRecurso(l.r)])), variosDep = new Set([...orgs.values()].map(o => o.deptId)).size > 1;
    linhas.forEach(l => { const o = orgs.get(l.r.id); l.grupo = o.equipaId ? (variosDep && o.deptId ? o.deptNome + ' · ' : '') + o.equipaNome : ''; });
    const visiveis = linhas.filter(l => !this.soSobre || l.dias.some(d => d.estado === 'critico'))
      .sort((a, b) => (!a.grupo - !b.grupo) || a.grupo.localeCompare(b.grupo, 'pt') || a.r.nome.localeCompare(b.r.nome, 'pt'));
    const comGrupos = new Set(linhas.map(l => l.grupo)).size > 1, filtrado = this.comFiltro();
    let grupo = null;
    let html = '<div class="aeq-l aeq-cab"><div class="aeq-nome">Pessoa</div>' + isos.map((iso, i) => `<div class="${cls(iso)}" title="${escapeAttr(parado(iso))}">${i + 1}<small>${this.DIAS[DateUtil.parseISO(iso).getDay()][0]}</small></div>`).join('') + '</div>';
    visiveis.forEach(({ r, dias, grupo: g }) => {
      if (comGrupos && g !== grupo) { grupo = g; html += `<div class="aeq-grupo"><span>${escapeHtml(g || 'Sem equipa')}</span></div>`; }
      html += `<div class="aeq-l"><button type="button" class="aeq-nome" data-aloc-abrir="${escapeAttr(r.id)}" title="Abrir o mês de ${escapeAttr(r.nome)}">${escapeHtml(r.nome)}</button>` + dias.map(d => {
        const c = `aeq-c aloc-cel aloc-${d.estado}${d.iso === hojeISO ? ' h' : ''}`;
        if (!d.horas) return `<div class="${c}" title="${escapeAttr(d.texto)}"></div>`;
        const foraFiltro = filtrado && !d.projetos.some(p => this.passa(p));
        return `<button type="button" class="${c}${foraFiltro ? ' aloc-fora' : ''}${this.sel && this.sel.pessoa === r.id && this.sel.iso === d.iso ? ' ve-sel' : ''}" data-aloc-dia="${d.iso}" data-aloc-pessoa="${escapeAttr(r.id)}" title="${escapeAttr(d.texto)}" aria-label="${escapeAttr(this.rotulo(r, d))}">${this.h(d.horas)}</button>`;
      }).join('') + '</div>';
    });
    if (!visiveis.length) return html + `<p class="aeq-vazio">${linhas.length ? 'Ninguém está sobre-alocado neste mês.' : 'Sem pessoas para mostrar com estes filtros.'}</p>`;
    const livres = AlocacoesLogica.livresPorDia(visiveis, isos, hojeISO);
    return html + '<div class="aeq-l aeq-tot"><div class="aeq-nome">Horas livres<small>das pessoas à vista</small></div>' + isos.map((iso, i) => `<div class="${cls(iso)} aloc-cel">${livres[i] === null ? '' : Math.round(livres[i])}</div>`).join('') + '</div>';
  },

  renderDetalhe(r, d, naPessoa) {
    const el = document.getElementById('alocDetalhe');
    el.hidden = !d;
    el.parentElement.classList.toggle('ve-com-detalhe', !!d);
    if (!d) { el.innerHTML = ''; return; }
    const x = DateUtil.parseISO(d.iso), curta = data => DateUtil.formatShort(data);
    const critico = d.estado === 'critico' ? Capacidade.intervalosCriticos({ id: r.id }).filter(v => x >= v.inicio && x <= v.fim) : [];
    el.className = `ve-detalhe aloc-${d.estado}`;
    el.innerHTML = `<div class="ve-det-topo"><div><h3>${this.DIAS[x.getDay()]}, ${x.getDate()} de ${this.MESES[x.getMonth()].toLowerCase()}</h3><p class="hint">${escapeHtml(r.nome)}</p></div>
        <button type="button" class="ib" data-aloc-fechar title="Fechar" aria-label="Fechar o detalhe do dia">${Icones.svg('x', 18)}</button></div>
      ${d.passado ? `<p><b>${this.h(d.horas)} h registadas em projetos</b>${d.motivo ? ' · ' + escapeHtml(d.motivo) : ''}</p>` : `${this.barra(d)}<p><b>${this.h(d.horas)}${d.capacidade > 0 ? ' de ' + this.h(d.capacidade) : ''} h</b> · ${escapeHtml(d.texto)}</p>`}
      ${critico.map(v => `<p class="aloc-aviso">De ${curta(v.inicio)} a ${curta(v.fim)} há ${this.h(v.demanda)} h de trabalho para ${this.h(v.capacidade)} h disponíveis.</p>`).join('')}
      <div class="ve-det-lista">${d.projetos.map(g => `<div class="aloc-grupo${this.passa(g) ? '' : ' aloc-fora'}" style="--c:${App.corPessoaCalendario(g.projeto)}">
        <div><span><b>${escapeHtml(g.projeto)}</b>${g.cliente ? `<small>${escapeHtml(g.cliente)}</small>` : ''}</span><b>${this.h(g.horas)} h</b></div>
        ${g.tarefas.map(t => `<div><span>${escapeHtml(t.tarefa)}${t.fim ? `<small>prazo ${curta(DateUtil.parseISO(t.fim))}</small>` : ''}</span><span>${this.h(t.horas)} h</span></div>`).join('')}
        ${App.estouEnvolvidoEm(g.projetoId) ? `<button type="button" class="btn btn-sm" data-aloc-gantt="${escapeAttr(g.projetoId)}">Abrir no Gantt</button>` : ''}</div>`).join('')}
        ${naPessoa ? '' : `<button type="button" class="btn btn-sm" data-aloc-abrir="${escapeAttr(r.id)}" style="margin-top:12px;">Abrir o mês desta pessoa</button>`}</div>`;
  },

  // Mudar de vista é escolher (ou não) uma pessoa no filtro, com a mesma preferência guardada que o seletor.
  verPessoa(id) {
    App.filtrosAlocacoes.pessoa = id;
    if (!id) this._mostrarHoje = true;
    VistaPreferida.escolhaDoSeletor(App.usuarioAtualId, 'alocacoes', id, App.perfilAtual()?.recursoId);
    this.render();
  },
  aoClicar(ev) {
    const alvo = ev.target.closest('button,[data-aloc-dia]');
    if (!alvo) return;
    const d = alvo.dataset;
    if (d.alocGantt) { App.abrirProjetoNoGantt(d.alocGantt); return; }
    if (d.alocAbrir) { this.verPessoa(d.alocAbrir); return; }
    if ('alocFechar' in d) { this.sel = null; this.render(); return; }
    if (!d.alocDia) return;
    const igual = this.sel && this.sel.iso === d.alocDia && this.sel.pessoa === d.alocPessoa;
    this.sel = igual ? null : { iso: d.alocDia, pessoa: d.alocPessoa };
    this.render();
    const novo = [...App.els.calendarioAlocacoes.querySelectorAll('[data-aloc-dia]')].find(x => x.dataset.alocDia === d.alocDia && x.dataset.alocPessoa === d.alocPessoa);
    if (novo) { novo.focus({ preventScroll: true }); novo.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    if (this.sel && window.matchMedia('(max-width:1100px)').matches) document.getElementById('alocDetalhe').scrollIntoView({ block: 'nearest' });
  },
  ligar() {
    const area = document.getElementById('alocArea');
    if (!area) return;
    this._mostrarHoje = true;
    area.addEventListener('click', ev => this.aoClicar(ev));
    area.addEventListener('keydown', ev => {
      if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches('div[data-aloc-dia]')) { ev.preventDefault(); this.aoClicar(ev); }
    });
    document.querySelectorAll('[data-aloc-vista]').forEach(b => b.addEventListener('click', () =>
      this.verPessoa(b.dataset.alocVista === 'pessoa' ? AlocacoesLogica.pessoaAAbrir(this._ids || [], this.ultima, App.perfilAtual()?.recursoId) : '')));
    document.getElementById('alocSo').addEventListener('change', ev => { this.soSobre = ev.target.checked; this.render(); });
  }
};
