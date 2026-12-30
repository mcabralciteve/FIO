// Cronograma → clicar nas "Horas Reais" de uma tarefa: janela junto à célula com quem registou horas e em que dias. Só leitura.
// As contas estão em js/horas-reais-logica.js; quem vê o quê é a regra de sempre das horas (App.filtroVerRegisto): o que não se
// pode ver aparece somado em "Outras pessoas".
const HorasTarefa = {
  aberto: null,         // { projetoId, tarefaId } ou null
  modo: 'pessoa',       // 'pessoa' | 'dia'
  abertas: new Set(),   // pessoas com os dias à vista
  el: null,

  h(n) { return (Math.round(n * 100) / 100).toLocaleString('pt-PT', { maximumFractionDigits: 2 }) + ' h'; },
  // "10/12"; com o ano quando não é o corrente.
  data(iso) {
    const [a, m, d] = String(iso || '').split('-');
    return d ? `${d}/${m}${a === DateUtil.todayISO().slice(0, 4) ? '' : '/' + a}` : 'sem data';
  },
  dataLonga(iso) {
    const d = iso ? DateUtil.parseISO(iso) : null;
    return (d ? ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][d.getDay()] + ', ' : '') + this.data(iso);
  },

  botao(tarefa, horas) {
    return `<button type="button" class="hr-abrir" data-acao="horas-reais" aria-haspopup="dialog" title="Ver quem registou estas horas e em que dias" aria-label="${escapeAttr(`${horas} registadas em ${tarefa.nome}: ver quem e quando`)}">${horas}</button>`;
  },
  ancora() { return this.aberto && document.querySelector(`#tabelaTarefas tr[data-id="${CSS.escape(this.aberto.tarefaId)}"] .hr-abrir`); },

  alternar(projetoId, tarefaId) {
    if (this.aberto && this.aberto.tarefaId === tarefaId) { this.fechar(true); return; }
    this.fechar();
    this.aberto = { projetoId, tarefaId };
    this.modo = 'pessoa';
    this.abertas = new Set();
    const el = this.el = document.createElement('div');
    el.className = 'hr-janela';
    el.tabIndex = -1;
    el.setAttribute('role', 'dialog');
    el.addEventListener('click', ev => this.clique(ev));
    document.body.appendChild(el);
    const g = this.grupos();
    if (g && g.pessoas.length === 1) this.abertas.add(g.pessoas[0].chave);
    this.desenhar(g);
    if (!this.el) return;
    this.posicionar();
    el.focus();
    this._fora = ev => { if (!el.contains(ev.target) && !(ev.target.closest && ev.target.closest('.hr-abrir'))) this.fechar(); };
    this._tecla = ev => { if (ev.key === 'Escape') { ev.stopPropagation(); this.fechar(true); } };
    this._tamanho = () => this.posicionar();
    document.addEventListener('pointerdown', this._fora, true);
    document.addEventListener('keydown', this._tecla, true);
    window.addEventListener('resize', this._tamanho);
  },
  fechar(devolverFoco) {
    if (!this.el) return;
    const ancora = this.ancora();
    document.removeEventListener('pointerdown', this._fora, true);
    document.removeEventListener('keydown', this._tecla, true);
    window.removeEventListener('resize', this._tamanho);
    this.el.remove();
    this.el = this.aberto = null;
    if (ancora) { ancora.classList.remove('aberto'); if (devolverFoco) ancora.focus(); }
  },
  // A tabela de tarefas voltou a desenhar-se (dados novos, outro projeto…): acompanha-a, ou fecha se a célula já não existe.
  atualizar() {
    if (!this.el) return;
    const p = App.projetoAtivo();
    if (!p || p.id !== this.aberto.projetoId || !this.ancora()) { this.fechar(); return; }
    this.desenhar(this.grupos());
  },

  grupos() {
    const p = App.state.projetos[this.aberto.projetoId], t = p && App.tarefaPorId(p, this.aberto.tarefaId);
    if (!t) return null;
    const g = HorasReaisLogica.agruparDetalhe(HorasReaisLogica.registosDaTarefa(p, t.id, App.state.registos, App.state.recursos), App.filtroVerRegisto());
    return Object.assign(g, { tarefa: t, fase: App.temFilhos(p, t.id) });
  },
  clique(ev) {
    if (ev.target.closest('[data-hr-fechar]')) { this.fechar(true); return; }
    const modo = ev.target.closest('[data-hr-modo]'), pessoa = ev.target.closest('[data-hr-pessoa]');
    if (modo) this.modo = modo.dataset.hrModo;
    else if (pessoa) { const k = pessoa.dataset.hrPessoa; if (!this.abertas.delete(k)) this.abertas.add(k); }
    else return;
    const foco = modo ? `[data-hr-modo="${this.modo}"]` : `[data-hr-pessoa="${CSS.escape(pessoa.dataset.hrPessoa)}"]`;
    this.desenhar(this.grupos());
    const alvo = this.el && this.el.querySelector(foco);
    if (alvo) alvo.focus();
  },

  linha(titulo, i, g) {
    const notas = [g.fase ? i.tarefaNome : '', i.registo.notas].filter(Boolean).map(x => `<small>${escapeHtml(x)}</small>`).join('');
    const deduzida = i.deduzida ? '<small class="hr-deduzida">Registo sem uma tarefa deste projeto: conta aqui por ser a única tarefa da pessoa no projeto</small>' : '';
    return `<div class="hr-linha"><span>${escapeHtml(titulo)}${notas}${deduzida}</span><b>${this.h(i.horas)}</b></div>`;
  },
  desenhar(g) {
    if (!g || !g.total) { this.fechar(); return; }
    const ancora = this.ancora();
    if (ancora) ancora.classList.add('aberto');
    const variasPessoas = g.pessoas.length > 1, porDia = variasPessoas && this.modo === 'dia';
    // Com horas de outros por mostrar, o resumo não diz quantas pessoas são nem até quando registaram.
    const resumo = [`${this.h(g.total)} registadas`];
    if (!g.outras) resumo.push(`${g.pessoas.length} ${variasPessoas ? 'pessoas' : 'pessoa'}`, g.de === g.ate ? this.data(g.de) : `de ${this.data(g.de)} a ${this.data(g.ate)}`);
    const pessoas = g.pessoas.map(x => {
      const ab = this.abertas.has(x.chave);
      return `<div class="hr-grupo"><button type="button" class="hr-pessoa" data-hr-pessoa="${escapeAttr(x.chave)}" aria-expanded="${ab}">${Icones.svg(ab ? 'chevron-down' : 'chevron-right', 14)}
        <span>${escapeHtml(x.nome)}<small>${x.dias === 1 ? `1 dia · ${this.data(x.ultimo)}` : `${x.dias} dias · último registo a ${this.data(x.ultimo)}`}</small></span><b>${this.h(x.horas)}</b></button>
        ${ab ? x.itens.map(i => this.linha(this.dataLonga(i.registo.data), i, g)).join('') : ''}</div>`;
    }).join('');
    const dias = g.dias.map(x => `<div class="hr-grupo"><div class="hr-dia"><span>${this.dataLonga(x.data)}</span><b>${this.h(x.horas)}</b></div>
      ${x.itens.map(i => this.linha(i.registo.pessoa, i, g)).join('')}</div>`).join('');
    const lista = this.el.querySelector('.hr-lista'), scroll = lista ? lista.scrollTop : 0;
    this.el.setAttribute('aria-label', 'Horas registadas em ' + g.tarefa.nome);
    this.el.innerHTML = `
      <div class="hr-topo"><div><h3>${escapeHtml(g.tarefa.nome)}</h3><small>${resumo.join(' · ')}</small></div>
        <button type="button" class="ib" data-hr-fechar title="Fechar" aria-label="Fechar">${Icones.svg('x', 18)}</button></div>
      ${variasPessoas ? `<div class="hr-modo" role="group" aria-label="Arrumar as horas">${[['pessoa', 'Por pessoa'], ['dia', 'Por dia']].map(([k, r]) =>
        `<button type="button" data-hr-modo="${k}" aria-pressed="${(k === 'dia') === porDia}">${r}</button>`).join('')}</div>` : ''}
      <div class="hr-lista">${porDia ? dias : pessoas}
        ${g.outras ? `<div class="hr-grupo hr-outras"><span>${g.pessoas.length ? 'Outras pessoas' : 'Registadas por outras pessoas'}<small>Só o gestor do projeto e a chefia veem o detalhe</small></span><b>${this.h(g.outras)}</b></div>` : ''}</div>
      <div class="hr-total"><span>${g.fase ? 'Total da fase' : 'Total da tarefa'}</span><b>${this.h(g.total)}</b></div>`;
    this.el.querySelector('.hr-lista').scrollTop = scroll;
  },
  // Por baixo da célula; se não couber, por cima; sempre dentro do ecrã. A altura máxima fica fixa, para não saltar ao abrir pessoas.
  posicionar() {
    const a = this.ancora();
    if (!this.el || !a) return;
    const r = a.getBoundingClientRect(), m = 12, abaixo = innerHeight - r.bottom - m - 6, acima = r.top - m - 6;
    const porBaixo = abaixo >= 360 || abaixo >= acima;
    const s = this.el.style;
    s.maxHeight = Math.min(560, Math.max(220, porBaixo ? abaixo : acima)) + 'px';
    s.left = Math.max(m, Math.min(r.left, innerWidth - this.el.offsetWidth - m)) + 'px';
    s.top = porBaixo ? r.bottom + 6 + 'px' : 'auto';
    s.bottom = porBaixo ? 'auto' : innerHeight - r.top + 6 + 'px';
  }
};
