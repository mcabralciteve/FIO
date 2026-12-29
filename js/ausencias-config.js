// Configurações → Ausências: feriados por ano, tipos de ausência e e-mail dos RH (regras em js/ausencias-config-logica.js).
// Na base (supabase/permissoes_fase1.sql) os feriados e o e-mail pedem "Gerir" em Equipa e os tipos "Gerir" em Horas: cada
// parte só aparece a quem a pode gravar.
const AusConfig = {
  ano: null, preparar: false,
  ORIGEM: { nacional: 'Nacional', calculada: 'Data calculada', anterior: 'Igual ao ano anterior' },
  podeFeriados() { return App.podeConfigurarModulo('equipa'); },
  podeTipos() { return App.podeConfigurarModulo('horas'); },
  podeVer() { return this.podeFeriados() || this.podeTipos(); },

  // ---------- Usado pelos ecrãs de Ausências ----------
  tipos() { return AusConfigLogica.tipos(App.state.tiposTrabalho); },
  disponiveis() { return this.tipos().filter(t => t.ativo); },
  // Classe e estilo da cor de um tipo: as Férias têm classe própria (muda no tema escuro); os outros levam a cor configurada em --k.
  marca(nome) {
    const t = AusConfigLogica.tipoDe(nome, this.tipos());
    return t.fixo ? { cls: 't-ferias k-ferias', estilo: '' } : { cls: 't-cor', estilo: `--k:${escapeAttr(t.cor)};--kt:${AusConfigLogica.corTexto(t.cor)};` };
  },
  amostra(nome) { const m = this.marca(nome); return `<span class="legend-swatch ${m.cls}" style="${m.estilo}"></span>`; },
  emUso(t) { return AusConfigLogica.emUso(t, App.state.ausencias, App.state.registos); },

  // ---------- Ecrã ----------
  abrirFeriados(ano) { this.ano = ano || null; this.preparar = false; App.irParaAba('cfgAusencias'); App.subAbaCfg('cfgAusencias', 'feriados'); this.render(); },
  render() {
    const raiz = document.getElementById('tab-cfgAusencias');
    if (!raiz) return;
    const f = this.podeFeriados();
    raiz.querySelectorAll('[data-cfg-sub-btn]').forEach(b => { b.hidden = b.dataset.cfgSubBtn === 'tipos' ? !this.podeTipos() : !f; });
    // Uma atualização vinda de fora não apaga o que a pessoa está a escrever numa linha ou a escolher na proposta.
    const a = document.activeElement;
    if (!this._meu && (this.preparar || (a && a.matches('input') && a.closest('#cfgFeriados, #cfgTiposAus')))) return;
    this.renderFeriados(); this.renderTipos();
  },
  // Depois de uma alteração feita aqui: grava, redesenha tudo e volta a pôr o cursor onde estava.
  gravar() { App.persist(); this._manterFoco(() => App.renderTudo()); },
  redesenhar() { this._manterFoco(() => this.render()); },
  _manterFoco(fn) {
    const a = document.activeElement, linha = a && a.closest('#cfgFeriados tr, #cfgTiposAus tr'), campo = linha && a.dataset.campo;
    const seletor = campo && (linha.dataset.ferId ? `[data-fer-id="${CSS.escape(linha.dataset.ferId)}"]` : `[data-tipo-aus="${CSS.escape(linha.dataset.tipoAus)}"]`) + ` [data-campo="${campo}"]`;
    this._meu = true;
    try { fn(); } finally { this._meu = false; }
    const novo = seletor && document.querySelector(seletor);
    if (novo) novo.focus({ preventScroll: true });
  },

  renderFeriados() {
    const el = document.getElementById('cfgFeriados'), L = AusConfigLogica, S = App.state, atual = DateUtil.parseISO(DateUtil.todayISO()).getFullYear();
    if (!this.ano) this.ano = atual;
    const anos = [...new Set([...L.anos(S.feriados, atual), this.ano])].sort((a, b) => a - b), lista = L.doAno(S.feriados, this.ano), falta = L.proposta(this.ano, S.feriados);
    const dia = iso => { const d = DateUtil.parseISO(iso); return `${DateUtil.formatShort(d)} · ${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][d.getDay()]}`; };
    let html = `<div class="aus-cfg-anos" role="group" aria-label="Ano">${anos.map(a => `<button type="button" class="btn btn-sm${a === this.ano ? ' btn-primary' : ''}" data-fer-ano="${a}" aria-pressed="${a === this.ano}">${a}</button>`).join('')}
      ${lista.length && falta.length && !this.preparar ? `<button type="button" class="btn btn-sm aus-cfg-falta" data-fer-preparar>Ver feriados em falta (${falta.length})</button>` : ''}</div>`;
    if (this.preparar) {
      html += `<div class="card"><h3 style="margin-top:0;">Feriados de ${this.ano}</h3><p class="pagina-sub" style="margin-top:0;">Confirma antes de gravar e desmarca os que não se aplicam.</p>
        ${falta.map(x => `<label class="aus-cfg-prop"><input type="checkbox" checked data-fer-prop="${x.data}"><b>${dia(x.data)}</b><span>${escapeHtml(x.descricao)}</span><small>${this.ORIGEM[x.origem]}</small></label>`).join('')}
        <div class="aus-cfg-acoes"><button type="button" class="btn btn-primary" data-fer-juntar>Adicionar selecionados</button><button type="button" class="btn" data-fer-cancelar>Cancelar</button></div></div>`;
    } else if (!lista.length) {
      html += `<div class="aus-cfg-aviso"><span><b>${this.ano} ainda não tem feriados.</b> Enquanto não forem marcados, contam como dias úteis.</span><button type="button" class="btn btn-primary" data-fer-preparar>Preparar feriados de ${this.ano}</button></div>`;
    } else {
      html += `<div class="table-scroll"><table class="tabela-crud"><thead><tr><th>Data</th><th>Dia</th><th>Descrição</th><th></th></tr></thead><tbody>${lista.map(f => `<tr data-fer-id="${escapeAttr(f.id)}">
        <td><input type="date" value="${escapeAttr(f.data)}" data-campo="data" aria-label="Data"></td><td>${dia(f.data).split(' · ')[1]}</td><td><input type="text" value="${escapeAttr(f.descricao)}" data-campo="descricao" aria-label="Descrição" style="min-width:180px"></td>
        <td class="col-acoes"><button type="button" class="btn-icon" data-fer-eliminar title="Eliminar" aria-label="Eliminar ${escapeAttr(f.descricao)}">${Icones.svg('trash', 14)}</button></td></tr>`).join('')}</tbody></table></div>`;
    }
    el.innerHTML = html;
  },
  juntarFeriados(lista) { lista.forEach(x => App.state.feriados.push(App.novoFeriadoObj(x.data, x.descricao))); this.gravar(); },
  adicionarFeriado(form) {
    const data = form.data.value, descricao = form.descricao.value.trim();
    if (!data || !App.anoDataPlausivel(data)) { App.toast('Indica a data do feriado.'); return; }
    if (!descricao) { App.toast('Indica a descrição do feriado.'); return; }
    if (App.state.feriados.some(f => f.data === data)) { App.toast('Esse dia já está na lista de feriados.'); return; }
    this.ano = Number(data.slice(0, 4)); this.preparar = false;
    form.reset(); document.activeElement.blur();
    this.juntarFeriados([{ data, descricao }]);
    App.toast('Feriado adicionado.');
  },
  mudarFeriado(id, campo, valor) {
    const f = App.state.feriados.find(x => x.id === id), v = String(valor).trim();
    if (!f || !this.podeFeriados()) return;
    f[campo] = v;
    this.gravar();
  },
  // A data só se aplica ao sair do campo: enquanto se escreve, o browser vai dando datas intermédias (dia 1 antes de 13).
  mudarDataFeriado(id, v) {
    const f = App.state.feriados.find(x => x.id === id);
    if (!f || !this.podeFeriados() || v === f.data) return;
    if (!v || !App.anoDataPlausivel(v)) App.toast('Indica uma data válida.');
    else if (App.state.feriados.some(x => x.id !== id && x.data === v)) App.toast('Esse dia já está na lista de feriados.');
    else { f.data = v; this.ano = Number(v.slice(0, 4)); this.gravar(); return; }
    this.redesenhar();
  },

  renderTipos() {
    document.getElementById('cfgTiposAus').innerHTML = `<div class="table-scroll"><table class="tabela-crud"><thead><tr><th>Nome</th><th>Cor</th><th>Disponível</th><th></th></tr></thead><tbody>${this.tipos().map(t => {
      const preso = t.fixo || t.padrao || this.emUso(t), n = escapeAttr(t.nome);
      return `<tr data-tipo-aus="${n}"><td>${preso ? `<b>${escapeHtml(t.nome)}</b>` : `<input type="text" maxlength="60" value="${n}" data-campo="nome" aria-label="Nome">`}</td>
        <td>${t.fixo ? this.amostra(t.nome) : `<input type="color" value="${escapeAttr(t.cor)}" data-campo="cor" aria-label="Cor de ${n}" style="width:44px;padding:2px;">`}</td>
        <td><input type="checkbox" data-campo="ativo" aria-label="${n} disponível" ${t.ativo ? 'checked' : ''} ${t.fixo ? 'disabled' : ''}></td>
        <td class="col-acoes">${t.fixo ? '<span class="aus-cfg-selo">Fixo</span>' : preso ? `<span class="aus-cfg-selo">${this.emUso(t) ? 'Em uso' : 'De origem'}</span>` : `<button type="button" class="btn-icon" data-tipo-eliminar title="Eliminar" aria-label="Eliminar ${n}">${Icones.svg('trash', 14)}</button>`}</td></tr>`;
    }).join('')}</tbody></table></div>`;
    const semLinha = this.tipos().filter(t => !t.fixo && !t.id);
    const el = document.getElementById('cfgTiposAusDia');
    el.hidden = !semLinha.length;
    el.innerHTML = semLinha.length ? `<span>${semLinha.map(t => `<b>${escapeHtml(t.nome)}</b>`).join(', ')} ainda não ${semLinha.length === 1 ? 'aparece' : 'aparecem'} no Registo do Dia.</span><button type="button" class="btn btn-sm" data-tipo-dia>Usar também no Registo do Dia</button>` : '';
  },
  // A linha de tipos_trabalho deste tipo; se for um dos de origem e ainda não existir, cria-a.
  linhaDe(t) {
    const S = App.state.tiposTrabalho;
    let tt = t.id && S.find(x => x.id === t.id);
    if (!tt) {
      tt = Object.assign(App.novoTipoTrabalhoObj(t.nome), { cor: t.cor, criaAusencia: true, ordem: Math.max(-1, ...S.map(x => x.ordem || 0)) + 1 });
      S.push(tt);
    }
    return tt;
  },
  mudarTipo(nome, campo, valor) {
    const t = this.tipos().find(x => x.nome === nome);
    if (!t || t.fixo || !this.podeTipos()) return;
    if (campo === 'nome') {
      const erro = this.emUso(t) || t.padrao ? 'Este tipo não muda de nome.' : AusConfigLogica.erroNome(valor, [...this.tipos(), ...App.state.tiposTrabalho], t.id);
      if (erro) { App.toast(erro); this.redesenhar(); return; }
      valor = valor.trim();
    }
    this.linhaDe(t)[campo] = valor;
    this.gravar();
  },
  adicionarTipo(form) {
    const nome = form.nome.value.trim(), erro = AusConfigLogica.erroNome(nome, [...this.tipos(), ...App.state.tiposTrabalho]);
    if (erro) { App.toast(erro); return; }
    this.linhaDe({ id: null, nome, cor: form.cor.value });
    form.reset(); document.activeElement.blur();
    this.gravar();
    App.toast('Tipo de ausência adicionado.');
  },
  eliminarTipo(nome) {
    const t = this.tipos().find(x => x.nome === nome);
    if (!t || !t.id || t.padrao || this.emUso(t) || !this.podeTipos()) return;
    App.state.tiposTrabalho = App.state.tiposTrabalho.filter(x => x.id !== t.id);
    this.gravar();
  },
  ligar() {
    const raiz = document.getElementById('tab-cfgAusencias');
    if (!raiz) return;
    raiz.addEventListener('click', ev => {
      const b = ev.target.closest('button');
      if (!b) return;
      const d = b.dataset;
      if (d.ferAno) { this.ano = Number(d.ferAno); this.preparar = false; this.redesenhar(); }
      else if ('ferPreparar' in d) { this.preparar = true; this.redesenhar(); }
      else if ('ferCancelar' in d) { this.preparar = false; this.redesenhar(); }
      else if ('ferJuntar' in d) {
        const sim = new Set([...raiz.querySelectorAll('[data-fer-prop]:checked')].map(x => x.dataset.ferProp)), lista = AusConfigLogica.proposta(this.ano, App.state.feriados).filter(x => sim.has(x.data));
        if (!lista.length) { App.toast('Seleciona pelo menos um feriado.'); return; }
        this.preparar = false;
        this.juntarFeriados(lista);
        App.toast(`${lista.length === 1 ? '1 feriado adicionado' : lista.length + ' feriados adicionados'} em ${this.ano}.`);
      } else if ('ferEliminar' in d) {
        const id = b.closest('[data-fer-id]').dataset.ferId;
        App.state.feriados = App.state.feriados.filter(f => f.id !== id);
        this.gravar();
      } else if ('tipoEliminar' in d) this.eliminarTipo(b.closest('[data-tipo-aus]').dataset.tipoAus);
      else if ('tipoDia' in d) { this.tipos().filter(t => !t.fixo && !t.id).forEach(t => this.linhaDe(t)); this.gravar(); }
    });
    raiz.addEventListener('change', ev => {
      const i = ev.target, fer = i.closest('[data-fer-id]'), tipo = i.closest('[data-tipo-aus]');
      if (!i.dataset.campo) return;
      if (fer) { if (i.dataset.campo !== 'data') this.mudarFeriado(fer.dataset.ferId, i.dataset.campo, i.value); }
      else if (tipo) this.mudarTipo(tipo.dataset.tipoAus, i.dataset.campo, i.type === 'checkbox' ? i.checked : i.value);
    });
    raiz.addEventListener('focusout', ev => {
      const i = ev.target, fer = i.closest('[data-fer-id]');
      if (fer && i.dataset.campo === 'data') setTimeout(() => this.mudarDataFeriado(fer.dataset.ferId, i.value));
    });
    document.getElementById('formFeriado').addEventListener('submit', ev => { ev.preventDefault(); this.adicionarFeriado(ev.target); });
    document.getElementById('formTipoAus').addEventListener('submit', ev => { ev.preventDefault(); this.adicionarTipo(ev.target); });
  }
};
