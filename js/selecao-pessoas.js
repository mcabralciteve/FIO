// Seleção de pessoas: o mesmo módulo em toda a app, a partir da organização (departamento → área → pessoa).
// Regras em js/selecao-pessoas-logica.js (testadas); aqui só está o ecrã.
//
// Num formulário ou numa tabela, em vez de um <select> com toda a gente:
//   SelecaoPessoas.campo({ attrs: 'id="x"', fonte: 'ativas', valor: id, vazio: '— nenhum —', titulo: 'Escolher o líder' })
// Fica um campo escondido com o valor (lê-se por .value e avisa por "change", como um <select>) e um botão com o nome, que
// abre a escolha. Com "varias: true", o valor são os ids separados por vírgulas. Quem pode ser escolhido vem de FONTES e só se
// lê ao abrir. Para abrir a escolha sem campo: SelecaoPessoas.abrir({ … }).
//
// Num filtro de um ecrã, em que as pessoas possíveis dependem dos outros filtros: no HTML fica só <input type="hidden" id="x"> e
// o ecrã, ao desenhar-se, chama SelecaoPessoas.filtro(campo, { pessoas, valor, vazio: 'Todas' }).
//
// A guarda contra o preenchimento automático (App) corta os eventos feitos por código nos campos, menos nos escondidos: por
// isso o aviso "change" sai do campo escondido, e não de outro.
const SelecaoPessoas = {
  // Quem pode ser escolhido: (arg) → [{ id, nome, valor? }]. "valor" é o que o campo guarda, quando não é o id.
  FONTES: {
    ativas: () => App.recursosAtivos(),
    // Só quem tem conta na app (gestores de projeto).
    conta: () => App.state.utilizadores.filter(u => u.recursoId && !App.recursoInativo(App.state.recursos.find(r => r.id === u.recursoId))).map(u => ({ id: u.recursoId, nome: u.nome || u.email })),
    crm: () => Crm.responsaveis(),
    // Para filtros do Comercial, onde tem de dar para escolher também responsáveis antigos.
    contas: () => Crm.todosComConta(),
    ausencias: () => App.escopoAusenciasPermitido(),
    // Quem fica com o trabalho, ou com o cargo, de quem sai ("arg" = quem sai): o valor leva "p:", para se distinguir de "manter" e "remover".
    trabalho: deId => App.candidatosTrabalho(deId).map(r => ({ id: r.id, nome: r.nome, valor: 'p:' + r.id })),
    cargo: deId => App.candidatosCargo(deId).map(r => ({ id: r.id, nome: r.nome, valor: 'p:' + r.id })),
    // Horas ("arg" = registo): os registos guardam o nome da pessoa.
    registo: id => { const r = App.state.registos.find(x => String(x.id) === String(id)); return r ? App.pessoasParaReatribuir(r).map(x => ({ id: x.id, nome: x.nome, valor: x.nome })) : []; }
  },
  VALOR_E_NOME: ['registo', 'filtroNome'],

  // ---------- Campo ----------
  campo(o) {
    const extras = (o.vazio !== undefined ? [['', o.vazio]] : []).concat(o.extras || []), valor = String(o.valor == null ? '' : o.valor);
    const cfg = { fonte: o.fonte, arg: o.arg, extras, titulo: o.titulo || 'Escolher a pessoa', varias: !!o.varias, vazio: o.vazio || 'Escolher…' };
    return `<span class="sp-campo${o.varias ? ' sp-varias' : ''}"${o.estilo ? ` style="${o.estilo}"` : ''}><input type="hidden" ${o.attrs || ''} value="${escapeAttr(valor)}"${o.parado ? ' disabled' : ''}>` +
      `<span class="pessoas-escolhidas sp-chips">${o.varias ? this.chips(valor) : ''}</span>` +
      `<button type="button" class="sp-abrir" data-sp="${escapeAttr(JSON.stringify(cfg))}" aria-haspopup="dialog">${this.rotuloBotao(cfg, valor)}</button></span>`;
  },
  // ---------- Filtro de um ecrã ----------
  // o: { pessoas, valor, vazio (rótulo de "todas"; sem ele não se oferece), dica (o que se lê sem escolha), nomes (o valor é o nome) }
  // Atualiza o campo com o que o ecrã manda e devolve o valor em vigor: '' se a pessoa já não está entre as possíveis.
  _filtros: new WeakMap(),
  filtro(campo, o) {
    if (!campo.closest('.sp-campo')) {
      const caixa = document.createElement('span');
      caixa.className = 'sp-campo sp-filtro';
      campo.replaceWith(caixa);
      caixa.append(campo);
      caixa.insertAdjacentHTML('beforeend', '<button type="button" class="sp-abrir" aria-haspopup="dialog"></button>');
    }
    const pessoas = o.nomes ? o.pessoas.map(r => ({ id: r.id, nome: r.nome, valor: r.nome })) : o.pessoas;
    this._filtros.set(campo, pessoas);
    const cfg = { fonte: o.nomes ? 'filtroNome' : 'filtro', extras: o.vazio === undefined ? [] : [['', o.vazio]], titulo: 'Escolher a pessoa', vazio: o.vazio || o.dica || 'Escolher…' };
    campo.closest('.sp-campo').querySelector('.sp-abrir').dataset.sp = JSON.stringify(cfg);
    this.definir(campo, pessoas.some(p => (o.nomes ? p.valor : p.id) === o.valor) ? o.valor : '');
    return campo.value;
  },

  rotuloBotao(cfg, valor) {
    const t = cfg.varias ? 'Escolher pessoas' : this.rotulo(cfg, valor);
    return `<span class="${!cfg.varias && valor === '' ? 'sp-vazio' : ''}">${escapeHtml(t)}</span>${Icones.svg('chevron-down', 14)}`;
  },
  rotulo(cfg, valor) {
    const extra = cfg.extras.find(e => e[0] === valor);
    if (extra) return extra[1];
    if (valor === '') return cfg.vazio;
    return this.VALOR_E_NOME.includes(cfg.fonte) ? valor : this.nome(valor.replace(/^p:/, ''));
  },
  nome(id) {
    const r = App.state.recursos.find(x => x.id === id), u = r ? null : App.state.utilizadores.find(x => x.recursoId === id);
    return r ? r.nome + (App.recursoInativo(r) ? ' (inativa)' : '') : (u && (u.nome || u.email)) || 'Pessoa desconhecida';
  },
  ids(valor) { return String(valor || '').split(',').filter(Boolean); },
  chips(valor) {
    return this.ids(valor).map(id => `<span class="chip chip-pessoa">${escapeHtml(this.nome(id))}<button type="button" data-sp-tirar="${escapeAttr(id)}" title="Retirar" aria-label="Retirar ${escapeAttr(this.nome(id))}">${Icones.svg('x', 14)}</button></span>`).join('');
  },
  // Muda o valor por código, sem avisar (como escrever em .value de um <select>, que também não dispara "change").
  definir(campo, valor) {
    campo.value = valor;
    const caixa = campo.closest('.sp-campo'), b = caixa.querySelector('[data-sp]'), cfg = JSON.parse(b.dataset.sp);
    if (cfg.varias) caixa.querySelector('.sp-chips').innerHTML = this.chips(valor);
    b.innerHTML = this.rotuloBotao(cfg, valor);
  },
  // A pessoa mudou a escolha: atualiza o campo e avisa quem o ouve.
  mudar(campo, valor) {
    if (campo.value === valor) return;
    this.definir(campo, valor);
    if (!this._filtros.has(campo)) this.marcarPorGuardar(campo);   // filtrar não é uma alteração por guardar
    campo.dispatchEvent(new Event('change', { bubbles: true }));
  },
  // O aviso "alterações por guardar" só conta eventos feitos pela pessoa; esta escolha também é dela.
  marcarPorGuardar(campo) {
    for (let n = campo.parentElement; n && n !== document.body; n = n.parentElement) {
      const barra = n.querySelector(':scope > .barra-guardar');
      if (barra) { barra.classList.add('form-alterado'); break; }
    }
    if (App.els.modalCorpo.contains(campo)) App._modalSujo = true;
    const janela = campo.closest('.modal-por-cima'), resumo = campo.closest('[data-aba-painel="resumo"]');
    if (janela) janela.dataset.sujo = '1';
    const aba = resumo && resumo.parentElement.querySelector('[data-aba-btn="resumo"]');
    if (aba) { aba.classList.add('tem-alt'); aba.title = 'Há alterações por guardar'; }
  },
  ligar() {
    document.addEventListener('click', ev => {
      const tirar = ev.target.closest && ev.target.closest('[data-sp-tirar]'), abrir = ev.target.closest && ev.target.closest('[data-sp]');
      if (!tirar && !abrir) return;
      const campo = (tirar || abrir).closest('.sp-campo').querySelector('input[type=hidden]');
      if (campo.disabled) return;
      if (tirar) { this.mudar(campo, this.ids(campo.value).filter(id => id !== tirar.dataset.spTirar).join(',')); return; }
      const cfg = JSON.parse(abrir.dataset.sp);
      this.abrir({
        titulo: cfg.titulo, extras: cfg.extras, varias: cfg.varias, pessoas: this._filtros.get(campo) || this.FONTES[cfg.fonte](cfg.arg),
        escolhidos: cfg.varias ? this.ids(campo.value) : [campo.value],
        aoEscolher: v => this.mudar(campo, cfg.varias ? v.join(',') : v)
      });
    });
  },

  // ---------- Janela de escolha ----------
  // o: { titulo, pessoas: [{ id, nome, valor? }], escolhidos: [valores], varias, extras: [[valor, rótulo]], nota, etiqueta(pessoa) → texto,
  //      aoEscolher(valor) ou, com "varias", aoEscolher([valores]) }
  janela: null,
  abrir(o) {
    this.fechar();
    const L = SelecaoPessoasLogica, S = App.state, eu = (App.perfilAtual() || {}).recursoId, foco = document.activeElement;
    const pessoas = L.preparar(o.pessoas, S, r => PessoasLogica.departamentosDaPessoa(r, S)).map(p => Object.assign(p, { valor: p.valor === undefined ? p.id : p.valor }));
    const inicio = L.inicio(pessoas, S), filtro = { texto: '', departamentoId: '', areaId: '' };
    let escolhidos = (o.escolhidos || []).slice();
    const fundo = document.createElement('div');
    fundo.className = 'modal-backdrop aberto modal-por-cima sp-janela';
    fundo.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${escapeAttr(o.titulo)}">
      <div class="modal-header"><span>${escapeHtml(o.titulo)}</span><button type="button" class="btn-icon" data-sp-fechar aria-label="Fechar">${Icones.svg('x', 14)}</button></div>
      <div class="modal-body">
        <label>Procurar <input type="search" data-sp-f="texto" placeholder="Nome, área ou departamento (2 letras ou mais)" autocomplete="off"></label>
        <div class="row-2"><label>Departamento <select data-sp-f="departamentoId"></select></label><label>Área <select data-sp-f="areaId"></select></label></div>
        <div class="crm-escolha-lista" data-sp-lista></div>
        ${o.nota ? `<p class="hint">${escapeHtml(o.nota)}</p>` : ''}
        ${o.varias ? '<div class="sp-rodape"><span class="hint" data-sp-conta></span><button type="button" class="btn btn-primary" data-sp-concluir>Concluir</button></div>' : ''}
      </div></div>`;
    const q = s => fundo.querySelector(s), lista = q('[data-sp-lista]');
    const item = (atributo, titulo, sub, direita, ativo) => `<button type="button" class="crm-escolha-item${ativo ? ' ativo' : ''}" ${atributo}${ativo ? ' aria-current="true"' : ''}><span><b>${escapeHtml(titulo)}</b>${sub}</span>${direita}</button>`;
    const nota = t => `<div class="sugestoes-nota">${escapeHtml(t)}</div>`;
    const opcoes = (sel, itens, valor, todos) => {
      sel.innerHTML = `<option value="">${todos}</option>` + itens.map(i => `<option value="${escapeAttr(i.id)}">${escapeHtml(i.nome)}</option>`).join('');
      sel.value = valor;
    };
    const desenhar = () => {
      const r = L.mostrar(pessoas, S, filtro);
      let html = !o.varias && !filtro.texto && filtro.departamentoId === inicio.departamentoId && filtro.areaId === inicio.areaId ? (o.extras || []).map(([v, t]) => item(`data-sp-valor="${escapeAttr(v)}"`, t, '', '', escolhidos.includes(v))).join('') : '';
      if (r.tipo === 'pessoas') {
        html += r.itens.map(p => {
          const sim = escolhidos.includes(p.valor), aviso = !sim && o.etiqueta ? o.etiqueta(p) : '';
          return item(`data-sp-valor="${escapeAttr(p.valor)}"${o.varias ? ` aria-pressed="${sim}"` : ''}`, p.nome,
            `${p.id === eu ? ' <span class="nota">(eu)</span>' : ''}${p.onde ? `<br><small>${escapeHtml(p.onde)}</small>` : ''}`,
            aviso ? `<small class="crm-escolha-aviso">${escapeHtml(aviso)}</small>` : o.varias ? `<small>${sim ? '✓ escolhida' : 'Juntar'}</small>` : '', sim);
        }).join('');
        if (!r.itens.length) html += nota(pessoas.length ? 'Ninguém com esta pesquisa.' : 'Não há pessoas para escolher.');
        if (r.mais) html += nota(`Mais ${r.mais}: escreve o nome${filtro.areaId ? '' : ' ou escolhe a área'}.`);
      } else html += r.itens.map(i => item(`data-sp-${r.tipo === 'areas' ? 'area' : 'dep'}="${escapeAttr(i.id)}"`, i.nome, '', `<small>${i.n} ${i.n === 1 ? 'pessoa' : 'pessoas'} ›</small>`, false)).join('');
      lista.innerHTML = html;
      if (o.varias) q('[data-sp-conta]').textContent = escolhidos.length === 1 ? '1 pessoa escolhida' : `${escolhidos.length} pessoas escolhidas`;
    };
    const filtrar = (k, v) => {
      filtro[k] = v;
      if (k === 'departamentoId') filtro.areaId = '';
      const areas = L.areas(pessoas, S, filtro.departamentoId);
      opcoes(q('[data-sp-f="departamentoId"]'), L.departamentos(pessoas, S), filtro.departamentoId, 'Todos');
      opcoes(q('[data-sp-f="areaId"]'), areas, filtro.areaId, 'Todas');
      q('[data-sp-f="areaId"]').disabled = !filtro.departamentoId;
      desenhar();
      lista.scrollTop = 0;
    };
    const escolher = v => {
      if (!o.varias) { this.fechar(); o.aoEscolher(v); return; }
      escolhidos = L.alternar(escolhidos, v);
      desenhar();
      const b = lista.querySelector(`[data-sp-valor="${CSS.escape(v)}"]`);   // a lista foi redesenhada: o cursor fica onde estava
      if (b) b.focus({ preventScroll: true });
    };
    // Procurar e filtrar não são alterações por guardar, e os atalhos daqui não passam para a janela de baixo.
    ['input', 'change'].forEach(t => fundo.addEventListener(t, ev => {
      ev.stopPropagation();
      const k = ev.target.dataset.spF;
      if (k === 'texto' ? t === 'input' : k && t === 'change') { if (k === 'texto') { filtro.texto = ev.target.value; desenhar(); lista.scrollTop = 0; } else filtrar(k, ev.target.value); }
    }));
    fundo.addEventListener('keydown', ev => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); this.fechar(); }
      else if ((ev.ctrlKey || ev.metaKey) && String(ev.key).toLowerCase() === 's') { ev.preventDefault(); ev.stopPropagation(); }
      else if (ev.key === 'Enter' && ev.target.dataset.spF === 'texto') {
        ev.preventDefault();
        const l = lista.querySelectorAll('[data-sp-valor]');
        if (filtro.texto && l.length === 1) escolher(l[0].dataset.spValor);
      }
    });
    let premidoNoFundo = false;
    fundo.addEventListener('pointerdown', ev => { premidoNoFundo = ev.target === fundo; });
    fundo.addEventListener('click', ev => {
      ev.stopPropagation();
      const b = ev.target.closest('button'), d = b ? b.dataset : {};
      if (d.spValor !== undefined) escolher(d.spValor);
      else if (d.spDep !== undefined) { filtrar('departamentoId', d.spDep); this._focarLista(lista); }
      else if (d.spArea !== undefined) { filtrar('areaId', d.spArea); this._focarLista(lista); }
      else if (d.spConcluir !== undefined) { this.fechar(); o.aoEscolher(escolhidos); }
      else if (d.spFechar !== undefined || (ev.target === fundo && premidoNoFundo)) this.fechar();
    });
    document.body.appendChild(fundo);
    this.janela = { fundo, foco };
    filtrar('departamentoId', inicio.departamentoId);
    if (inicio.areaId) filtrar('areaId', inicio.areaId);
    q('[data-sp-f="texto"]').focus();
  },
  _focarLista(lista) { const b = lista.querySelector('button'); if (b) b.focus({ preventScroll: true }); },
  fechar() {
    if (!this.janela) return;
    const { fundo, foco } = this.janela;
    this.janela = null;
    fundo.remove();
    if (foco && foco.isConnected) foco.focus({ preventScroll: true });
  }
};
SelecaoPessoas.ligar();
