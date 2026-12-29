// Orçamento novo, em cartões (regras em orcamento-cartoes-logica.js). Usa as mesmas secções, contas e gravação do editor (orcamentos.js);
// muda só a forma de o preencher. Depois de guardado e fechado, o orçamento abre no editor completo.
Object.assign(Orc, {
  cartao: null,   // cartão aberto; null = editor completo
  criar: null,    // { tipo, contaId, opId, visitados, gravado }

  // Sem proposta: começa pelo tipo. Com proposta (aberto a partir dela) começa logo no conteúdo.
  async abrirCartoes(proposta, tipo, daLista) {
    if (this.indisponivel) { App.toast(this.indisponivel); return; }
    if (!Crm.podeEditar()) { App.toast('Só podes consultar o CRM.'); return; }
    try {
      const op = proposta && Crm.idx.op.get(proposta.oportunidade_id);
      this.criar = { tipo: tipo || '', contaId: (op && op.conta_id) || '', opId: op ? op.id : '', semConta: !!op && !op.conta_id, visitados: new Set() };
      this.edOp = {}; this.daLista = !!daLista; this.sujo = false; this.proposta = proposta || null;
      this.atual = proposta && tipo ? await this.conteudoNovo(proposta, tipo) : null;
      this.areaAtiva = this.atual && this.atual.areas[0] ? this.atual.areas[0].id : null;
      this.cartao = this.atual ? OrcCartoesLogica.primeiroDoConteudo(tipo) : 'tipo';
      if (this.atual) ['tipo', 'proposta'].forEach(c => this.criar.visitados.add(c));
      Crm.abrir('Novo orçamento', '<div id="orcEditor"></div>', true);
      App._modalAlteracoes = () => this.sujo;
      App.els.modal.classList.add('modal-orc');
      this.ligarEventos();
      this.ligarCartoes();
      this.render();
    } catch (err) { App.toast(this.msgErro(err)); }
  },
  faltasCartoes() {
    const c = this.criar;
    return OrcCartoesLogica.faltas({ tipo: c.tipo, contaId: c.contaId || c.semConta, opId: c.opId, propostaId: this.proposta && this.proposta.id, orc: this.atual });
  },
  // Oportunidades a que se pode juntar um orçamento deste tipo: em curso, ou ganhas ainda por regularizar.
  opsParaOrcamento() {
    return Crm.d.oportunidades.filter(o => o.conta_id && OrcCartoesLogica.serve(this.criar.tipo, Crm.ehCandidatura(o)) && Crm.podeAlterarOp(o)
      && (CrmLogica.categoriaDe(o, Crm.idx.etapa) === 'aberta' || (Crm.opGanha(o) && !Crm.ganhaComAceite(o)))).sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt'));
  },
  propostasParaOrcamento(opId) { return Crm.d.propostas.filter(p => p.oportunidade_id === opId && !['rejeitada', 'anulada', 'expirada'].includes(p.estado)).sort((a, b) => b.versao - a.versao); },

  ligarCartoes() {
    const corpo = App.els.modalCorpo;
    if (corpo._orcCartoesLigado) return;
    corpo._orcCartoesLigado = true;
    corpo.addEventListener('click', ev => {
      const b = ev.target.closest('[data-orc-cartao]');
      if (!b || !this.cartao) return;
      const [acao, x] = b.dataset.orcCartao.split('|');
      if (acao === 'ir') this.irParaCartao(x);
      else if (acao === 'tipo') this.escolherTipo(x);
      else if (acao === 'nova-proposta') { if (!this.sujo || confirm('Criar a proposta fecha este orçamento, que ainda não está guardado. Continuar?')) Crm.abrirNovaProposta(this.criar.opId); }
      else if (acao === 'fechar') this.voltar();
    });
    corpo.addEventListener('change', ev => {
      const c = ev.target.closest('[data-orc-escolha]');
      if (!c || !this.cartao) return;
      if (c.dataset.orcEscolha === 'dep') {   // cartão Departamentos: só muda a lista de áreas
        this.criar.depArea = c.value; this.render();
        const area = App.els.modalCorpo.querySelector('[data-orc="nova-area"]');
        if (area && !area.disabled) area.focus();
        return;
      }
      this.escolherProposta(c.dataset.orcEscolha, c.value);
    });
  },
  irParaCartao(id) {
    if (!id || id === this.cartao) return;
    this.criar.visitados.add(this.cartao);
    this.cartao = id;
    this.render();
    App.els.modalCorpo.scrollTop = 0;
  },
  async escolherTipo(tipo) {
    const c = this.criar;
    if (c.gravado) return;
    if (tipo !== c.tipo) {
      if (this.atual && this.sujo && !confirm('Mudar o tipo apaga o que já preencheste neste orçamento. Continuar?')) return;
      c.tipo = tipo; this.atual = null; this.sujo = false;
      if (c.opId && !OrcCartoesLogica.serve(tipo, Crm.ehCandidatura(Crm.idx.op.get(c.opId)))) { c.contaId = c.opId = ''; c.semConta = false; this.proposta = null; }
      if (this.proposta && !(await this.ligarProposta(this.proposta))) return;
    }
    this.irParaCartao('proposta');
  },
  async escolherProposta(campo, valor) {
    const c = this.criar;
    if (c.gravado) return;
    c.semConta = false;
    if (campo === 'conta') { c.contaId = valor; const ops = this.opsParaOrcamento().filter(o => o.conta_id === valor); c.opId = valor && ops.length === 1 ? ops[0].id : ''; }
    if (campo === 'op') c.opId = valor;
    const ps = c.opId ? this.propostasParaOrcamento(c.opId) : [];
    const p = (campo === 'proposta' ? ps.find(x => x.id === valor) : ps[0]) || null;
    if (p) await this.ligarProposta(p); else this.proposta = null;   // o que já se preencheu fica, à espera da proposta
    this.render();
  },
  // Já se escreveu alguma coisa: o conteúdo mantém-se e muda só de proposta. Senão, prepara-se de novo (as áreas vêm da oportunidade).
  async ligarProposta(p) {
    try {
      if (this.atual && this.sujo) { this.atual.proposta_id = p.id; this.atual.versao = OrcLogica.proximaVersao(this.d.resumos, p.id); }
      else { this.atual = await this.conteudoNovo(p, this.criar.tipo); this.areaAtiva = (this.atual.areas[0] || {}).id || null; }
      this.proposta = p;
      return true;
    } catch (err) { App.toast(this.msgErro(err)); return false; }
  },

  // ============================ Ecrã ============================
  renderCartoes() {
    const el = document.getElementById('orcEditor'), L = OrcCartoesLogica, c = this.criar, o = this.proposta ? this.atual : null;
    if (!el) return;
    const faltas = this.faltasCartoes(), lista = L.cartoes(c.tipo);
    // Sem proposta não há conteúdo para preencher: fica-se nos dois primeiros cartões.
    const aberto = id => o || id === 'tipo' || id === 'proposta';
    if (!aberto(this.cartao)) this.cartao = 'proposta';
    const atual = lista.find(x => x.id === this.cartao) || lista[0], ultimo = !L.vizinho(c.tipo, atual.id, 1), seguinte = L.vizinho(c.tipo, atual.id, 1), anterior = L.vizinho(c.tipo, atual.id, -1);
    this._modoFinanciado = !!o && OrcLogica.porFinanciamento(o);
    const passo = (x, i) => {
      const n = x.seccao ? L.linhasDe(o, x.seccao) : 0, falta = faltas.some(f => f.cartao === x.id), visto = c.visitados.has(x.id), eAtual = x.id === atual.id;
      const nota = n ? `${n} ${n === 1 ? 'linha' : 'linhas'}` : x.obrigatorio ? '' : 'opcional';
      return `<button type="button" class="crm-passo${eAtual ? ' ativo' : visto && falta ? ' falta' : !falta && (n || (visto && x.obrigatorio)) ? ' feito' : ''}"${eAtual ? ' aria-current="step"' : ''} data-orc-cartao="ir|${x.id}"${aberto(x.id) ? '' : ' disabled title="Escolhe primeiro a proposta"'}>
        <span class="crm-passo-n">${i + 1}</span><span>${escapeHtml(x.nome)}${nota ? ` <small>${nota}</small>` : ''}</span></button>`;
    };
    el.innerHTML = `<div class="crm-cartoes orc-cartoes">
      <div class="crm-cartoes-passos">${lista.map(passo).join('')}</div>
      ${o ? `<p class="hint" style="margin:0 0 10px;">${this.htmlOndeEsta(o)}</p>` : ''}
      <div class="orc-corpo"><div class="orc-principal">${this.htmlCartao(atual, o)}</div>
        <div class="orc-lateral" id="orcLateral">${o ? `${this.htmlResumo(o)}<div id="orcAvisos">${this.htmlAvisos(o)}</div>` : '<div class="orc-res"><p class="hint" style="margin:0;">O resumo do orçamento aparece aqui assim que escolheres a proposta.</p></div>'}</div></div>
      <div class="crm-acoes-form orc-botoes barra-guardar${this.sujo ? ' form-alterado' : ''}">
        <span class="crm-cartoes-faltas">${faltas.length ? 'Falta: ' + faltas.map(f => `<button type="button" class="crm-falta" data-orc-cartao="ir|${f.cartao}">${escapeHtml(f.texto)}</button>`).join('') : ''}</span>
        <button type="button" class="btn" data-orc-cartao="ir|${anterior}"${anterior ? '' : ' disabled'}>Anterior</button>
        ${ultimo ? this.htmlBotoesFinais(faltas.length > 0) : `<button type="button" class="btn btn-primary" data-orc-cartao="ir|${seguinte}"${aberto(seguinte) ? '' : ' disabled'}>Seguinte</button>`}
      </div></div>`;
  },
  htmlOndeEsta(o) {
    const { op, conta } = this.contexto(), r = this.d.resumos.find(x => x.id === o.id);
    return `${escapeHtml(conta.nome || 'Sem cliente')} · ${escapeHtml(op.titulo || '—')} · ${Crm.nomeProposta(op.id)} ${escapeHtml(this.proposta.referencia_giaf || 'v' + this.proposta.versao)} · orçamento v${o.versao}
      ${this.criar.gravado ? `${r && OrcLogica.ehAtivo(r, this.resumosDaProposta(o.proposta_id)) ? '<span class="crm-estado orc-ativo">Ativo</span> ' : ''}<span class="crm-estado orc-estado-rascunho">Rascunho</span>` : ''}`;
  },
  // As outras funções ficam à vista, mas paradas: usam-se no orçamento já guardado.
  htmlBotoesFinais(falta) {
    const dis = falta ? ' disabled' : '', parado = r => `<button type="button" class="btn" disabled title="Disponível ao abrir o orçamento já guardado">${r}</button>`;
    return `<button type="button" class="btn btn-primary" data-orc-acao="guardar" data-guardar${dis}>Guardar</button>
      <button type="button" class="btn" data-orc-acao="excel"${dis} title="Só a parte para o cliente: sem margem, custos específicos nem valores/hora">${Icones.svg('download', 14)} Excel Cliente</button>
      <button type="button" class="btn" data-orc-acao="excel-interno"${dis} title="Orçamento completo para uso interno. Nunca o envies ao cliente.">${Icones.svg('download', 14)} Excel CITEVE</button>
      ${this.criar.gravado ? '<button type="button" class="btn" data-orc-cartao="fechar">Fechar</button>' : ''}
      ${['Enviar ao cliente', 'Marcar como enviado (sem email)', 'Validar (adjudicado)', 'Atualizar valores/hora', 'Proposta Word (DG015)', 'Eliminar'].map(parado).join('')}`;
  },
  htmlCartao(x, o) {
    if (x.id === 'tipo') return this.htmlCartaoTipo();
    if (x.id === 'proposta') return this.htmlCartaoProposta();
    if (x.id === 'areas') return this.htmlCartaoAreas(o);
    if (x.id === 'outros') return this.htmlCartaoOutros(o);
    const area = o.areas.find(a => a.id === this.areaAtiva) || o.areas[0];
    if (!area) return '<p class="hint">Escolhe primeiro um departamento, no cartão Departamentos.</p>';
    this.areaAtiva = area.id;
    return `${x.seccao === 'acao' ? '' : `<div class="orc-abas">${o.areas.map(a => { const n = a.linhas.filter(l => l.seccao === x.seccao).length;
      return `<button type="button" class="chip-projeto${a.id === area.id ? ' ativo' : ''}" data-orc-acao="aba|${a.id}">${escapeHtml(a.nome || 'Área')}${n ? ` (${n})` : ''}</button>`; }).join('')}</div>`}
      ${this.htmlSeccao(area, OrcLogica.SECCOES.find(s => s.k === x.seccao), true, o)}`;
  },
  htmlCartaoTipo() {
    const c = this.criar, op = c.opId && Crm.idx.op.get(c.opId), pode = op ? OrcCartoesLogica.tiposDaOp(Crm.ehCandidatura(op)) : null;
    return `<div class="orc-tipos">${OrcCartoesLogica.TIPOS.map(t => `<button type="button" class="orc-tipo${t.id === c.tipo ? ' ativo' : ''}" aria-pressed="${t.id === c.tipo}" data-orc-cartao="tipo|${t.id}"${c.gravado || (this.proposta && !pode.includes(t.id)) ? ' disabled' : ''}>
      <b>${escapeHtml(t.nome)}</b><span>${escapeHtml(t.texto)}</span></button>`).join('')}</div>
      ${c.gravado ? '<p class="hint">O orçamento já está guardado: o tipo e a proposta não mudam.</p>' : op ? `<p class="hint">${Crm.ehCandidatura(op) ? 'Uma oportunidade de I&amp;D só tem orçamentos de I&amp;D.' : 'Uma oportunidade de serviços tem orçamentos de Serviços ou da Academia.'}</p>` : ''}`;
  },
  htmlCartaoProposta() {
    const c = this.criar, dis = c.gravado ? ' disabled' : '';
    if (!c.tipo) return '<p class="hint">Escolhe primeiro o tipo de orçamento.</p>';
    const ops = this.opsParaOrcamento(), escolhida = Crm.idx.op.get(c.opId);
    if (escolhida && !ops.includes(escolhida)) ops.push(escolhida);   // aberto a partir da proposta
    const ids = new Set(ops.map(o => o.conta_id)), contas = Crm.contasOrdenadas().filter(x => ids.has(x.id));
    const ps = c.opId ? this.propostasParaOrcamento(c.opId) : [];
    if (this.proposta && !ps.some(p => p.id === this.proposta.id)) ps.push(this.proposta);
    const sel = (campo, rotulo, lista, valor, nome, vazio, parado) => `<label><span class="rotulo-campo"><span class="obrig">*</span> ${rotulo}</span><select data-orc-escolha="${campo}"${parado ? ' disabled' : dis}>${Crm.opcoes(lista, valor, nome, vazio)}</select></label>`;
    return `<div class="row-2">
        ${sel('conta', 'Cliente', contas, c.contaId, x => x.nome, 'Seleciona…')}
        ${sel('op', 'Oportunidade', ops.filter(o => (c.contaId || c.semConta) && (o.conta_id || '') === c.contaId), c.opId, x => x.titulo, c.contaId ? 'Seleciona…' : 'Escolhe primeiro o cliente')}
      </div>
      <div class="row-2">${sel('proposta', 'Proposta', ps, this.proposta ? this.proposta.id : '', p => `${p.referencia_giaf || 'sem referência'} · v${p.versao} · ${Crm.ESTADOS_PROPOSTA[p.estado] || p.estado}`, c.opId ? (ps.length ? 'Seleciona…' : 'Sem propostas') : 'Escolhe primeiro a oportunidade', !ps.length)}<span></span></div>
      ${!contas.length && !c.semConta ? '<p class="hint">Não há oportunidades deste tipo, com cliente, que possas alterar.</p>' : ''}
      ${c.opId && !ps.length ? `<p class="hint" style="color:var(--vermelho);">Esta oportunidade ainda não tem uma ${Crm.nomeProposta(c.opId)} em aberto.</p><button type="button" class="btn btn-sm" data-orc-cartao="nova-proposta">+ Criar ${Crm.nomeProposta(c.opId)}</button>` : ''}`;
  },
  htmlCartaoAreas(o) {
    // Primeiro o departamento e depois a área. O departamento fica escolhido, para se juntarem várias áreas dele seguidas.
    const grupos = OrcCartoesLogica.areasPorDepartamento(App.state.equipas, App.state.departamentos, o.areas.map(a => a.equipa_id));
    const dep = grupos.find(g => g.id === this.criar.depArea) || null;
    const nomeDep = a => { const e = App.state.equipas.find(x => x.id === a.equipa_id), d = e && App.state.departamentos.find(x => x.id === e.departamentoId); return d ? d.nome : ''; };
    return `${o.areas.length ? `<div class="crm-lista">${o.areas.map(a => `<div class="crm-item crm-item-linha"><span class="crm-item-texto"><b>${escapeHtml(a.nome || 'Área')}</b>${nomeDep(a) ? ` <span class="hint">${escapeHtml(nomeDep(a))}</span>` : ''}</span>
        <button type="button" class="btn btn-sm btn-danger" data-orc-acao="rm-area|${a.id}">Remover</button></div>`).join('')}</div>` : '<p class="hint">Junta pelo menos uma área.</p>'}
      <div class="row-2" style="max-width:700px;margin-top:10px;">
        <label>Departamento <select data-orc-escolha="dep">${Crm.opcoes(grupos, dep ? dep.id : '', g => g.nome, 'Seleciona…')}</select></label>
        <label>Juntar área <select data-orc="nova-area"${dep ? '' : ' disabled'}>${Crm.opcoes(dep ? dep.areas : [], '', e => e.nome, dep ? 'Seleciona…' : 'Escolhe primeiro o departamento')}</select></label></div>
      ${this.criar.tipo === 'id' ? `<div class="row-2" style="margin-top:10px;">
        <label>Taxa de financiamento (%) <input type="number" min="1" max="200" step="any" data-orc="cab|taxa_financiamento" value="${escapeAttr(o.taxa_financiamento || '')}" placeholder="Ex.: 85"></label>
        <label>Taxa de ocupação prevista (%) <input type="number" min="1" max="100" step="any" data-orc="cab|taxa_alocacao" value="${escapeAttr(o.taxa_alocacao || '')}" placeholder="100"></label></div>` : ''}`;
  },
  htmlCartaoOutros(o) {
    return `<div class="row-2">
        <label>Título / descrição da versão <input type="text" data-orc="cab|titulo" value="${escapeAttr(o.titulo || '')}" placeholder="Ex.: Opção A — 3 sessões"></label>
        <label>Validade da proposta (dias) <input type="number" min="1" data-orc="cab|validade_dias" value="${escapeAttr(o.validade_dias)}"></label></div>
      ${OrcLogica.ehAcademia(o) ? '' : `<h4 class="crm-h">Custos específicos <span class="hint">(repartidos pelas rubricas na vista do cliente)</span></h4>
      ${o.areas.map(a => `<label style="max-width:340px;">${escapeHtml(a.nome || 'Área')} (€) <input type="number" step="any" min="0" class="orc-num" data-orc="area|${a.id}|custos_especificos" value="${escapeAttr(a.custos_especificos || '')}" placeholder="0"></label>`).join('')}`}
      <label style="margin-top:10px;">Notas internas <textarea rows="4" data-orc="cab|notas">${escapeHtml(o.notas || '')}</textarea></label>`;
  }
});
