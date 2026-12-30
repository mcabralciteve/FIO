// Ausências: pedidos com aprovação em dois passos, aviso aos RH e registo anual de férias (Horas → Ausências).
// As regras estão em ausencias-pedidos-logica.js; quem pode dar cada passo é confirmado na base (supabase/ausencias_pedidos.sql).
// Sem esse SQL corrido, "ativo()" é falso e a app continua com o circuito antigo (uma só aprovação).
//
// Escreve-se sempre por funções da base, nunca pelo diff da app: depois de cada uma relê-se o que mudou (Sync.lerAusencias).
const AusPedidos = {
  pedidos: [], processos: [],
  regDep: null, regAno: null,
  _ocupado: false,

  ativo() { return !!Sync.temPedidosAus && !!App.sessaoAtiva; },
  eu() { return { recursoId: App.perfilAtual()?.recursoId || null, admin: App.souAdmin() }; },
  hoje() { return DateUtil.todayISO(); },
  bloq() { return iso => !!App.motivoDiaBloqueadoFerias(iso); },
  nome(id) { return (App.state.recursos.find(r => r.id === id) || {}).nome || '—'; },
  data(iso) { return DateUtil.formatShort(DateUtil.parseISO(String(iso).slice(0, 10))); },
  periodo(l) { return this.data(l.dataInicio) + (l.dataFim !== l.dataInicio ? ' a ' + this.data(l.dataFim) : ''); },
  dias(n) { return `${n} ${n === 1 ? 'dia útil' : 'dias úteis'}`; },
  receber(d) { this.pedidos = d.pedidos; this.processos = d.processos; },

  // ---------- O que me cabe ----------
  porDecidir() { const eu = this.eu(), h = this.hoje(); return this.pedidos.filter(p => AusPedidosLogica.esperaPorMim(p, App.state, eu, h)); },
  porComunicar() { const eu = this.eu(), h = this.hoje(); return this.pedidos.filter(p => AusPedidosLogica.rhCabeMe(p, this.processos, App.state, eu, h)); },
  // Pedidos do circuito antigo ainda por decidir: ficam para o diretor (ver App.podeDecidirAusencia).
  antigos() { return App.state.ausencias.filter(a => a.estado === 'pendente' && App.podeDecidirAusencia(a)); },
  contarParaMim() { return this.porDecidir().length + this.porComunicar().length + this.antigos().length; },
  // O registo anual aberto em que ainda não submeti nada (ou foi recusado); null = nada a fazer.
  registoPorMarcar() {
    const { recursoId } = this.eu();
    if (!this.ativo() || !recursoId) return null;
    return AusPedidosLogica.processosAbertos(this.processos, AusPedidosLogica.departamento(App.state, recursoId))
      .find(pr => ['por_submeter', 'recusado'].includes(AusPedidosLogica.situacao(recursoId, pr, this.pedidos, App.state, this.hoje()))) || null;
  },
  // Porque é que estas férias não se podem marcar (ano por abrir); '' = pode.
  motivoAnoFechado(recursoId, periodos) {
    return this.ativo() ? AusPedidosLogica.textoPorAbrir(AusPedidosLogica.anosPorAbrir(periodos, recursoId, this.processos, App.state, this.eu(), this.bloq())) : '';
  },
  departamentosQueDirijo() {
    return App.state.departamentos.filter(d => App.souAdmin() || App.souDiretorDe(d.id)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
  },
  podeAprovacoes() { return this.ativo() && (App.souAdmin() || App.souLiderDeAlgumaEquipa() || App.souDiretorDeAlgumDepartamento()); },
  podeRegisto() { return this.ativo() && this.departamentosQueDirijo().length > 0; },

  // ---------- Gravar ----------
  // Chama uma função da base e relê ausências e pedidos. Devolve o resultado, ou undefined se falhou (o erro já foi mostrado).
  async executar(funcao, args) {
    if (this._ocupado) return undefined;
    this._ocupado = true;
    TempoReal.inicioEscrita('estado');
    try {
      await (App._filaSincronizacao || Promise.resolve());       // o que já estava a gravar-se acaba primeiro
      const r = await Sync.funcaoAusencias(funcao, args);
      await this.reler();
      return r === undefined ? null : r;
    } catch (err) {
      console.error(err);
      App.toast(err.message || 'Não foi possível gravar.');
      try { await this.reler(); } catch (e) { /* fica o que estava */ }
      return undefined;
    } finally {
      this._ocupado = false;
      TempoReal.fimEscrita('estado');
    }
  },
  async reler() {
    const d = await Sync.lerAusencias();
    this.receber(d);
    App.state.ausencias = d.ausencias;
    // Isto já está na base: não pode voltar a sair pelo diff, nem ser desfeito com "Desfazer".
    App._ultimoEstadoPersistido = JSON.stringify(App.state);
    App.undoStack = []; App.redoStack = [];
    App.atualizarBotoesHistorico();
    App.renderTudo();
  },
  // aMarcar: [{ tipo, dataInicio, dataFim, notas }]; aRetirar: [ausências]. Devolve true se ficou submetido.
  async submeter(recursoId, aMarcar, aRetirar, mensagem) {
    const fechado = this.motivoAnoFechado(recursoId, aMarcar);
    if (fechado) { App.toast(fechado); return false; }
    const r = await this.executar('ausencias_submeter', {
      p_recurso: recursoId, p_retirar: aRetirar.map(a => a.id), p_mensagem: mensagem || '',
      p_marcar: aMarcar.map(a => ({ tipo: a.tipo || 'Férias', dataInicio: a.dataInicio, dataFim: a.dataFim, notas: a.notas || '' }))
    });
    if (r === undefined) return false;
    App.recarregarSelecaoFerias();
    App.renderCalendarioFerias();
    const p = r && this.pedidos.find(x => x.id === r);
    App.toast(!p ? 'Alteração gravada.' : p.estado === 'aprovado' ? 'Ausência aprovada.' : `Pedido submetido. ${AusPedidosLogica.rotulo(p, App.state, this.processos, this.hoje()).texto}.`);
    if (p) this.oferecerEmail(p);
    return true;
  },
  async decidir(id, aprovar, motivo) {
    const r = await this.executar('ausencias_decidir', { p_pedido: id, p_aprovar: aprovar, p_motivo: motivo || '' });
    if (r === undefined) return;
    App.toast(r === 'diretor' ? 'Aprovado. Segue para o diretor.' : r === 'aprovado' ? 'Ausência aprovada.' : 'Pedido recusado.');
    const p = this.pedidos.find(x => x.id === id);
    if (r === 'aprovado' && p) this.oferecerEmail(p);
  },
  oferecerEmail(p) { if (AusPedidosLogica.rhCabeMe(p, this.processos, App.state, this.eu(), this.hoje())) this.abrirEmail(p.id); },

  // ---------- Peças ----------
  selo(p) { const r = AusPedidosLogica.rotulo(p, App.state, this.processos, this.hoje()); return `<span class="ausp-selo ${r.tom}">${escapeHtml(r.texto)}</span>`; },
  htmlLinhas(linhas) {
    const b = this.bloq();
    return `<ul class="ausp-linhas">${AusPedidosLogica.liquidas(linhas, b).map(l => `<li>${l.acao === 'retirar' ? '<b class="ausp-retirar">Retirar</b> ' : ''}${AusConfig.amostra(l.tipo)} ${escapeHtml(l.tipo)}: ${this.periodo(l)} <span class="hint">(${this.dias(AusPedidosLogica.diasUteis(l, b))})</span></li>`).join('')}</ul>`;
  },
  htmlPassos(p) {
    const T = { feito: 'feito', agora: 'à espera', recusado: 'recusou', saltado: 'não se aplica', '': '' };
    return `<ol class="ausp-passos">${AusPedidosLogica.passos(p, App.state, this.processos, this.hoje()).map(s => `<li class="${s.estado}">${escapeHtml(s.nome)}${T[s.estado] ? `<span>${T[s.estado]}</span>` : ''}</li>`).join('')}</ol>`;
  },
  // modo: 'meu' (acompanhar) | 'decidir' | 'ver'
  cartao(p, modo) {
    const r = App.state.recursos.find(x => x.id === p.recursoId), eu = this.eu(), h = this.hoje(), org = App.orgDoRecurso(r);
    const juntos = modo === 'meu' ? [] : AusPedidosLogica.tambemAusentes(p, App.state, this.bloq());
    const botoes = [];
    if (modo !== 'meu' && AusPedidosLogica.possoDecidir(p, App.state, eu, h)) botoes.push(`<button type="button" class="btn btn-primary btn-sm" data-ausp="aprovar">Aprovar</button>`, `<button type="button" class="btn btn-sm btn-danger" data-ausp="recusar">Recusar</button>`);
    if (modo !== 'meu' && AusPedidosLogica.faltaRH(p, this.processos) && AusPedidosLogica.possoComunicarRH(p, App.state, eu, h)) botoes.push(`<button type="button" class="btn btn-primary btn-sm" data-ausp="email">Ver e enviar e-mail aos RH</button>`);
    if (AusPedidosLogica.aberto(p) && p.recursoId === eu.recursoId) botoes.push(`<button type="button" class="btn btn-sm" data-ausp="cancelar">Cancelar pedido</button>`);
    return `<div class="ausp-cartao" data-pedido="${escapeAttr(p.id)}">
      <div class="ausp-cab">${modo === 'meu' ? `<b>Submetido a ${this.data(DateUtil.toISO(new Date(p.criadoEm)))}</b>` : `<b>${escapeHtml(this.nome(p.recursoId))}</b><span class="hint">${escapeHtml(org.equipaNome)} · submetido a ${this.data(DateUtil.toISO(new Date(p.criadoEm)))}</span>`}${this.selo(p)}${p.processoId ? '<span class="hint">Registo anual de férias</span>' : ''}</div>
      ${this.htmlLinhas(p.linhas)}
      ${p.mensagem ? `<p class="hint">Mensagem: ${escapeHtml(p.mensagem)}</p>` : ''}
      ${p.motivo ? `<p class="ausp-motivo">Motivo da recusa: ${escapeHtml(p.motivo)}</p>` : ''}
      ${juntos.length ? `<p class="hint">Também ausentes nesses dias, na mesma equipa: <b>${juntos.map(id => escapeHtml(this.nome(id))).join(', ')}</b></p>` : ''}
      ${this.htmlPassos(p)}
      ${botoes.length ? `<div class="ausp-botoes">${botoes.join('')}</div>` : ''}
    </div>`;
  },

  // ---------- Desenhar ----------
  render() {
    this.renderBotoes();
    this.renderMeus();
    if (App.modoAusencias === 'aprovacoes') this.renderAprovacoes();
    if (App.modoAusencias === 'registo') this.renderRegisto();
  },
  renderBotoes() {
    const a = document.getElementById('btnModoAusAprovacoes'), r = document.getElementById('btnModoAusRegisto');
    if (!a || !r) return;
    a.style.display = this.podeAprovacoes() ? '' : 'none';
    r.style.display = this.podeRegisto() ? '' : 'none';
    const n = this.ativo() ? this.contarParaMim() : 0;
    a.innerHTML = 'Aprovações' + (n ? ` <span class="menu-contador">${n}</span>` : '');
    document.getElementById('btnAddAusencia').style.display = this.ativo() ? 'none' : '';
    document.getElementById('ausListaTexto').hidden = this.ativo();
    document.getElementById('calAusTexto').hidden = this.ativo();
    document.getElementById('calAusTextoNovo').hidden = !this.ativo();
    document.getElementById('calAusDecisoesTexto').hidden = this.ativo();
  },
  // Este ano está por abrir para esta pessoa? (só a regra do ano: não olha às férias que já lá estão)
  anoFechado(recursoId, ano) {
    return this.ativo() && !!recursoId && AusPedidosLogica.anosPorAbrir([{ tipo: 'Férias', dataInicio: `${ano}-01-01`, dataFim: `${ano}-01-01` }], recursoId, this.processos, Object.assign({}, App.state, { ausencias: [] }), this.eu(), () => false).length > 0;
  },
  // Por baixo do calendário: o aviso do registo anual e os pedidos da pessoa em vista.
  renderMeus() {
    const caixa = document.getElementById('ausPedidosPessoa'), aviso = document.getElementById('ausAvisoRegisto');
    if (!caixa || !aviso) return;
    const pr = this.registoPorMarcar(), meu = App.calFeriasRecursoId === this.eu().recursoId;
    aviso.innerHTML = pr && meu ? `<div class="ausp-aviso"><b>Registo de férias de ${pr.ano} aberto.</b> Marca as tuas férias e submete-as${pr.prazo ? ` até ${this.data(pr.prazo)}` : ''}.${pr.mensagem ? ` ${escapeHtml(pr.mensagem)}` : ''}${App.calFeriasAno !== pr.ano ? ` <button type="button" class="btn btn-sm" data-ausp-ano="${pr.ano}">Ir para ${pr.ano}</button>` : ''}</div>` : '';
    if (this.anoFechado(App.calFeriasRecursoId, App.calFeriasAno)) aviso.innerHTML += `<div class="ausp-aviso fechado"><b>As férias de ${App.calFeriasAno} não estão abertas.</b> Só se marcam depois de o diretor do departamento abrir o registo. Os outros tipos de ausência podem marcar-se.</div>`;
    if (!this.ativo()) { caixa.innerHTML = ''; return; }
    const lista = this.pedidos.filter(p => p.recursoId === App.calFeriasRecursoId && !['cancelado', 'substituido'].includes(p.estado))
      .sort((a, b) => (AusPedidosLogica.aberto(b) - AusPedidosLogica.aberto(a)) || String(b.criadoEm).localeCompare(String(a.criadoEm)));
    const mostra = this._todos ? lista : lista.slice(0, 5);
    caixa.innerHTML = lista.length ? `<h3 class="ausp-tit">Pedidos</h3>${mostra.map(p => this.cartao(p, 'meu')).join('')}${mostra.length < lista.length ? `<button type="button" class="btn btn-sm" data-ausp-todos>Ver os ${lista.length} pedidos</button>` : ''}` : '';
  },
  renderAprovacoes() {
    const el = document.getElementById('ausModoAprovacoes');
    if (!el) return;
    const ord = l => l.sort((a, b) => String((a.linhas[0] || {}).dataInicio).localeCompare(String((b.linhas[0] || {}).dataInicio)));
    const meus = ord(this.porDecidir()), rh = ord(this.porComunicar()), idsMeus = new Set([...meus, ...rh].map(p => p.id));
    const eu = this.eu(), antigos = this.antigos();
    const resto = ord(this.pedidos.filter(p => !idsMeus.has(p.id) && p.recursoId !== eu.recursoId && (AusPedidosLogica.aberto(p) || (eu.admin && AusPedidosLogica.faltaRH(p, this.processos)))));
    const bloco = (t, sub, l) => l.length ? `<h3 class="ausp-tit">${t}</h3>${sub ? `<p class="pagina-sub">${sub}</p>` : ''}${l.join('')}` : '';
    el.innerHTML = `${bloco('Para decidires', '', meus.map(p => this.cartao(p, 'decidir')))}
      ${bloco('Pedidos anteriores ao novo circuito', 'Feitos antes de haver dois passos: decide-os aqui, uma só vez.', antigos.map(a => `<div class="ausp-cartao" data-ausencia="${escapeAttr(a.id)}"><div class="ausp-cab"><b>${escapeHtml(this.nome(a.recursoId))}</b><span>${escapeHtml(a.tipo)}: ${this.periodo(a)}</span></div><div class="ausp-botoes"><button type="button" class="btn btn-primary btn-sm" data-ausp="aprovar-antigo">Aprovar</button><button type="button" class="btn btn-sm btn-danger" data-ausp="recusar-antigo">Recusar</button></div></div>`))}
      ${bloco('Aprovados, por comunicar aos RH', '', rh.map(p => this.cartao(p, 'decidir')))}
      ${!meus.length && !rh.length && !antigos.length ? '<p class="hint">Não tens pedidos à espera.</p>' : ''}
      ${bloco('Noutro passo', 'Pedidos em curso que agora esperam por outra pessoa.', resto.map(p => this.cartao(p, 'ver')))}`;
  },

  // ---------- Janelas ----------
  abrirSubmissao(recurso, aMarcar, aRetirar) {
    const fechado = this.motivoAnoFechado(recurso.id, aMarcar);
    if (fechado) { App.toast(fechado); return; }
    const linhas = [...aRetirar.map(a => ({ acao: 'retirar', tipo: a.tipo, dataInicio: a.dataInicio, dataFim: a.dataFim })), ...aMarcar.map(a => Object.assign({ acao: 'marcar' }, a))];
    const eu = this.eu(), h = this.hoje(), dir = AusPedidosLogica.diretor(App.state, recurso.id, h), lider = AusPedidosLogica.lider(App.state, recurso.id, h);
    const direto = eu.admin || (dir && dir === eu.recursoId);
    const caminho = direto ? 'Fica logo aprovado.'
      : AusPedidosLogica.temPassoLider(App.state, recurso.id, h) && lider !== eu.recursoId ? `Vai para ${this.nome(lider)} (team leader) e depois para ${dir ? this.nome(dir) + ' (diretor)' : 'o Administrador'}.`
        : `Vai para ${dir ? this.nome(dir) + ' (diretor)' : 'o Administrador'}.`;
    App.abrirModal(`${eu.recursoId === recurso.id ? 'Submeter' : 'Submeter por ' + recurso.nome}`, `
      ${this.htmlLinhas(linhas)}
      <p class="hint">${escapeHtml(caminho)}</p>
      <label>Mensagem <span style="font-weight:400;color:var(--cinza-500);">(opcional)</span><textarea id="auspMensagem" rows="2" maxlength="2000"></textarea></label>
      <button type="button" class="btn btn-primary" id="auspConfirmar" style="margin-top:10px;">Submeter</button>`);
    const b = document.getElementById('auspConfirmar');
    b.addEventListener('click', async () => {
      b.disabled = true;
      const mensagem = document.getElementById('auspMensagem').value.trim();
      App.fecharModal();
      await this.submeter(recurso.id, aMarcar, aRetirar, mensagem);
    });
  },
  abrirRecusa(id) {
    const p = this.pedidos.find(x => x.id === id);
    if (!p) return;
    App.abrirModal('Recusar pedido', `
      <p class="hint">${escapeHtml(this.nome(p.recursoId))} vê o motivo e pode voltar a submeter.</p>
      <label>Motivo <textarea id="auspMotivo" rows="3" maxlength="2000"></textarea></label>
      <button type="button" class="btn btn-primary" id="auspRecusar" style="margin-top:10px;">Recusar pedido</button>`);
    document.getElementById('auspRecusar').addEventListener('click', () => {
      const motivo = document.getElementById('auspMotivo').value.trim();
      if (!motivo) { App.toast('Indica o motivo da recusa.'); return; }
      App.fecharModal();
      this.decidir(id, false, motivo);
    });
  },
  avisoSemRH(para) { return para ? '' : '<p class="ausp-aviso">Falta o e-mail dos RH: preenche-o em Configurações → Ausências e volta a abrir este e-mail.</p>'; },
  // Pré-visualização e envio (função do servidor "ausencias-rh"). Só sai quando a pessoa confirma. Se o envio falhar, pode abrir o
  // mesmo e-mail no seu programa. "o": { titulo, fazer(mensagem), envio, marcar: [função, argumentos], feito, antes, depois, anexo, excel, largo }
  janelaEmail(o) {
    const msg = () => document.getElementById('auspMsgRH')?.value.trim() || '', m = o.fazer('');
    App.abrirModal(o.titulo, `
      ${o.antes || ''}${this.avisoSemRH(m.para)}
      <dl class="ausp-email"><dt>Para</dt><dd>${escapeHtml(m.para || '—')}</dd><dt>Cc</dt><dd>${escapeHtml(m.cc.join('; ') || '—')}</dd><dt>Assunto</dt><dd>${escapeHtml(m.assunto)}</dd>${o.anexo ? `<dt>Anexo</dt><dd>${escapeHtml(o.anexo)} (modelo provisório) <button type="button" class="ausp-link" id="auspSoExcel">Descarregar</button></dd>` : ''}</dl>
      <label>Acrescentar uma mensagem <span style="font-weight:400;color:var(--cinza-500);">(opcional)</span><textarea id="auspMsgRH" rows="2" maxlength="600"></textarea></label>
      <pre class="ausp-corpo" id="auspCorpo"></pre>
      ${o.depois || ''}
      <p id="auspEnvioEstado" class="hint" role="status"></p>
      <div class="ausp-botoes" id="auspEmailBotoes"><button type="button" class="btn btn-primary" id="auspEnviar"${m.para ? '' : ' disabled'}>Enviar aos RH</button><button type="button" class="btn" id="auspTeste">Enviar só para mim (teste)</button><button type="button" class="btn" id="auspMaisTarde">Mais tarde</button></div>`, o.largo ? { largo: true } : undefined);
    const ver = () => { document.getElementById('auspCorpo').textContent = o.fazer(msg()).corpo; };
    ver();
    document.getElementById('auspMsgRH').addEventListener('input', ver);
    document.getElementById('auspMaisTarde').addEventListener('click', () => App.fecharModal());
    if (o.anexo) document.getElementById('auspSoExcel').addEventListener('click', () => this.descarregarExcel(o));
    document.getElementById('auspEnviar').addEventListener('click', () => this.enviarEmail(o, o.fazer(msg()), false));
    document.getElementById('auspTeste').addEventListener('click', () => this.enviarEmail(o, o.fazer(msg()), true));
  },
  async descarregarExcel(o) {
    try { App.descarregarBlob(await o.excel(), o.anexo); return true; } catch (err) { console.error(err); App.toast('Erro ao gerar o Excel: ' + err.message); return false; }
  },
  async enviarEmail(o, m, teste) {
    const estado = document.getElementById('auspEnvioEstado'), botoes = document.getElementById('auspEmailBotoes'), msg = document.getElementById('auspMsgRH');
    const trancar = sim => { [...botoes.querySelectorAll('button'), msg].forEach(b => { b.disabled = sim; }); };
    const diz = (t, mau) => { estado.textContent = t; estado.className = mau ? 'ausp-motivo' : 'hint'; };
    trancar(true); diz('A enviar…');
    let r, erro = '';
    try {
      const body = Object.assign({ para: m.para, cc: m.cc, corpoTexto: m.corpo, teste }, o.envio);
      if (o.excel) body.excelBase64 = OrcEnvio.base64DeBuffer(await (await o.excel()).arrayBuffer());
      const { data, error } = await supabaseClient.functions.invoke('ausencias-rh', { body });
      r = data;
      if (error) {
        try { erro = (await error.context.json()).erro || ''; } catch (e) { /* sem resposta legível */ }
        erro = erro || 'Não tive resposta da função de envio. Antes de repetires, vê na tua caixa se o e-mail chegou em cópia.';
      }
    } catch (err) { console.error(err); erro = err.message || 'Não consegui enviar.'; }
    const aberta = estado.isConnected;
    if (!erro && !teste) {
      if (aberta) App.fecharModal();
      if (r && r.marcado) { try { await this.reler(); } catch (e) { console.error(e); } App.toast(o.feito); }
      else if (await this.executar(...o.marcar) !== undefined) App.toast(o.feito);     // saiu, mas ficou por marcar
      else App.toast('O e-mail foi enviado, mas não ficou marcado como comunicado. Não o envies outra vez.');
      return;
    }
    if (!aberta) { App.toast(erro || 'Teste enviado para o teu e-mail.'); return; }
    trancar(false);
    if (!m.para) document.getElementById('auspEnviar').disabled = true;
    diz(erro || `Teste enviado para ${((r && r.para) || []).join(', ')}. Nada seguiu para os RH.`, !!erro);
    if (erro && !document.getElementById('auspAbrirMail')) {
      document.getElementById('auspMaisTarde').insertAdjacentHTML('beforebegin', '<button type="button" class="btn" id="auspAbrirMail">Abrir no meu programa de e-mail</button>');
      document.getElementById('auspAbrirMail').addEventListener('click', async () => {
        const final = o.fazer(msg.value.trim());
        if (o.excel && !(await this.descarregarExcel(o))) return;
        window.open(AusPedidosLogica.mailto(final), '_blank');
        diz(o.excel ? 'Junta ao e-mail o Excel que acabou de ser descarregado.' : '');
        this.perguntarEnviado(async () => { if (await this.executar(...o.marcar) !== undefined) App.toast(o.feito); });
      });
    }
  },
  abrirEmail(id) {
    const p = this.pedidos.find(x => x.id === id);
    if (!p) return;
    this.janelaEmail({
      titulo: 'E-mail para os recursos humanos', fazer: t => AusPedidosLogica.emailPedido(p, App.state, this.bloq(), t, this.hoje()),
      envio: { tipo: 'pedido', id }, marcar: ['ausencias_marcar_rh', { p_pedido: id }], feito: 'Comunicado aos RH.'
    });
  },
  perguntarEnviado(aoConfirmar) {
    const c = document.getElementById('auspEmailBotoes');
    c.innerHTML = '<span>O e-mail abriu no teu programa. Já o enviaste?</span><button type="button" class="btn btn-primary" id="auspEnviado">Sim, já enviei</button><button type="button" class="btn" id="auspNaoEnviado">Ainda não</button>';
    document.getElementById('auspEnviado').addEventListener('click', () => { App.fecharModal(); aoConfirmar(); });
    document.getElementById('auspNaoEnviado').addEventListener('click', () => App.fecharModal());
  },

  // ---------- Registo anual de férias (diretor) ----------
  renderRegisto() {
    const el = document.getElementById('ausModoRegisto');
    if (!el) return;
    const deps = this.departamentosQueDirijo();
    if (!deps.length) { el.innerHTML = ''; return; }
    if (!deps.some(d => d.id === this.regDep)) this.regDep = (deps.find(d => App.souDiretorDe(d.id)) || deps[0]).id;
    const hoje = DateUtil.parseISO(this.hoje());
    if (!this.regAno) { const ab = AusPedidosLogica.processoAberto(this.processos, this.regDep); this.regAno = ab ? ab.ano : hoje.getFullYear() + (hoje.getMonth() >= 9 ? 1 : 0); }
    const anos = [...new Set([hoje.getFullYear() - 1, hoje.getFullYear(), hoje.getFullYear() + 1, this.regAno, ...this.processos.filter(p => p.departamentoId === this.regDep).map(p => p.ano)])].sort();
    const pr = this.processos.find(p => p.departamentoId === this.regDep && p.ano === this.regAno);
    const topo = `<div class="filters ausp-topo">
      ${deps.length > 1 ? `<label class="zoom-label">Departamento <select id="auspRegDep">${deps.map(d => `<option value="${escapeAttr(d.id)}"${d.id === this.regDep ? ' selected' : ''}>${escapeHtml(d.nome)}</option>`).join('')}</select></label>` : ''}
      <label class="zoom-label">Ano <select id="auspRegAno">${anos.map(a => `<option${a === this.regAno ? ' selected' : ''}>${a}</option>`).join('')}</select></label></div>`;
    if (!pr) {
      el.innerHTML = `${topo}<div class="ausp-cartao"><h3 class="ausp-tit">Registo de férias de ${this.regAno}</h3><p>Ainda não está aberto, por isso os colaboradores não podem marcar férias deste ano. Ao abrires, cada colaborador do departamento é avisado na app para marcar e submeter as férias.</p><button type="button" class="btn btn-primary" data-ausp="abrir-registo">Abrir registo de férias</button></div>`;
      return;
    }
    const q = AusPedidosLogica.quadro(pr, this.pedidos, App.state, this.bloq(), this.hoje());
    const conta = AusPedidosLogica.SITUACOES.map(([k, t]) => ({ k, t, n: q.filter(x => x.situacao === k).length }));
    const novos = AusPedidosLogica.pedidosParaRH(pr, this.pedidos).length;
    const nomeSit = Object.fromEntries(AusPedidosLogica.SITUACOES);
    const tom = { aprovado: 'ok', recusado: 'mau', team_leader: 'espera', diretor: 'espera', por_submeter: '' };
    el.innerHTML = `${topo}
      <div class="ausp-cab"><h3 class="ausp-tit" style="margin:0;">Registo de férias de ${pr.ano}</h3><span class="hint">${pr.fechadoEm ? `Fechado a ${this.data(DateUtil.toISO(new Date(pr.fechadoEm)))}` : `Aberto a ${this.data(DateUtil.toISO(new Date(pr.abertoEm)))}${pr.prazo ? `, prazo ${this.data(pr.prazo)}` : ''}`}</span>
        <span class="ausp-direita">${pr.fechadoEm ? '<button type="button" class="btn btn-sm" data-ausp="abrir-registo">Reabrir</button>' : `<button type="button" class="btn btn-sm" data-ausp="abrir-registo">Mudar prazo</button><button type="button" class="btn btn-sm" data-ausp="avisar"${conta[0].n ? '' : ' disabled'}>Avisar quem falta</button><button type="button" class="btn btn-sm" data-ausp="fechar-registo">Fechar registo</button>`}<button type="button" class="btn btn-primary btn-sm" data-ausp="rh-registo">Submeter para RH</button></span></div>
      ${pr.rhEm ? `<p class="ausp-info">Mapa submetido aos RH a ${this.data(DateUtil.toISO(new Date(pr.rhEm)))}.${novos ? ` Depois disso ${novos === 1 ? 'foi aprovado 1 pedido' : `foram aprovados ${novos} pedidos`}: volta a submeter.` : ''}</p>` : ''}
      <div class="ausp-cartao"><div class="ausp-barra">${conta.filter(c => c.n).map(c => `<i class="s-${c.k}" style="flex:${c.n}" title="${escapeAttr(c.t)}: ${c.n}">${c.n}</i>`).join('')}</div>
        <div class="ausp-legenda">${conta.map(c => `<span><i class="s-${c.k}"></i>${c.t}: <b>${c.n}</b></span>`).join('')}</div></div>
      <div class="table-scroll"><table class="tabela-crud"><thead><tr><th>Colaborador</th><th>Equipa</th><th>Férias marcadas</th><th>Dias úteis</th><th>Situação</th></tr></thead><tbody>
        ${q.map(x => `<tr><td><button type="button" class="ausp-link" data-ausp-pessoa="${escapeAttr(x.recurso.id)}">${escapeHtml(x.recurso.nome)}</button></td><td>${escapeHtml(x.equipa || '—')}</td><td>${x.periodos.map(a => this.periodo(a) + (a.estado === 'pendente' ? ' <span class="hint">(em aprovação)</span>' : '')).join('<br>') || '<span class="hint">Sem férias marcadas</span>'}</td><td>${x.dias || ''}</td><td><span class="ausp-selo ${tom[x.situacao]}">${nomeSit[x.situacao]}</span></td></tr>`).join('')}
      </tbody></table></div>`;
  },
  processoEmVista() { return this.processos.find(p => p.departamentoId === this.regDep && p.ano === this.regAno) || null; },
  abrirRegisto() {
    const pr = this.processoEmVista(), dep = App.state.departamentos.find(d => d.id === this.regDep);
    App.abrirModal(`Registo de férias de ${this.regAno} — ${dep.nome}`, `
      <label>Prazo para submeter <input type="date" id="auspPrazo" value="${escapeAttr((pr && pr.prazo) || `${this.regAno}-01-31`)}"></label>
      <label>Mensagem para os colaboradores <span style="font-weight:400;color:var(--cinza-500);">(opcional)</span><textarea id="auspRegMsg" rows="2" maxlength="1000">${escapeHtml(pr ? pr.mensagem : '')}</textarea></label>
      <button type="button" class="btn btn-primary" id="auspRegGuardar" style="margin-top:10px;">${!pr ? 'Abrir registo' : pr.fechadoEm ? 'Reabrir registo' : 'Guardar'}</button>`);
    document.getElementById('auspRegGuardar').addEventListener('click', async () => {
      const prazo = document.getElementById('auspPrazo').value, msg = document.getElementById('auspRegMsg').value.trim();
      if (!App.anoDataPlausivel(prazo)) { App.toast('Indica um prazo válido.'); return; }
      App.fecharModal();
      const r = await this.executar('ferias_abrir', { p_departamento: this.regDep, p_ano: this.regAno, p_prazo: prazo, p_mensagem: msg });
      if (r !== undefined) App.toast(pr ? 'Registo atualizado.' : 'Registo de férias aberto.');
    });
  },
  avisarQuemFalta() {
    const pr = this.processoEmVista();
    const faltam = AusPedidosLogica.quadro(pr, this.pedidos, App.state, this.bloq(), this.hoje()).filter(x => x.situacao === 'por_submeter').map(x => (x.recurso.email || '').trim()).filter(Boolean);
    if (!faltam.length) { App.toast('Nenhuma das pessoas em falta tem e-mail na ficha.'); return; }
    window.open(AusPedidosLogica.mailto({
      para: '', cc: [], bcc: faltam, assunto: `Registo de férias de ${pr.ano}`,
      corpo: `Bom dia,\n\nO registo de férias de ${pr.ano} está aberto. Marca as tuas férias no FIO (Horas > Ausências) e submete-as${pr.prazo ? ` até ${this.data(pr.prazo)}` : ''}.${pr.mensagem ? `\n\n${pr.mensagem}` : ''}`
    }), '_blank');
  },
  abrirMapaRH() {
    const pr = this.processoEmVista(), dep = App.state.departamentos.find(d => d.id === pr.departamentoId), h = this.hoje();
    const linhas = AusPedidosLogica.linhasMapa(pr, App.state, this.bloq(), h);
    if (!linhas.length) { App.toast('Ainda não há férias aprovadas neste ano.'); return; }
    const pedidos = AusPedidosLogica.pedidosParaRH(pr, this.pedidos).map(p => p.id);
    const q = AusPedidosLogica.quadro(pr, this.pedidos, App.state, this.bloq(), h), faltam = q.filter(x => x.situacao !== 'aprovado');
    this.janelaEmail({
      titulo: `Submeter férias de ${pr.ano} para RH`, largo: true, fazer: t => AusPedidosLogica.emailMapa(pr, App.state, t, h),
      envio: { tipo: 'mapa', id: pr.id, pedidos }, marcar: ['ferias_marcar_rh', { p_processo: pr.id, p_pedidos: pedidos }], feito: 'Mapa submetido aos RH.',
      anexo: AusPedidosLogica.ficheiroMapa(dep.nome, pr.ano),
      excel: () => XlsxEstilo.gerar(AusPedidosLogica.folhaExcel({ ano: pr.ano, departamento: dep.nome, linhas, geradoEm: h }), JSZip, 'blob'),
      antes: faltam.length ? `<p class="ausp-aviso"><b>${faltam.length} de ${q.length} pessoas ainda sem férias todas aprovadas:</b> ${faltam.map(x => escapeHtml(x.recurso.nome)).join(', ')}. O mapa leva só o que está aprovado.</p>` : '',
      depois: `<div class="table-scroll" style="max-height:30vh;overflow:auto;margin-top:10px;"><table class="tabela-crud"><thead><tr><th>Colaborador</th><th>Equipa</th><th>Início</th><th>Fim</th><th>Dias úteis</th></tr></thead><tbody>${linhas.map(l => `<tr><td>${escapeHtml(l.nome)}</td><td>${escapeHtml(l.equipa)}</td><td>${this.data(l.dataInicio)}</td><td>${this.data(l.dataFim)}</td><td>${l.dias}</td></tr>`).join('')}</tbody></table></div>`
    });
  },

  // ---------- Navegar e cliques ----------
  irPara(modo, ano) {
    if (modo === 'calendario') { App.garantirCalendarioFerias(); const eu = this.eu().recursoId; if (eu && App.calFeriasRecursoId !== eu && !App.calAusTemAlteracoes()) { App.calFeriasRecursoId = eu; App.recarregarSelecaoFerias(); } if (ano) App.calFeriasAno = ano; }
    App.modoAusencias = modo;
    App.irParaAba('ausencias');
    App.aplicarModoAusencias();
  },
  aoClicar(ev) {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.auspAno) { App.calFeriasAno = Number(b.dataset.auspAno); App.renderCalendarioFerias(); return; }
    if ('auspTodos' in b.dataset) { this._todos = true; this.renderMeus(); return; }
    if (b.dataset.auspPessoa) { App.garantirCalendarioFerias(); App.calFeriasAno = this.regAno; App.alternarModoAusencias('calendario'); App.selecionarPessoaCalFerias(b.dataset.auspPessoa); return; }
    const acao = b.dataset.ausp;
    if (!acao || this._ocupado) return;
    const id = b.closest('[data-pedido]')?.dataset.pedido, aus = b.closest('[data-ausencia]')?.dataset.ausencia;
    if (acao === 'aprovar') { b.disabled = true; this.decidir(id, true); }
    else if (acao === 'recusar') this.abrirRecusa(id);
    else if (acao === 'email') this.abrirEmail(id);
    else if (acao === 'cancelar') { if (confirm('Cancelar este pedido? O que já estava aprovado fica como estava.')) this.executar('ausencias_cancelar', { p_pedido: id }).then(r => { if (r !== undefined) App.toast('Pedido cancelado.'); }); }
    else if (acao === 'aprovar-antigo') App.aprovarAusencia(aus);
    else if (acao === 'recusar-antigo') App.abrirModalRejeitarAusencia(aus);
    else if (acao === 'abrir-registo') this.abrirRegisto();
    else if (acao === 'avisar') this.avisarQuemFalta();
    else if (acao === 'fechar-registo') { if (confirm('Fechar o registo? Os colaboradores deixam de poder marcar ou mudar férias deste ano; podes reabri-lo.')) this.executar('ferias_fechar', { p_processo: this.processoEmVista().id }); }
    else if (acao === 'rh-registo') this.abrirMapaRH();
  },
  ligar() {
    ['ausModoCalendario', 'ausModoAprovacoes', 'ausModoRegisto'].forEach(id => { const el = document.getElementById(id); if (el) el.addEventListener('click', ev => this.aoClicar(ev)); });
    document.getElementById('ausModoRegisto').addEventListener('change', ev => {
      if (ev.target.id === 'auspRegDep') { this.regDep = ev.target.value; this.renderRegisto(); }
      if (ev.target.id === 'auspRegAno') { this.regAno = Number(ev.target.value); this.renderRegisto(); }
    });
    document.getElementById('btnModoAusAprovacoes').addEventListener('click', () => App.alternarModoAusencias('aprovacoes'));
    document.getElementById('btnModoAusRegisto').addEventListener('click', () => App.alternarModoAusencias('registo'));
  }
};
