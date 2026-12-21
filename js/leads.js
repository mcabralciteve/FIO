// Leads do BDT (separador "Comercial → Leads"): contactos úteis e necessidades observadas, antes do funil comercial.
// Só para quem pertence ao BDT (Configurações → Pessoas → "Pertence ao BDT") e para o Administrador. A base de dados aplica a
// mesma regra (supabase/leads.sql: leads_tem_acesso); isto só decide o que a interface mostra.
// Fala diretamente com "leads" e "leads_listas", como o resto do CRM. Regras puras em leads-logica.js.
// Os botões usam data-ld-* (não data-crm-*) de propósito: quem tem o CRM em "Só ver" continua a poder registar leads.
const Leads = {
  TABELA: 'leads', TABELA_LISTAS: 'leads_listas',
  d: { leads: [], listas: [] },
  carregado: false, erro: null, _aCarregar: null, contasLista: [],
  filtros: { texto: '', encaminhamento: '', estado: '', mercado: '', area_tecnica: '', oferta: '', departamento: '', resp: '', registou: '' },
  ord: { k: 'data', dir: 'desc' },

  L() { return LeadsLogica; },
  hoje() { return DateUtil.todayISO(); },
  eu() { return (App.perfilAtual() || {}).recursoId || null; },
  meuRecurso() { const id = this.eu(); return (id && App.state.recursos.find(r => r.id === id)) || null; },
  // Quem vê o separador: o Administrador e as pessoas marcadas "Pertence ao BDT".
  podeVer() { const eu = this.meuRecurso(); return App.souAdmin() || !!(eu && eu.bdt); },
  podeApagar(l) { return !!l && !!l.id && (App.souAdmin() || l.criado_por === this.eu()); },

  // ============================ Dados ============================
  limpar() { this.d = { leads: [], listas: [] }; this.carregado = false; this.erro = null; this._aCarregar = null; this.contasLista = []; },
  async _lerTudo(tabela) {
    const PAGINA = 1000, linhas = [];
    for (let de = 0; ; de += PAGINA) {
      const { data, error } = await supabaseClient.from(tabela).select('*').order('id').range(de, de + PAGINA - 1);
      if (error) throw error;
      linhas.push(...(data || []));
      if (!data || data.length < PAGINA) break;
    }
    return linhas;
  },
  async carregar(forcar) {
    if (this.carregado && !forcar) return;
    if (this._aCarregar) return this._aCarregar;
    this._aCarregar = (async () => {
      try {
        const [listas, leads] = await Promise.all([this._lerTudo(this.TABELA_LISTAS), this._lerTudo(this.TABELA)]);
        this.d = { leads, listas };
        this.carregado = true; this.erro = null;
      } catch (err) {
        console.error(err);
        this.erro = /leads|does not exist|schema cache/i.test(String(err && err.message))
          ? 'As leads ainda não estão ativas na base de dados (falta correr supabase/leads.sql).'
          : 'Não foi possível carregar as leads: ' + ((err && err.message) || err);
        throw err;
      } finally { this._aCarregar = null; }
    })();
    return this._aCarregar;
  },
  async gravar(linha) {
    const l = Object.assign({}, linha, { atualizado_em: new Date().toISOString() });
    if (!l.id) l.id = crypto.randomUUID();
    const { data, error } = await supabaseClient.from(this.TABELA).upsert(l).select().single();
    if (error) throw error;
    const i = this.d.leads.findIndex(x => x.id === data.id);
    if (i >= 0) this.d.leads[i] = data; else this.d.leads.push(data);
    return data;
  },
  async apagar(id) {
    const { error } = await supabaseClient.from(this.TABELA).delete().eq('id', id);
    if (error) throw error;
    this.d.leads = this.d.leads.filter(x => x.id !== id);
  },

  // ============================ Textos ============================
  nomePessoa(id) { const r = App.state.recursos.find(x => x.id === id); return r ? r.nome : ''; },
  data(iso) { return iso ? DateUtil.formatShort(DateUtil.parseISO(iso)) : '—'; },
  opcoes(lista, atual) { return this.L().opcoes(this.d.listas, lista, atual); },
  sel(lista, valor, vazio) {
    return `<option value="">${vazio || '—'}</option>` + this.opcoes(lista, valor).map(n => `<option value="${escapeAttr(n)}"${n === valor ? ' selected' : ''}>${escapeHtml(n)}</option>`).join('');
  },
  // Responsável: as pessoas do BDT (e o Administrador que gere), mais a já escolhida mesmo que tenha saído do BDT.
  pessoas(manter) {
    const ok = r => r.ativo !== false && (r.bdt || r.id === manter);
    return App.state.recursos.filter(ok).map(r => ({ id: r.id, nome: r.nome })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
  },
  htmlEncaminhamento(l) {
    const cls = { sem_potencial: 'inativo', para_avaliacao: 'prospeto', qualificada: 'ativo' }[l.encaminhamento || ''] || '';
    return `<span class="crm-estado crm-estado-${cls}">${escapeHtml(this.L().ENCAMINHAMENTOS[l.encaminhamento || ''])}</span>`;
  },

  // ============================ Formulário ============================
  async abrir(id) {
    try { await this.carregar(); } catch (e) { App.toast(this.erro || 'Erro ao carregar.'); return; }
    const L = this.L();
    const existente = id ? this.d.leads.find(x => x.id === id) : null;
    if (id && !existente) { App.toast('Esta lead já não existe (ou não tens acesso a ela).'); return; }
    const l = existente ? Object.assign({}, existente) : L.novo({ criado_por: this.eu(), hoje: this.hoje() });
    const titulo = id ? `Lead ${L.codigo(l)} — ${l.empresa_nome}` : 'Nova lead';
    Crm.abrir(titulo, this.htmlForm(l), true, id ? { chave: 'lead:' + id, rotulo: titulo, reabrir: () => this.abrir(id) } : null);
    this.ligarForm(Crm.corpo(), l);
    this.carregarContas().then(() => {
      const dl = Crm.corpo().querySelector('#ldEmpresas');
      if (dl) dl.innerHTML = this.contasLista.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt')).map(c => `<option value="${escapeAttr(c.nome)}">`).join('');
    }).catch(() => {});
  },
  // Nomes de empresas para sugerir: as contas do CRM (quem o tem) ou só nome/localidade (lista leve que qualquer pessoa lê).
  async carregarContas() {
    if (this.contasLista.length) return this.contasLista;
    if (Crm.podeVer()) {
      try { await Crm.carregar(); this.contasLista = Crm.d.contas.filter(c => c.estado !== 'inativo'); return this.contasLista; } catch (e) { console.error(e); }
    }
    try { this.contasLista = (await ReservaClientes.carregar()) || []; } catch (e) { console.error(e); }
    return this.contasLista;
  },
  htmlForm(l) {
    const L = this.L(), v = k => escapeAttr(l[k] == null ? '' : l[k]);
    const acomp = L.noAcompanhamento(l);
    const enc = Object.entries(L.ENCAMINHAMENTOS).map(([k, t]) => `<option value="${k}"${(l.encaminhamento || '') === k ? ' selected' : ''}>${escapeHtml(t)}</option>`).join('');
    const op = l.oportunidade_id && Crm.podeVer() && Crm.carregado ? Crm.idx.op.get(l.oportunidade_id) : null;
    const podeCriarOp = !!l.id && !l.oportunidade_id && Crm.podeEditar();
    return `<div class="ld-form">
      <p class="pagina-sub" style="margin-top:0;">Uma linha por contacto útil ou necessidade observada. <b>Não precisas de qualificar comercialmente</b>: escolhe só o encaminhamento. Serviços correntes continuam no seu circuito habitual (e no GIAF, quando aplicável), sem registo duplicado aqui.</p>
      <div class="row-3">
        <label><span class="rotulo-campo"><span class="obrig">*</span> Data</span><input type="date" data-ld="data" value="${v('data')}"></label>
        <label><span class="rotulo-campo"><span class="obrig">*</span> Empresa / entidade</span><input type="text" data-ld="empresa_nome" list="ldEmpresas" value="${v('empresa_nome')}" placeholder="Escreve o nome…" autocomplete="off"><datalist id="ldEmpresas"></datalist></label>
        <label>Código GIAF <span class="nota">(se existir)</span><input type="text" data-ld="codigo_giaf" value="${v('codigo_giaf')}" autocomplete="off"></label>
      </div>
      <div class="row-2">
        <label>Pessoa de contacto <input type="text" data-ld="contacto_nome" value="${v('contacto_nome')}" autocomplete="off"></label>
        <label>E-mail / telefone <input type="text" data-ld="contacto_info" value="${v('contacto_info')}" autocomplete="off"></label>
      </div>
      <div class="row-3">
        <label>Tipo de contacto <select data-ld="tipo_contacto">${this.sel('tipo_contacto', l.tipo_contacto)}</select></label>
        <label>Departamento <select data-ld="departamento">${this.sel('departamento', l.departamento)}</select></label>
        <label>Tipo de interação / motivo <select data-ld="tipo_interacao">${this.sel('tipo_interacao', l.tipo_interacao)}</select></label>
      </div>
      <label>Assunto / serviço <input type="text" data-ld="assunto" value="${v('assunto')}" placeholder="Ex.: Ensaio de resistência à abrasão"></label>
      <label>Necessidade / observação <textarea data-ld="necessidade" rows="3" placeholder="O que a empresa precisa ou o que observaste">${escapeHtml(l.necessidade || '')}</textarea></label>
      <div class="row-3">
        <label>Serviço ou oferta BDT <select data-ld="oferta">${this.sel('oferta', l.oferta)}</select></label>
        <label>Área técnica / especialidade <select data-ld="area_tecnica">${this.sel('area_tecnica', l.area_tecnica)}</select></label>
        <label>Mercado / setor <select data-ld="mercado">${this.sel('mercado', l.mercado)}</select></label>
      </div>
      <div class="row-3">
        <label><span class="rotulo-campo">Encaminhamento BDT <span class="nota">(a triagem)</span></span><select data-ld="encaminhamento">${enc}</select></label>
        <label>Próximo passo sugerido <input type="text" data-ld="proximo_passo" value="${v('proximo_passo')}" placeholder="Ex.: Agendar reunião"></label>
        <label>Data sugerida <input type="date" data-ld="data_sugerida" value="${v('data_sugerida')}"></label>
      </div>
      <label>Notas úteis <textarea data-ld="notas" rows="2">${escapeHtml(l.notas || '')}</textarea></label>
      <div data-ld-acomp${acomp ? '' : ' style="display:none;"'}>
        <h4 class="crm-h">Acompanhamento BDT</h4>
        <p class="hint" style="margin-top:0;">Preenchido pelo BDT depois da triagem: quem acompanha, o que se segue e em que ponto está.</p>
        <div class="row-3">
          <label>Responsável pelo seguimento <select data-ld="responsavel_id"><option value="">—</option>${this.pessoas(l.responsavel_id).map(p => `<option value="${escapeAttr(p.id)}"${p.id === l.responsavel_id ? ' selected' : ''}>${escapeHtml(p.nome)}</option>`).join('')}</select></label>
          <label>Próxima ação definida <input type="text" data-ld="proxima_acao" value="${v('proxima_acao')}"></label>
          <label>Prazo <input type="date" data-ld="prazo" value="${v('prazo')}"></label>
        </div>
        <div class="row-2">
          <label>Estado da lead <select data-ld="estado">${this.sel('estado', l.estado)}</select></label>
          <label>Resultado / notas <input type="text" data-ld="resultado" value="${v('resultado')}"></label>
        </div>
        <div class="ld-oportunidade">
          ${l.oportunidade_id ? (op ? `<span class="hint">${Icones.svg('check', 14)} Oportunidade no CRM: <b>${escapeHtml(op.titulo)}</b></span> <button type="button" class="btn btn-sm" data-ld-acao="abrir-op">Abrir oportunidade</button>` : `<span class="hint">${Icones.svg('check', 14)} Já tem oportunidade no CRM.</span>`) : ''}
          ${podeCriarOp ? '<button type="button" class="btn btn-sm" data-ld-acao="criar-op" title="Guarda a lead e abre uma oportunidade nova já preenchida">Criar oportunidade no CRM</button>' : ''}
          ${!l.id && Crm.podeEditar() ? '<span class="hint">Guarda a lead para poderes criar a oportunidade no CRM.</span>' : ''}
        </div>
      </div>
      ${l.id ? `<p class="hint">Registada por ${escapeHtml(this.nomePessoa(l.criado_por) || '—')} em ${this.data(String(l.criado_em || '').slice(0, 10))}.</p>` : ''}
      <div class="crm-acoes-form barra-guardar">
        <span data-ld-msg class="calc-line barra-msg" style="color:var(--vermelho);"></span>
        <button type="button" class="btn btn-primary" data-ld-form="guardar" data-guardar>${l.id ? 'Guardar' : 'Registar lead'}</button>
        <button type="button" class="btn" data-ld-form="cancelar">Cancelar</button>
        ${this.podeApagar(l) ? '<button type="button" class="btn btn-danger" data-ld-form="eliminar">Eliminar</button>' : ''}
      </div>
    </div>`;
  },
  // Lê o formulário para uma lead (a partir da original, que traz id, número e autor).
  lerForm(raiz, base) {
    const v = {};
    raiz.querySelectorAll('[data-ld]').forEach(c => { v[c.dataset.ld] = c.value; });
    return Object.assign({}, base, v);
  },
  ligarForm(raiz, l) {
    const L = this.L();
    const campo = k => raiz.querySelector(`[data-ld="${k}"]`);
    const msg = raiz.querySelector('[data-ld-msg]');
    const botao = n => raiz.querySelector(`[data-ld-form="${n}"]`);
    const mostrarAcomp = () => { raiz.querySelector('[data-ld-acomp]').style.display = L.noAcompanhamento({ encaminhamento: campo('encaminhamento').value }) ? '' : 'none'; };
    campo('encaminhamento').addEventListener('change', mostrarAcomp);
    // Ao escolher uma empresa que já é conta do CRM, traz o Nº GIAF (se ainda estiver vazio).
    campo('empresa_nome').addEventListener('change', () => {
      const c = L.contaCorrespondente({ empresa_nome: campo('empresa_nome').value }, this.contasLista);
      if (c && c.numero_giaf && !campo('codigo_giaf').value.trim()) campo('codigo_giaf').value = c.numero_giaf;
    });
    // Grava a lead (com o estado inicial do acompanhamento); devolve a gravada ou null se houve erro.
    const guardar = async () => {
      let novo = L.aplicarEstadoInicial(this.lerForm(raiz, l), L.primeiroEstado(this.d.listas));
      const erro = L.validar(novo);
      if (erro) { msg.textContent = erro; return null; }
      msg.textContent = '';
      try { const g = await this.gravar(L.paraGravar(novo)); App.formGuardado(raiz); return g; }
      catch (err) { console.error(err); msg.textContent = 'Não foi possível gravar: ' + (err.message || err); return null; }
    };
    botao('cancelar').addEventListener('click', () => Crm.fecharOuVoltar());
    botao('guardar').addEventListener('click', async () => {
      const b = botao('guardar'); b.disabled = true;   // um duplo clique não grava duas vezes
      try {
        const g = await guardar();
        if (!g) return;
        App.toast(l.id ? 'Lead guardada.' : `Lead ${L.codigo(g)} registada.`);
        Crm.fecharOuVoltar();
        this.aposMudanca();
      } finally { b.disabled = false; }
    });
    const bEl = botao('eliminar');
    if (bEl) bEl.addEventListener('click', async () => {
      if (!confirm('Eliminar esta lead? Não se pode desfazer. (Se só deixou de ter potencial, escolhe o encaminhamento "Sem potencial identificado".)')) return;
      try { await this.apagar(l.id); App.formGuardado(raiz); Crm.fecharOuVoltar(); this.aposMudanca(); }
      catch (err) { console.error(err); msg.textContent = 'Não foi possível eliminar: ' + (err.message || err); }
    });
    const bOp = raiz.querySelector('[data-ld-acao="criar-op"]');
    if (bOp) bOp.addEventListener('click', async () => {
      bOp.disabled = true;
      try {
        const g = await guardar();
        if (!g) return;
        await this.criarOportunidade(g);
      } finally { bOp.disabled = false; }
    });
    const bVer = raiz.querySelector('[data-ld-acao="abrir-op"]');
    if (bVer) bVer.addEventListener('click', () => Crm.abrirOportunidade(l.oportunidade_id));
  },
  // Abre o formulário de oportunidades já preenchido com a lead; ao criar, a lead fica ligada a ela.
  async criarOportunidade(lead) {
    const L = this.L();
    try { await Crm.carregar(); } catch (e) { App.toast('Não foi possível abrir o CRM: ' + ((e && e.message) || e)); return; }
    const conta = L.contaCorrespondente(lead, Crm.d.contas);
    const pre = L.paraOportunidade(lead);
    this.aposMudanca();
    Crm.abrirOportunidade(null, conta ? conta.id : '', Object.assign(pre, {
      aoCriar: async op => {
        await this.gravar(Object.assign({}, lead, { oportunidade_id: op.id }));
        this.aposMudanca();
      }
    }));
    if (!conta) App.toast('A empresa ainda não é uma conta do CRM: escolhe ou cria a conta na oportunidade.');
  },
  aposMudanca() { if (App.abaAtiva === 'leads') this.renderAba(); },

  // ============================ Separador ============================
  aoAbrir() { this.renderAba(); },
  async renderAba() {
    const el = document.getElementById('leadsCorpo');
    if (!el) return;
    this.ligarAba(el);
    if (!this.carregado) {
      el.innerHTML = '<p class="hint" style="padding:12px 0;">A carregar as leads…</p>';
      try { await this.carregar(); } catch (e) { el.innerHTML = `<p class="hint" style="color:var(--vermelho);padding:12px 0;">${escapeHtml(this.erro)}</p>`; return; }
    }
    this.desenharAba(el);
  },
  listaFiltrada() {
    const L = this.L(), o = this.ord, mult = o.dir === 'desc' ? -1 : 1;
    const valor = {
      id: l => l.numero || 0, data: l => l.data || '', empresa: l => l.empresa_nome, assunto: l => l.assunto, contacto: l => l.tipo_contacto, dep: l => l.departamento,
      oferta: l => l.oferta, enc: l => L.ENCAMINHAMENTOS[l.encaminhamento || ''], resp: l => this.nomePessoa(l.responsavel_id), prazo: l => l.prazo || '', estado: l => l.estado
    }[o.k] || (l => l.data || '');
    return L.filtrar(this.d.leads, this.filtros).sort((a, b) => {
      const va = valor(a), vb = valor(b);
      if (va === '' || vb === '') return va === '' && vb === '' ? 0 : (va === '' ? 1 : -1);
      return (typeof va === 'number' ? va - vb : String(va).localeCompare(String(vb), 'pt', { numeric: true, sensitivity: 'base' })) * mult;
    });
  },
  desenharAba(el) {
    const L = this.L(), f = this.filtros, hoje = this.hoje(), todas = this.d.leads, lista = this.listaFiltrada(), r = L.resumo(todas), o = this.ord;
    const th = (k, t) => `<th data-ld-ordenar="${k}"${o.k === k ? ` class="ord-${o.dir}"` : ''}>${t}</th>`;
    const filtroLista = (k, lista, rotulo) => `<label class="zoom-label">${rotulo} <select data-ld-filtro="${k}"><option value="">Todos</option>${this.opcoes(lista, f[k]).map(n => `<option value="${escapeAttr(n)}"${f[k] === n ? ' selected' : ''}>${escapeHtml(n)}</option>`).join('')}</select></label>`;
    const pessoasQue = campo => [...new Set(todas.map(l => l[campo]).filter(Boolean))].map(id => ({ id, nome: this.nomePessoa(id) || '—' })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    const opcPessoas = (campo, atual) => `<option value="">Todos</option>${pessoasQue(campo).map(p => `<option value="${escapeAttr(p.id)}"${atual === p.id ? ' selected' : ''}>${escapeHtml(p.nome)}</option>`).join('')}`;
    const encs = [['', 'Todos'], ['__acompanhamento', 'Em acompanhamento BDT'], ['__vazio', 'Por classificar'], ['sem_potencial', 'Sem potencial identificado'], ['para_avaliacao', 'Para avaliação BDT'], ['qualificada', 'Oportunidade qualificada']];
    const kpi = (n, t, extra) => `<div class="crm-kpi"${extra || ''}><b>${n}</b><span>${t}</span></div>`;
    el.innerHTML = `<div class="filters crm-barra">
        <label class="zoom-label">Encaminhamento <select data-ld-filtro="encaminhamento">${encs.map(([k, t]) => `<option value="${k}"${f.encaminhamento === k ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        ${filtroLista('estado', 'estado', 'Estado')}${filtroLista('mercado', 'mercado', 'Mercado')}${filtroLista('area_tecnica', 'area_tecnica', 'Área técnica')}
        ${filtroLista('oferta', 'oferta', 'Oferta')}${filtroLista('departamento', 'departamento', 'Departamento')}
        <label class="zoom-label">Responsável <select data-ld-filtro="resp">${opcPessoas('responsavel_id', f.resp)}</select></label>
        <label class="zoom-label">Registada por <select data-ld-filtro="registou">${opcPessoas('criado_por', f.registou)}</select></label>
        <label class="zoom-label">Pesquisar <input type="text" data-ld-filtro="texto" value="${escapeAttr(f.texto)}" placeholder="Empresa, contacto, assunto, ID…"></label>
        <span class="crm-barra-fim"><span class="hint">${lista.length} de ${todas.length}</span>
          ${App.souAdmin() ? `<button type="button" class="ib" data-ld-acao="listas" data-tip="Gerir as listas de escolha" aria-label="Gerir listas">${Icones.svg('list')}</button>` : ''}
          <button type="button" class="ib" data-ld-acao="excel" data-tip="Exportar as leads filtradas para Excel" aria-label="Exportar para Excel">${Icones.svg('download')}</button>
          <button type="button" class="ib ib-pri" data-ld-acao="nova" data-tip="Registar uma lead" aria-label="Nova lead">${Icones.svg('plus')}<span>Nova lead</span></button></span>
      </div>
      <div class="crm-kpis">
        ${kpi(r.registadas, 'registadas')}${kpi(r.porClassificar, 'por classificar')}${kpi(r.paraAvaliacao, 'para avaliação BDT')}${kpi(r.qualificadas, 'oportunidades qualificadas')}
        ${kpi(r.noAcompanhamento, 'em acompanhamento', ' data-ld-acao="so-acomp" style="cursor:pointer;" title="Mostrar só as que o BDT acompanha"')}${kpi(r.propostasEnviadas, 'propostas enviadas')}${kpi(r.ganhas, 'ganhas')}
      </div>
      ${lista.length ? `<div class="table-scroll"><table class="tabela-crud"><thead><tr>${th('id', 'ID')}${th('data', 'Data')}${th('empresa', 'Empresa')}${th('assunto', 'Assunto')}${th('contacto', 'Contacto')}${th('dep', 'Depart.')}${th('oferta', 'Oferta')}${th('enc', 'Encaminhamento')}${th('resp', 'Responsável')}${th('prazo', 'Prazo')}${th('estado', 'Estado')}</tr></thead><tbody>
        ${lista.map(l => `<tr class="crm-linha" data-ld-acao="abrir" data-id="${escapeAttr(l.id)}">
          <td>${escapeHtml(L.codigo(l))}</td><td>${this.data(l.data)}</td>
          <td><b>${escapeHtml(l.empresa_nome)}</b>${l.codigo_giaf ? `<br><span class="hint">GIAF ${escapeHtml(l.codigo_giaf)}</span>` : ''}</td>
          <td>${escapeHtml(l.assunto || '')}${l.necessidade ? `<br><span class="hint">${escapeHtml(l.necessidade.length > 90 ? l.necessidade.slice(0, 90) + '…' : l.necessidade)}</span>` : ''}</td>
          <td>${escapeHtml(l.tipo_contacto || '')}</td><td>${escapeHtml(l.departamento || '')}</td><td>${escapeHtml(l.oferta || '')}</td>
          <td>${this.htmlEncaminhamento(l)}${l.oportunidade_id ? ` <span class="hint" title="Tem oportunidade no CRM">${Icones.svg('check', 14)}</span>` : ''}</td>
          <td>${escapeHtml(this.nomePessoa(l.responsavel_id))}</td>
          <td>${l.prazo ? (L.atrasada(l, hoje) ? `<span class="crm-atrasada">${Icones.svg('alert-triangle', 14)} ${this.data(l.prazo)}</span>` : this.data(l.prazo)) : ''}</td>
          <td>${escapeHtml(l.estado || '')}</td></tr>`).join('')}</tbody></table></div>`
        : Crm.vazioHtml(todas.length ? 'Nenhuma lead com estes filtros.' : 'Ainda não há leads. Regista a primeira em "Nova lead".')}`;
  },
  ligarAba(el) {
    if (el._ldLigado) return;
    el._ldLigado = true;
    const filtro = ev => {
      const c = ev.target.closest('[data-ld-filtro]');
      if (!c) return;
      const k = c.dataset.ldFiltro;
      this.filtros[k] = c.value;
      const pos = c.selectionStart;
      this.desenharAba(el);
      if (c.tagName === 'INPUT' && c.type === 'text') {
        const novo = el.querySelector(`[data-ld-filtro="${k}"]`);
        if (novo) { novo.focus(); try { novo.setSelectionRange(pos, pos); } catch (e) { /* sem seleção */ } }
      }
    };
    el.addEventListener('change', ev => { if (!(ev.target.tagName === 'INPUT' && ev.target.type === 'text')) filtro(ev); });
    el.addEventListener('input', ev => { if (ev.target.tagName === 'INPUT' && ev.target.type === 'text') filtro(ev); });
    el.addEventListener('click', ev => {
      const th = ev.target.closest('[data-ld-ordenar]');
      if (th) {
        const k = th.dataset.ldOrdenar;
        if (this.ord.k === k) this.ord.dir = this.ord.dir === 'asc' ? 'desc' : 'asc'; else this.ord = { k, dir: 'asc' };
        this.desenharAba(el);
        return;
      }
      const b = ev.target.closest('[data-ld-acao]');
      if (!b) return;
      const a = b.dataset.ldAcao;
      if (a === 'nova') this.abrir(null);
      else if (a === 'abrir') this.abrir(b.dataset.id);
      else if (a === 'so-acomp') { this.filtros.encaminhamento = this.filtros.encaminhamento === '__acompanhamento' ? '' : '__acompanhamento'; this.desenharAba(el); }
      else if (a === 'excel') this.exportar();
      else if (a === 'listas') this.abrirListas();
    });
  },

  // ============================ Excel ============================
  async exportar() {
    const lista = this.listaFiltrada();
    if (!lista.length) { App.toast('Não há leads para exportar com estes filtros.'); return; }
    try {
      const L = this.L(), hoje = this.hoje(), { cab, linhas: dados } = L.paraExcel(lista, id => this.nomePessoa(id));
      const b = { borda: 'fina' };
      const linhas = [
        { altura: 24, celulas: [{ v: 'Leads BDT', e: { negrito: true, tam: 14 }, colspan: 6 }] },
        { altura: 16, celulas: [{ v: `Exportado em ${CrmLogica.data(hoje)} · ${lista.length} lead(s)`, e: { cor: '666666' }, colspan: 8 }] },
        { altura: 8, celulas: [] },
        { altura: 32, celulas: cab.map(t => ({ v: t, e: { negrito: true, fundo: 'DCE8F3', borda: 'fina', quebra: true, alinha: 'center' } })) }
      ];
      dados.forEach((r, i) => linhas.push({ altura: 18, celulas: r.map(x => ({ v: x, e: Object.assign({ fundo: i % 2 ? 'F7F9FC' : null }, b) })) }));
      const spec = {
        nome: 'Leads', paisagem: true,
        larguras: [11, 11, 28, 12, 22, 26, 18, 16, 26, 28, 40, 28, 26, 22, 24, 20, 24, 12, 34, 20, 24, 11, 18, 30],
        congelar: { linhas: 4, colunas: 3 },
        autofiltro: { linha: 4, de: 0, ate: cab.length - 1, ultimaLinha: 4 + dados.length },
        linhas
      };
      const blob = await XlsxEstilo.gerar(spec, JSZip, 'blob');
      App.descarregarBlob(blob, `leads_bdt_${hoje}.xlsx`);
      App.toast(`${lista.length} lead(s) exportada(s) para Excel.`);
    } catch (err) { console.error(err); App.toast('Erro ao gerar o Excel: ' + err.message); }
  },

  // ============================ Listas de escolha (Administrador) ============================
  // Cada alteração grava logo. Mudar o nome de uma opção atualiza também as leads que a usam (guardam o texto escolhido).
  abrirListas(listaAtiva) {
    if (!App.souAdmin()) return;
    const L = this.L(), chave = listaAtiva || this._listaAtiva || 'tipo_contacto';
    this._listaAtiva = chave;
    const itens = this.d.listas.filter(x => x.lista === chave).sort((a, b) => (a.ordem - b.ordem) || a.nome.localeCompare(b.nome, 'pt'));
    const emUso = nome => this.d.leads.filter(l => l[L.LISTAS[chave].campo] === nome).length;
    const html = `<div class="ld-listas">
      <p class="pagina-sub" style="margin-top:0;">As opções de cada lista de escolha. <b>Desativar</b> tira a opção das escolhas novas mas mantém-na nas leads que já a usam. Mudar o nome atualiza também essas leads.</p>
      <label>Lista <select data-ld-lista="escolher">${Object.entries(L.LISTAS).map(([k, x]) => `<option value="${k}"${k === chave ? ' selected' : ''}>${escapeHtml(x.rotulo)}</option>`).join('')}</select></label>
      <div class="table-scroll"><table class="tabela-crud"><thead><tr><th>Opção</th><th>Em uso</th><th>Ativa</th><th></th></tr></thead><tbody>
        ${itens.map((x, i) => `<tr><td><input type="text" data-ld-lista="nome" data-id="${escapeAttr(x.id)}" value="${escapeAttr(x.nome)}" autocomplete="off"></td>
          <td>${emUso(x.nome) || '<span class="hint">—</span>'}</td>
          <td><input type="checkbox" data-ld-lista="ativo" data-id="${escapeAttr(x.id)}"${x.ativo !== false ? ' checked' : ''}></td>
          <td style="white-space:nowrap;"><button type="button" class="ib" data-ld-lista="subir" data-id="${escapeAttr(x.id)}" aria-label="Subir"${i === 0 ? ' disabled' : ''}>${Icones.svg('arrow-up')}</button>
            <button type="button" class="ib" data-ld-lista="descer" data-id="${escapeAttr(x.id)}" aria-label="Descer"${i === itens.length - 1 ? ' disabled' : ''}>${Icones.svg('arrow-down')}</button>
            ${emUso(x.nome) ? '' : `<button type="button" class="ib" data-ld-lista="apagar" data-id="${escapeAttr(x.id)}" aria-label="Apagar">${Icones.svg('trash')}</button>`}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="row-2" style="margin-top:8px;"><label>Nova opção <input type="text" data-ld-lista="nova" placeholder="Escreve e carrega em Acrescentar" autocomplete="off"></label>
        <label style="align-self:end;"><button type="button" class="btn btn-sm" data-ld-lista="acrescentar">Acrescentar</button></label></div>
      <p class="hint" data-ld-lista-msg style="color:var(--vermelho);"></p>
      <div class="crm-acoes-form"><button type="button" class="btn" data-ld-lista="fechar">Fechar</button></div></div>`;
    Crm.abrir('Listas de escolha das leads', html, false, null, true);
    this.ligarListas(Crm.corpo());
  },
  ligarListas(raiz) {
    // O corpo da janela é o mesmo elemento de cada vez que a lista se redesenha: os ouvintes põem-se uma só vez.
    if (raiz._ldListasLigado) return;
    raiz._ldListasLigado = true;
    const L = this.L(), msg = t => { const m = raiz.querySelector('[data-ld-lista-msg]'); if (m) m.textContent = t || ''; };
    const reabrir = () => { this.abrirListas(this._listaAtiva); this.aposMudanca(); };
    const guardar = async (id, mudancas) => {
      const { data, error } = await supabaseClient.from(this.TABELA_LISTAS).update(mudancas).eq('id', id).select().single();
      if (error) throw error;
      const i = this.d.listas.findIndex(x => x.id === id);
      if (i >= 0) this.d.listas[i] = data;
      return data;
    };
    raiz.addEventListener('change', async ev => {
      const c = ev.target.closest('[data-ld-lista]');
      if (!c) return;
      const a = c.dataset.ldLista;
      try {
        if (a === 'escolher') { this.abrirListas(c.value); return; }
        const item = this.d.listas.find(x => x.id === c.dataset.id);
        if (!item) return;
        if (a === 'ativo') { await guardar(item.id, { ativo: c.checked }); reabrir(); }
        else if (a === 'nome') {
          const novo = c.value.trim();
          if (!novo || novo === item.nome) { c.value = item.nome; return; }
          if (this.d.listas.some(x => x.lista === item.lista && x.id !== item.id && x.nome === novo)) { msg('Já existe uma opção com esse nome.'); c.value = item.nome; return; }
          const campo = L.LISTAS[item.lista].campo, velho = item.nome;
          await guardar(item.id, { nome: novo });
          const { error } = await supabaseClient.from(this.TABELA).update({ [campo]: novo }).eq(campo, velho);
          if (error) throw error;
          this.d.leads.forEach(l => { if (l[campo] === velho) l[campo] = novo; });
          reabrir();
        }
      } catch (err) { console.error(err); msg('Não foi possível gravar: ' + (err.message || err)); }
    });
    raiz.addEventListener('click', async ev => {
      const b = ev.target.closest('button[data-ld-lista]');
      if (!b) return;
      const a = b.dataset.ldLista, chave = this._listaAtiva;
      try {
        if (a === 'fechar') { App.fecharModal(); return; }
        if (a === 'acrescentar') {
          const campo = raiz.querySelector('[data-ld-lista="nova"]'), nome = campo.value.trim();
          if (!nome) return;
          if (this.d.listas.some(x => x.lista === chave && x.nome === nome)) { msg('Já existe uma opção com esse nome.'); return; }
          const ordem = Math.max(-1, ...this.d.listas.filter(x => x.lista === chave).map(x => x.ordem)) + 1;
          const { data, error } = await supabaseClient.from(this.TABELA_LISTAS).insert({ lista: chave, nome, ordem }).select().single();
          if (error) throw error;
          this.d.listas.push(data); reabrir(); return;
        }
        const itens = this.d.listas.filter(x => x.lista === chave).sort((x, y) => (x.ordem - y.ordem) || x.nome.localeCompare(y.nome, 'pt'));
        const i = itens.findIndex(x => x.id === b.dataset.id);
        if (i < 0) return;
        if (a === 'apagar') {
          if (!confirm(`Apagar a opção "${itens[i].nome}"? (Nenhuma lead a usa.)`)) return;
          const { error } = await supabaseClient.from(this.TABELA_LISTAS).delete().eq('id', itens[i].id);
          if (error) throw error;
          this.d.listas = this.d.listas.filter(x => x.id !== itens[i].id); reabrir(); return;
        }
        const j = a === 'subir' ? i - 1 : i + 1;
        if (j < 0 || j >= itens.length) return;
        // Renumera a lista toda (as ordens iniciais podem repetir-se) e troca as duas vizinhas.
        const nova = itens.slice(); [nova[i], nova[j]] = [nova[j], nova[i]];
        for (let k = 0; k < nova.length; k++) if (nova[k].ordem !== k) await guardar(nova[k].id, { ordem: k });
        reabrir();
      } catch (err) { console.error(err); msg('Não foi possível gravar: ' + (err.message || err)); }
    });
  }
};
