// Reportar erros, sugestões e dúvidas: o botão do topo, "Os meus reportes" e o quadro de quem os trata (Configurações → Reportes).
// Regras em js/reportes-logica.js; tabelas e permissões em supabase/reportes.sql. Sem esse SQL o botão não aparece.
const Reportes = {
  ativo: false, trato: false, reservado: false, lista: [],
  erros: [],                   // últimos erros técnicos deste browser (só em memória, só seguem se a pessoa reportar)
  rascunho: null,              // o que se escreveu e não se enviou: fechar a janela não o perde
  fundo: null, sel: null, filtro: '', todosFechados: false, _imagens: {}, _seq: 0,
  abertos: new Set(),          // em "Os meus reportes", os que estão abertos

  // ---------- Recolha dos erros técnicos ----------
  registarErro(texto) { this.erros = ReportesLogica.juntarErro(this.erros, texto, new Date().toTimeString().slice(0, 5)); },
  registarAviso(msg) { if (ReportesLogica.avisoDeErro(msg)) this.registarErro('Aviso: ' + msg); },
  descreverErro(e) {
    if (!e || typeof e !== 'object') return String(e === undefined ? '' : e);
    const onde = String(e.stack || '').match(/js\/[\w/.-]+\.js(?=[?:])[^:\s]*:\d+/);
    return `${e.message || e.code || 'erro sem mensagem'}${onde ? ` (${onde[0].replace(/\?[^:]*/, '')})` : ''}`;
  },
  escutarErros() {
    window.addEventListener('error', ev => { if (ev.message) this.registarErro(ev.error ? this.descreverErro(ev.error) : ev.message); });
    window.addEventListener('unhandledrejection', ev => this.registarErro(this.descreverErro(ev.reason)));
    const original = console.error;
    console.error = (...a) => { try { this.registarErro(a.map(x => this.descreverErro(x)).join(' ')); } catch (e) { /* a recolha nunca estraga o resto */ } original.apply(console, a); };
  },

  // ---------- Dados ----------
  eu() { return (App.perfilAtual() || {}).recursoId || null; },
  async carregar() {
    const vez = ++this._seq;
    try {
      const [a, l] = await Promise.all([supabaseClient.rpc('reportes_acesso'), supabaseClient.from('reportes').select('*').order('criado_em', { ascending: false }).limit(1000)]);
      if (a.error || l.error) throw a.error || l.error;
      if (vez !== this._seq || !App.sessaoAtiva) return;   // houve outra leitura ou a sessão acabou entretanto
      this.ativo = true; this.trato = !!a.data.trato; this.reservado = !!a.data.reservado; this.lista = l.data || [];
    } catch (err) {
      if (vez !== this._seq) return;
      console.warn('Reportar indisponível:', err.message);   // sem o SQL, ou sem rede: fica o que já estava
    }
    this.atualizarUI();
  },
  aoMudar() { clearTimeout(this._espera); this._espera = setTimeout(() => { if (App.sessaoAtiva) this.carregar(); }, 1500); },
  limpar() {
    this._seq++; clearTimeout(this._espera);
    Object.assign(this, { ativo: false, trato: false, reservado: false, lista: [], erros: [], rascunho: null, sel: null, filtro: '', todosFechados: false, _imagens: {}, abertos: new Set() });
    this._arrastado = null;
    this.fechar();
    ['repQuadro', 'repDetalhe'].forEach(id => { const el = document.getElementById(id); if (el) el.innerHTML = ''; });
    this.atualizarUI();
  },
  atualizarUI() {
    const b = document.getElementById('btnReportar');
    if (b) b.hidden = !this.ativo;
    this.desenharAviso();
    if (!App.els) return;
    App.aplicarPermissoesUI(); App.renderNotificacoes();
    if (App.abaAtiva === 'cfgReportes') this.renderQuadro();
    if (this.fundo && this.aba === 'meus') this.desenharJanela();
  },
  // O número junto ao botão: respostas por ver e, para quem trata, reportes novos.
  desenharAviso() {
    const el = document.getElementById('repAviso'), b = document.getElementById('btnReportar'), a = ReportesLogica.aviso(this.respostas(), this.novos());
    if (!el || !b) return;
    el.hidden = !a.n; el.textContent = a.n > 99 ? '99+' : String(a.n);
    b.title = a.texto || 'Reportar um erro, uma sugestão ou uma dúvida';
    b.setAttribute('aria-label', a.texto ? `Reportar: ${a.texto}` : 'Reportar');
  },
  async rpc(nome, args) { const { data, error } = await supabaseClient.rpc(nome, args); if (error) throw error; return data; },
  async imagem(id) {
    if (this._imagens[id]) return this._imagens[id];
    const { data, error } = await supabaseClient.from('reportes_imagens').select('imagem').eq('reporte_id', id).maybeSingle();
    if (error) throw error;
    // Só imagens embebidas: o que vem da base nunca aponta para outro sítio.
    return (this._imagens[id] = data && /^data:image\/(jpeg|png|webp);base64,/.test(data.imagem) ? data.imagem : '');
  },

  // Põe a imagem no lugar dela, se ainda lá estiver quando chegar.
  async mostrarImagem(raiz, id) {
    const lugar = () => raiz.querySelector(`[data-rep-img="${CSS.escape(id)}"]`);
    try {
      const src = await this.imagem(id), el = lugar();
      if (el) el.innerHTML = src ? `<img src="${src}" alt="Imagem do ecrã enviada no reporte">` : 'A imagem já não existe.';
    } catch (e) { const el = lugar(); if (el) el.textContent = 'Não consegui carregar a imagem.'; }
  },

  // ---------- Contexto que segue com o reporte ----------
  ecraAtual() {
    const g = document.querySelector('.grupo-btn.active'), t = [...document.querySelectorAll('#tabsNav .tab-btn')].find(b => b.dataset.tab === App.abaAtiva);
    return [g && g.title, t && t.textContent.trim()].filter(Boolean).join(', ') || 'Início';
  },
  contexto() {
    const v = document.querySelector('.app-versao');
    return { versao: (v && v.textContent) || App.versaoApp(), browser: ReportesLogica.browser(navigator.userAgent), janela: `${window.innerWidth} × ${window.innerHeight}`, erros: this.erros.slice() };
  },

  // ---------- Janela: reportar e os meus ----------
  aba: 'novo', destacados: new Set(),
  abrir(aba) {
    if (!this.ativo) return;
    this.fechar();
    this.aba = aba || 'novo'; this.destacados = new Set();
    this.rascunho = this.rascunho || { tipo: 'erro', texto: '', gravidade: 'incomodo', imagem: null };
    this._foco = document.activeElement;
    this._ecra = this.ecraAtual(); this._contexto = this.contexto();
    const f = this.fundo = document.createElement('div');
    f.className = 'modal-backdrop aberto modal-por-cima rep-janela';   // por cima do que estiver aberto, que fica como estava
    f.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Reportar">
      <div class="modal-header"><span>Reportar</span><button type="button" class="btn-icon" data-rep-fechar aria-label="Fechar">${Icones.svg('x', 14)}</button></div>
      <div class="modal-body"><div class="crm-abas" role="tablist"><button type="button" class="crm-aba-btn" role="tab" data-rep-aba="novo">Novo</button><button type="button" class="crm-aba-btn" role="tab" data-rep-aba="meus">Os meus reportes</button></div><div data-rep-corpo></div></div></div>`;
    document.body.appendChild(f);
    f.addEventListener('click', ev => this.aoClicar(ev));
    f.addEventListener('input', ev => { if (ev.target.dataset.repCampo) this.rascunho[ev.target.dataset.repCampo] = ev.target.value; });
    f.addEventListener('change', ev => { if (ev.target.type === 'file') this.juntarImagem(ev.target.files[0]); });
    f.addEventListener('paste', ev => {
      const it = this.aba === 'novo' && [...(ev.clipboardData ? ev.clipboardData.items : [])].find(i => i.type.startsWith('image/'));
      if (it) { ev.preventDefault(); this.juntarImagem(it.getAsFile()); }
    });
    f.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.stopPropagation(); this.fechar(); } });
    this.desenharJanela();
  },
  fechar() {
    if (!this.fundo) return;
    this.fundo.remove(); this.fundo = null;
    if (this._foco && this._foco.isConnected) this._foco.focus({ preventScroll: true });
  },
  desenharJanela() {
    const f = this.fundo, L = ReportesLogica;
    if (!f) return;
    f.querySelectorAll('[data-rep-aba]').forEach(b => { const s = b.dataset.repAba === this.aba; b.classList.toggle('ativo', s); b.setAttribute('aria-selected', String(s)); });
    const corpo = f.querySelector('[data-rep-corpo]');
    if (this.aba === 'meus') {
      const l = L.meus(this.lista, this.eu());
      // Só para ler: depois de enviado, um reporte já não se altera.
      l.forEach(r => { if (L.novidade(r)) this.destacados.add(r.id); });
      corpo.innerHTML = l.length ? '<p class="pagina-sub" style="margin-top:0;">Carrega num reporte para veres o que enviaste. Depois de enviado, já não se altera.</p>' + l.map(r => {
        const aberto = this.abertos.has(r.id);
        return `<div class="rep-meu"><button type="button" class="rep-meu-abrir" data-rep-ver="${escapeAttr(r.id)}" aria-expanded="${aberto}"><span class="rep-meu-topo"><span>${this.etiqueta(r)}</span>${this.destacados.has(r.id) ? '<span class="rep-nova">Novidade</span>' : ''}<span class="chip">${escapeHtml(L.nomeEstado(r.estado))}</span></span>
          <span class="rep-texto${aberto ? '' : ' rep-resumo'}">${escapeHtml(r.texto)}</span></button>
          ${r.resposta ? `<div class="rep-resposta"><b>Resposta</b><br>${escapeHtml(r.resposta)}</div>` : ''}
          ${aberto ? `<dl>${r.gravidade ? `<dt>Continuar a trabalhar?</dt><dd>${escapeHtml(L.nomeGravidade(r.gravidade))}</dd>` : ''}${this.linhasTecnicas(r)}</dl>${r.tem_imagem ? `<div class="hint" data-rep-img="${escapeAttr(r.id)}">A carregar a imagem…</div>` : ''}` : ''}</div>`;
      }).join('') : '<p class="pagina-sub">Ainda não enviaste nenhum reporte.</p>';
      l.filter(r => r.tem_imagem && this.abertos.has(r.id)).forEach(r => this.mostrarImagem(corpo, r.id));
      if (L.novidades(this.lista, this.eu())) this.marcarVistos();
      return;
    }
    const d = this.rascunho, c = this._contexto, t = L.tipo(d.tipo);
    const novos = this.novos();
    corpo.innerHTML = `${novos ? `<div class="rep-por-ver"><span>${escapeHtml(L.aviso(0, novos).texto)}</span><button type="button" class="btn btn-sm" data-rep-quadro>Abrir o quadro</button></div>` : ''}<div class="rep-tipos" role="group" aria-label="Tipo">${L.TIPOS.map(x => `<button type="button" data-rep-tipo="${x.id}" aria-pressed="${x.id === d.tipo}"><b class="rep-${x.id}">${x.nome}</b><small>${x.nota}</small></button>`).join('')}</div>
      <label>${t.pergunta}<textarea rows="4" maxlength="4000" data-rep-campo="texto">${escapeHtml(d.texto)}</textarea></label>
      ${d.tipo === 'erro' ? `<label>Consegues continuar a trabalhar?<select data-rep-campo="gravidade">${L.GRAVIDADES.map(([v, n]) => `<option value="${v}"${v === d.gravidade ? ' selected' : ''}>${n}</option>`).join('')}</select></label>` : ''}
      <div class="rep-imagem">${d.imagem ? `<img src="${escapeAttr(d.imagem)}" alt="Imagem a enviar"><button type="button" class="btn btn-sm" data-rep-sem-imagem>Retirar imagem</button>`
        : '<span><b>Imagem do ecrã (opcional)</b><br>Cola com Ctrl+V ou escolhe um ficheiro. Tapa dados de clientes que não sejam precisos.</span><label class="btn btn-sm">Escolher ficheiro<input type="file" accept="image/*"></label>'}</div>
      <details class="rep-tecnico"><summary>O que vai junto automaticamente</summary><dl>${this.linhasTecnicas({ ecra: this._ecra, contexto: c })}</dl><p class="hint">Nunca vai o que está escrito nos campos da app.</p></details>
      <div class="barra-guardar sem-estado"><button type="button" class="btn btn-primary" data-rep-enviar>Enviar</button></div>`;
    corpo.querySelector('textarea').focus({ preventScroll: true });
  },
  etiqueta(r) { return `<b class="rep-${escapeAttr(r.tipo)}">${ReportesLogica.tipo(r.tipo).nome} n.º ${Number(r.numero)}</b> <span class="rep-data">${DateUtil.formatShort(new Date(r.criado_em))}</span>`; },
  linhasTecnicas(r) {
    const c = r.contexto || {}, erros = Array.isArray(c.erros) ? c.erros : [];
    return [['Ecrã', r.ecra], ['Versão do FIO', c.versao], ['Browser', [c.browser, c.janela].filter(Boolean).join(', ')]].filter(x => x[1]).map(([a, b]) => `<dt>${a}</dt><dd>${escapeHtml(b)}</dd>`).join('')
      + `<dt>Últimos erros</dt><dd>${erros.length ? erros.map(e => `${escapeHtml(e.quando)} ${escapeHtml(e.texto)}`).join('<br>') : 'nenhum'}</dd>`;
  },
  aoClicar(ev) {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-rep-fechar')) this.fechar();
    else if (b.dataset.repAba) { this.aba = b.dataset.repAba; this.desenharJanela(); }
    else if (b.dataset.repVer) {
      const id = b.dataset.repVer;
      if (!this.abertos.delete(id)) this.abertos.add(id);
      this.desenharJanela();
      const novo = this.fundo.querySelector(`[data-rep-ver="${CSS.escape(id)}"]`);   // a lista foi redesenhada: o cursor fica onde estava
      if (novo) novo.focus({ preventScroll: true });
    } else if (b.hasAttribute('data-rep-quadro')) { this.fechar(); App.irParaAba('cfgReportes'); }
    else if (b.dataset.repTipo) { this.rascunho.tipo = b.dataset.repTipo; this.desenharJanela(); }
    else if (b.hasAttribute('data-rep-sem-imagem')) { this.rascunho.imagem = null; this.desenharJanela(); }
    else if (b.hasAttribute('data-rep-enviar')) this.enviar(b);
  },
  async juntarImagem(ficheiro) {
    const d = this.rascunho;
    if (!ficheiro || !d) return;
    try { d.imagem = await this.reduzir(ficheiro); } catch (e) { App.toast('Essa imagem não abre. Experimenta outra.'); return; }
    if (this.fundo && this.aba === 'novo' && this.rascunho === d) this.desenharJanela();
  },
  // JPEG até 1600 px e ~600 KB: lê-se bem e não pesa na base.
  async reduzir(ficheiro) {
    const img = await createImageBitmap(ficheiro);
    for (const [lado, q] of [[1600, 0.85], [1600, 0.65], [1200, 0.6], [900, 0.5]]) {
      const e = Math.min(1, lado / Math.max(img.width, img.height)), t = document.createElement('canvas');
      t.width = Math.max(1, Math.round(img.width * e)); t.height = Math.max(1, Math.round(img.height * e));
      const c = t.getContext('2d');
      c.fillStyle = '#fff'; c.fillRect(0, 0, t.width, t.height); c.drawImage(img, 0, 0, t.width, t.height);
      const url = t.toDataURL('image/jpeg', q);
      if (url.length <= 800000) return url;
    }
    throw new Error('imagem demasiado grande');
  },
  async enviar(botao) {
    const d = this.rascunho, falta = ReportesLogica.falta(d);
    if (falta) { App.toast(falta); this.fundo.querySelector('textarea').focus(); return; }
    botao.disabled = true; botao.textContent = 'A enviar…';
    try {
      const n = await this.rpc('reporte_criar', { p_tipo: d.tipo, p_texto: d.texto, p_gravidade: d.tipo === 'erro' ? d.gravidade : '', p_ecra: this._ecra, p_contexto: this._contexto, p_imagem: d.imagem });
      if (this.rascunho === d) this.rascunho = null;
      this.fechar();
      App.toast(`Reporte n.º ${n} enviado. Quando houver resposta, aparece um número no botão Reportar.`);
      this.carregar();
    } catch (err) {
      App.toast('Não consegui enviar: ' + err.message);
      botao.disabled = false; botao.textContent = 'Enviar';
    }
  },
  async marcarVistos() {
    try { await this.rpc('reportes_marcar_vistos'); } catch (e) { return; }
    const agora = new Date(Date.now() + 1000).toISOString(), eu = this.eu();
    this.lista.forEach(r => { if (r.autor_id === eu && r.tratado_em) r.visto_em = agora; });
    this.desenharAviso(); App.renderNotificacoes();
  },

  // ---------- Avisos (botão Reportar e sino ----------
  novos() { return this.trato ? ReportesLogica.porTratar(this.lista) : 0; },
  respostas() { return this.ativo ? ReportesLogica.novidades(this.lista, this.eu()) : 0; },

  // ---------- Quadro de quem trata ----------
  aoAbrir() { this.renderQuadro(); this.carregar(); },
  autor(r) { const p = App.state.recursos.find(x => x.id === r.autor_id); return p ? p.nome : r.autor_nome; },
  renderQuadro() {
    const el = document.getElementById('repQuadro'), L = ReportesLogica;
    if (!el || !this.trato || this._arrastado) return;   // a meio de um arrasto não se redesenha (o dragend trata disso)
    const botao = document.getElementById('repReservar');
    botao.textContent = this.reservado ? 'Deixar todos os Administradores ver' : 'Só eu trato dos reportes';
    document.getElementById('repQuem').textContent = this.reservado ? 'Só tu vês este quadro.' : 'Todos os Administradores veem este quadro.';
    el.innerHTML = L.colunas(this.lista, { tipo: this.filtro, todosFechados: this.todosFechados }).map(c => `<div class="crm-coluna" data-rep-estado="${c.id}"><div class="crm-coluna-head"><b>${c.nome}</b><span>${c.n}</span></div><div class="crm-coluna-corpo">
      ${c.itens.map(r => `<div role="button" tabindex="0" draggable="true" class="rep-cartao${r.id === this.sel ? ' ativo' : ''}" data-rep-id="${escapeAttr(r.id)}" aria-pressed="${r.id === this.sel}">${this.etiqueta(r)}<span class="rep-resumo">${escapeHtml(r.texto)}</span><small>${escapeHtml(r.ecra)}${r.gravidade === 'parado' ? ' · <b class="rep-erro">parado</b>' : ''}</small></div>`).join('') || '<div class="crm-coluna-vazia">Sem reportes</div>'}
      ${c.escondidos ? `<button type="button" class="btn btn-sm" data-rep-fechados>Ver mais ${c.escondidos}</button>` : ''}</div></div>`).join('');
    // Uma atualização vinda de fora não apaga a resposta que se está a escrever.
    const det = document.getElementById('repDetalhe');
    if (!det.querySelector('.form-alterado') || det.dataset.id !== this.sel) this.renderDetalhe();
  },
  renderDetalhe() {
    const el = document.getElementById('repDetalhe'), L = ReportesLogica, r = this.lista.find(x => x.id === this.sel);
    el.hidden = !r; el.dataset.id = r ? r.id : '';
    if (!r) { el.innerHTML = ''; return; }
    el.innerHTML = `<div><div>${this.etiqueta(r)}</div><div class="rep-texto">${escapeHtml(r.texto)}</div>
        <dl><dt>Quem</dt><dd>${escapeHtml(this.autor(r))}</dd>${r.gravidade ? `<dt>Continua a trabalhar?</dt><dd>${escapeHtml(L.nomeGravidade(r.gravidade))}</dd>` : ''}${this.linhasTecnicas(r)}</dl>
        ${r.tem_imagem ? `<div data-rep-img="${escapeAttr(r.id)}" class="hint">A carregar a imagem…</div>` : ''}
        <button type="button" class="btn" data-rep-copiar>Copiar para o Claude</button><p class="hint">Copia o texto e os dados técnicos, sem o nome da pessoa. Confirma que o texto não traz dados de clientes.</p></div>
      <div class="rep-form"><label>Estado<select id="repEstado">${L.ESTADOS.map(([v, n]) => `<option value="${v}"${v === r.estado ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
        <label>Resposta a quem reportou<textarea id="repResposta" rows="5" maxlength="4000">${escapeHtml(r.resposta)}</textarea></label>
        <div class="barra-guardar"><button type="button" class="btn btn-primary" data-rep-guardar data-guardar>Guardar e avisar</button></div></div>`;
    if (r.tem_imagem) this.mostrarImagem(el, r.id);
  },
  escolher(id) {
    const det = document.getElementById('repDetalhe');
    if (id === this.sel) return;
    if (det.querySelector('.form-alterado') && !confirm('Tens uma resposta por guardar neste reporte. Perder o que escreveste?')) return;
    this.sel = id; this.renderQuadro();
    det.scrollIntoView({ block: 'nearest' });
  },
  async guardar(botao) {
    const r = this.lista.find(x => x.id === this.sel);
    if (!r) return;
    const estado = document.getElementById('repEstado').value, resposta = document.getElementById('repResposta').value.trim();
    if (estado === r.estado && resposta === r.resposta) { App.toast('Não há nada para guardar.'); return; }
    botao.disabled = true;
    try {
      await this.rpc('reporte_tratar', { p_id: r.id, p_estado: estado, p_resposta: resposta });
      Object.assign(r, { estado, resposta, tratado_em: new Date().toISOString() });
      if (this.sel === r.id) App.formGuardado(document.getElementById('repDetalhe'));
      App.toast('Guardado. A pessoa vê o aviso no botão Reportar.');
      await this.carregar();
    } catch (err) { App.toast('Não consegui guardar: ' + err.message); }
    finally { botao.disabled = false; }
  },
  // Largar um cartão noutra coluna muda-lhe o estado; a resposta fica como está (mesmo a que se está a escrever).
  async mover(id, estado) {
    const r = this.lista.find(x => x.id === id);
    if (!r || !ReportesLogica.podeMover(r, estado)) return;
    const antes = { estado: r.estado, tratado_em: r.tratado_em };
    const aplicar = v => {
      Object.assign(r, v);
      const campo = this.sel === id && document.getElementById('repEstado');
      if (campo) campo.value = r.estado;
      this.renderQuadro(); this.desenharAviso(); App.renderNotificacoes();
    };
    aplicar({ estado, tratado_em: new Date().toISOString() });
    try {
      await this.rpc('reporte_tratar', { p_id: id, p_estado: estado, p_resposta: r.resposta });
      App.toast(`Reporte n.º ${r.numero}: ${ReportesLogica.nomeEstado(estado)}.`);
    } catch (err) { aplicar(antes); App.toast('Não consegui mudar o estado: ' + err.message); }
  },
  ligarArrasto(el) {
    const limpar = () => el.querySelectorAll('.crm-coluna-alvo').forEach(c => c.classList.remove('crm-coluna-alvo'));
    const colunaDe = ev => (this._arrastado ? ev.target.closest('[data-rep-estado]') : null);
    el.addEventListener('dragstart', ev => {
      const c = ev.target.closest('[data-rep-id]');
      if (!c) return;
      this._arrastado = c.dataset.repId;
      ev.dataTransfer.setData('text/plain', this._arrastado); ev.dataTransfer.effectAllowed = 'move';
      c.classList.add('a-arrastar');
    });
    el.addEventListener('dragover', ev => {
      const col = colunaDe(ev);
      if (!col) return;
      ev.preventDefault();
      if (!col.classList.contains('crm-coluna-alvo')) { limpar(); col.classList.add('crm-coluna-alvo'); }
    });
    el.addEventListener('drop', ev => {
      const col = colunaDe(ev), id = this._arrastado;
      if (!col) return;
      ev.preventDefault(); this._arrastado = null; limpar();
      this.mover(id, col.dataset.repEstado);
    });
    // Também quando se larga fora do quadro: aí nada muda, e desenha-se o que tenha chegado entretanto.
    el.addEventListener('dragend', () => { this._arrastado = null; limpar(); this.renderQuadro(); });
  },
  async copiar() {
    const r = this.lista.find(x => x.id === this.sel);
    try { await navigator.clipboard.writeText(ReportesLogica.paraClaude(r)); App.toast('Copiado. Cola numa conversa com o Claude.'); }
    catch (e) { App.toast('O browser não deixou copiar.'); }
  },
  async reservar() {
    try { await this.rpc('reportes_reservar', { p_reservar: !this.reservado }); await this.carregar(); }
    catch (err) { App.toast('Não consegui mudar: ' + err.message); }
  },

  iniciar() {
    document.getElementById('btnReportar').addEventListener('click', () => this.abrir(this.respostas() ? 'meus' : 'novo'));
    document.getElementById('repFiltro').addEventListener('change', ev => { this.filtro = ev.target.value; this.renderQuadro(); });
    document.getElementById('repReservar').addEventListener('click', () => this.reservar());
    document.getElementById('repQuadro').addEventListener('click', ev => {
      const c = ev.target.closest('[data-rep-id]');
      if (c) this.escolher(c.dataset.repId);
      else if (ev.target.closest('[data-rep-fechados]')) { this.todosFechados = true; this.renderQuadro(); }
    });
    document.getElementById('repQuadro').addEventListener('keydown', ev => {
      const c = (ev.key === 'Enter' || ev.key === ' ') && ev.target.closest('[data-rep-id]');
      if (!c) return;
      ev.preventDefault();
      const id = c.dataset.repId;
      this.escolher(id);
      const novo = document.querySelector(`#repQuadro [data-rep-id="${CSS.escape(id)}"]`);   // o quadro foi redesenhado: o cursor fica onde estava
      if (novo) novo.focus({ preventScroll: true });
    });
    this.ligarArrasto(document.getElementById('repQuadro'));
    document.getElementById('repDetalhe').addEventListener('click', ev => {
      const b = ev.target.closest('button');
      if (b && b.hasAttribute('data-rep-guardar')) this.guardar(b);
      else if (b && b.hasAttribute('data-rep-copiar')) this.copiar();
    });
  }
};
Reportes.escutarErros();
document.addEventListener('DOMContentLoaded', () => Reportes.iniciar());
