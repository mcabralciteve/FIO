// Departamento, serviço(s) e mercado nas oportunidades (interface). Regras puras em crm-catalogos-logica.js;
// as tabelas são supabase/crm/crm_servicos_mercados.sql. Sem esse SQL (Crm.temCatalogos === false) nada disto aparece e a
// oportunidade grava-se como antes.
//   1) campos no formulário da oportunidade (htmlCampos / ligarCampos / lerCampos);
//   2) editor das listas, só para o Administrador, em Configurações → Comercial (renderParametros).
// Os botões do editor usam data-cat-* (e só o Administrador os vê).
const CrmCatalogos = {
  TABELAS: { servicos: 'crm_servicos', mercados: 'crm_mercados', opServicos: 'crm_oportunidade_servicos' },
  L: CrmCatalogosLogica,

  ativo() { return Crm.temCatalogos === true; },
  departamentos() { return (App.state.departamentos || []).slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt')); },

  // ============================ Serviços de uma oportunidade (escolha múltipla) ============================
  // Ligações em Crm.d.opServicos (supabase/crm/crm_oportunidade_servicos.sql); Crm.temServicosMulti === false se a tabela não existir.
  servicosDaOp(o) { return this.L.servicosDaOp(Crm.d.opServicos, o); },
  // Grava as ligações da oportunidade: só acrescenta/remove a diferença.
  async gravarServicos(opId, novosIds) {
    if (Crm.temServicosMulti === false) return;
    const atuais = Crm.d.opServicos.filter(l => l.oportunidade_id === opId).map(l => l.servico_id);
    const dif = this.L.diferencaServicos(atuais, novosIds);
    if (dif.remover.length) {
      const { error } = await supabaseClient.from(this.TABELAS.opServicos).delete().eq('oportunidade_id', opId).in('servico_id', dif.remover);
      if (error) throw error;
      Crm.d.opServicos = Crm.d.opServicos.filter(l => !(l.oportunidade_id === opId && dif.remover.includes(l.servico_id)));
    }
    if (dif.adicionar.length) {
      const linhas = dif.adicionar.map(servico_id => ({ oportunidade_id: opId, servico_id }));
      const { error } = await supabaseClient.from(this.TABELAS.opServicos).upsert(linhas);
      if (error) throw error;
      Crm.d.opServicos = Crm.d.opServicos.concat(linhas);
    }
  },
  // Nomes dos serviços, para fichas e listas.
  nomesServicos(o) {
    return this.servicosDaOp(o).map(id => (Crm.d.servicos.find(s => s.id === id) || {}).nome).filter(Boolean);
  },

  // ============================ Campos na oportunidade ============================
  htmlCampos(o) {
    if (!this.ativo()) return '';
    const nova = !o.id, obrig = nova ? '<span class="obrig">*</span> ' : '';
    const dep = this.L.departamentoDaOp(o, App.state.equipas);
    // Ordem de preenchimento: Departamento, depois a Área (opcional, só as desse departamento) e só depois os Serviços.
    return `<div id="opCatalogos"><div class="row-2">
        <label><span class="rotulo-campo">${obrig}Departamento</span><select id="opDepartamento">${Crm.opcoes(this.departamentos(), dep, d => d.nome, 'Seleciona…')}</select></label>
        <label${Crm.temPrevisao === false ? ' hidden' : ''}><span class="rotulo-campo">Área responsável <span class="nota">(opcional)</span></span><select id="opEquipaPrev"${Crm.temPrevisao === false ? ' disabled' : ''}><option value="">Sem área</option>${this.L.areasDoDepartamento(App.state.equipas, dep, o.equipa_id).map(e => `<option value="${escapeAttr(e.id)}"${e.id === o.equipa_id ? ' selected' : ''}>${escapeHtml(e.nome)}</option>`).join('')}</select></label>
      </div><div class="row-2">
        <div class="crm-servicos-campo"><span class="rotulo-campo">${obrig}Serviços <span class="nota">(podes escolher vários)</span></span><div id="opServicos" class="crm-servicos-lista"></div></div>
        <label><span class="rotulo-campo">${obrig}Mercado</span><select id="opMercado">${Crm.opcoes(this.L.mercadosEscolhiveis(Crm.d.mercados, o.mercado_id), o.mercado_id, m => m.nome + (m.ativo === false ? ' (inativo)' : ''), 'Seleciona…')}</select></label>
      </div></div>`;
  },
  // Serviço depende do departamento; a Área responsável (equipa) também se restringe ao departamento escolhido.
  ligarCampos(m, o) {
    const selDep = m.querySelector('#opDepartamento'), caixaServ = m.querySelector('#opServicos');
    if (!selDep || !caixaServ) return;
    const marcados = () => Array.from(caixaServ.querySelectorAll('input[type=checkbox]:checked')).map(c => c.value);
    const preencherServicos = escolhidos => {
      const lista = this.L.servicosEscolhiveis(Crm.d.servicos, selDep.value, escolhidos);
      caixaServ.innerHTML = !selDep.value ? '<span class="hint">Escolhe primeiro o departamento.</span>'
        : (lista.length ? lista.map(s => `<label class="crm-servico-opt"><input type="checkbox" value="${escapeAttr(s.id)}"${escolhidos.includes(s.id) ? ' checked' : ''}> ${escapeHtml(s.nome)}${s.ativo === false ? ' (inativo)' : ''}</label>`).join('')
          : '<span class="hint">Este departamento ainda não tem serviços.</span>');
    };
    // O Mercado herda o da conta enquanto ninguém o escolher à mão.
    const selMerc = m.querySelector('#opMercado'), selConta = m.querySelector('#opConta');
    if (selMerc && selConta) {
      selMerc.addEventListener('change', ev => { if (ev.isTrusted) selMerc.dataset.manual = '1'; });
      selConta.addEventListener('change', () => {
        if (selMerc.dataset.manual === '1' || o.id) return;
        const herdado = this.L.mercadoHerdado(Crm.idx.conta.get(selConta.value), Crm.d.mercados);
        if (herdado) selMerc.value = herdado;
      });
    }
    // limpar: ao mudar de departamento, a área que não pertence ao novo sai (a Área é opcional).
    const preencherAreas = (limpar) => {
      const selArea = m.querySelector('#opEquipaPrev');
      if (!selArea) return;
      const atual = limpar ? this.L.areaAposMudarDepartamento(App.state.equipas, selArea.value, selDep.value) : selArea.value;
      const areas = this.L.areasDoDepartamento(App.state.equipas, selDep.value, atual);
      selArea.innerHTML = '<option value="">Sem área</option>' + areas.map(e => `<option value="${escapeAttr(e.id)}"${e.id === atual ? ' selected' : ''}>${escapeHtml(e.nome)}</option>`).join('');
    };
    preencherServicos(o.id ? this.servicosDaOp(o) : []);
    selDep.addEventListener('change', () => {
      preencherServicos(marcados().filter(id => this.L.servicoAposMudarDepartamento(Crm.d.servicos, id, selDep.value)));
      preencherAreas(true);
    });
    preencherAreas();
    // Escolher a Área sem departamento escolhido preenche o departamento da área (e, com ele, a lista de serviços).
    const selAreaDep = m.querySelector('#opEquipaPrev');
    if (selAreaDep) selAreaDep.addEventListener('change', () => {
      const dep = this.L.departamentoAoEscolherArea(selDep.value, selAreaDep.value, App.state.equipas);
      if (dep && dep !== selDep.value) {
        selDep.value = dep;
        preencherServicos(marcados().filter(id => this.L.servicoAposMudarDepartamento(Crm.d.servicos, id, dep)));
        preencherAreas();
      }
    });
  },
  // { campos } com os três valores a gravar, ou { erro }. Sem o SQL, não acrescenta nada.
  lerCampos(m, ehNova) {
    const selDep = m.querySelector('#opDepartamento');
    if (!this.ativo() || !selDep) return { campos: {} };
    const servicoIds = Array.from(m.querySelectorAll('#opServicos input[type=checkbox]:checked')).map(c => c.value);
    // Rede de segurança: com Área escolhida e sem departamento, grava o departamento da área.
    const selArea = m.querySelector('#opEquipaPrev');
    const dep = this.L.departamentoAoEscolherArea(selDep.value, selArea ? selArea.value : '', App.state.equipas);
    const c = { departamentoId: dep, servicoIds, mercadoId: m.querySelector('#opMercado').value };
    const erro = this.L.validar(c, Crm.d.servicos, Crm.d.mercados, ehNova);
    if (erro) return { erro };
    const campos = { departamento_id: c.departamentoId || null, servico_id: null, mercado_id: c.mercadoId || null };
    if (selArea && !selArea.disabled) campos.equipa_id = selArea.value || null;   // a Área é opcional
    return { campos, servicoIds };
  },

  // ============================ Editor das listas (Administrador) ============================
  async _gravar(chave, linha) {
    const { data, error } = await supabaseClient.from(this.TABELAS[chave]).upsert(linha).select().single();
    if (error) throw error;
    const lista = Crm.d[chave], i = lista.findIndex(x => x.id === data.id);
    if (i >= 0) lista[i] = data; else lista.push(data);
    return data;
  },
  async _apagar(chave, id) {
    const { error } = await supabaseClient.from(this.TABELAS[chave]).delete().eq('id', id);
    if (error) throw error;
    Crm.d[chave] = Crm.d[chave].filter(x => x.id !== id);
  },
  _linhasHtml(chave, itens, nomeUsos) {
    const ops = Crm.d.oportunidades;
    return itens.map((x, i) => {
      const n = chave === 'servicos' ? this.L.usosServico(ops, Crm.d.opServicos, x.id) : this.L.usos(ops, 'mercado_id', x.id) + this.L.usos(Crm.d.contas, 'mercado_id', x.id);
      return `<tr>
        <td class="crm-ord"><button type="button" class="btn-icon" data-cat-acao="mover" data-chave="${chave}" data-id="${escapeAttr(x.id)}" data-dir="-1"${i === 0 ? ' disabled' : ''} title="Subir">${Icones.svg('arrow-up', 14)}</button><button type="button" class="btn-icon" data-cat-acao="mover" data-chave="${chave}" data-id="${escapeAttr(x.id)}" data-dir="1"${i === itens.length - 1 ? ' disabled' : ''} title="Descer">${Icones.svg('arrow-down', 14)}</button></td>
        <td><input type="text" data-cat-campo="nome" data-chave="${chave}" data-id="${escapeAttr(x.id)}" value="${escapeAttr(x.nome)}"></td>
        <td><label class="zoom-label" style="flex-direction:row;align-items:center;gap:6px;"><input type="checkbox" data-cat-campo="ativo" data-chave="${chave}" data-id="${escapeAttr(x.id)}"${x.ativo !== false ? ' checked' : ''}> Ativo</label></td>
        <td>${n} ${nomeUsos}</td>
        <td><button type="button" class="btn-icon" data-cat-acao="apagar" data-chave="${chave}" data-id="${escapeAttr(x.id)}" title="${n ? 'Está em uso — desativa em vez de eliminar.' : 'Eliminar'}"${n ? ' disabled' : ''}>${Icones.svg('trash', 14)}</button></td></tr>`;
    }).join('');
  },
  _novoHtml(chave, depId, rotulo) {
    return `<div class="crm-cat-novo" style="display:flex;gap:6px;align-items:center;margin:4px 0 10px;">
      <input type="text" data-cat-novo="${chave}"${depId ? ` data-dep="${escapeAttr(depId)}"` : ''} placeholder="${escapeAttr(rotulo)}" style="max-width:320px;">
      <button type="button" class="btn btn-sm" data-cat-acao="novo" data-chave="${chave}"${depId ? ` data-dep="${escapeAttr(depId)}"` : ''}>+ Adicionar</button></div>`;
  },
  renderParametros(el) {
    if (!el) return;
    if (!Crm.souAdmin()) { el.innerHTML = ''; return; }
    if (!this.ativo()) {
      el.innerHTML = `<h3 class="crm-h" style="margin-top:20px;">Serviços e mercados</h3><p class="hint">Ainda não estão ativos na base de dados (falta correr supabase/crm/crm_servicos_mercados.sql).</p>`;
      return;
    }
    const mercados = Crm.d.mercados.slice().sort(this.L.porOrdem);
    el.innerHTML = `<h3 class="crm-h" style="margin-top:20px;">Serviços e mercados</h3>
      <p class="pagina-sub" style="margin-top:0;">Cada oportunidade nova indica o <b>departamento</b>, os <b>serviços</b> (da lista desse departamento, pode escolher vários) e o <b>mercado</b>, que herda da conta. Cada conta também tem um mercado. Aqui defines essas listas. As alterações gravam-se logo. Renomear atualiza todas as oportunidades; <b>desativa</b> em vez de eliminar o que já foi usado (deixa de aparecer para escolher, mas as oportunidades mantêm-no).</p>
      <section class="crm-funil-tipo"><h4 class="crm-h">Mercados</h4>
        <table class="tabela-crud crm-funil-tab"><tbody>${this._linhasHtml('mercados', mercados, 'oport.') || '<tr><td class="hint">Ainda não há mercados.</td></tr>'}</tbody></table>
        ${this._novoHtml('mercados', '', 'Novo mercado')}</section>
      ${this.departamentos().map(d => {
        const lista = this.L.servicosDoDepartamento(Crm.d.servicos, d.id);
        return `<section class="crm-funil-tipo"><h4 class="crm-h">Serviços — ${escapeHtml(d.nome)}</h4>
          ${lista.length ? `<table class="tabela-crud crm-funil-tab"><tbody>${this._linhasHtml('servicos', lista, 'oport.')}</tbody></table>` : '<p class="hint" style="margin:0 0 4px;">Ainda sem serviços.</p>'}
          ${this._novoHtml('servicos', d.id, 'Novo serviço de ' + d.nome)}</section>`;
      }).join('')}`;
    if (!el._catLigado) {
      el._catLigado = true;
      el.addEventListener('change', ev => { const c = ev.target.closest('[data-cat-campo]'); if (c) this._alterar(el, c); });
      el.addEventListener('click', ev => { const b = ev.target.closest('[data-cat-acao]'); if (b && !b.disabled) this._acao(el, b); });
      el.addEventListener('keydown', ev => {
        const i = ev.target.closest('[data-cat-novo]');
        if (i && ev.key === 'Enter') { ev.preventDefault(); const b = el.querySelector(`[data-cat-acao="novo"][data-chave="${i.dataset.catNovo}"]${i.dataset.dep ? `[data-dep="${i.dataset.dep}"]` : ''}`); if (b) this._acao(el, b); }
      });
    }
  },
  _irmaos(chave, linha) { return chave === 'servicos' ? Crm.d.servicos.filter(x => x.departamento_id === linha.departamento_id) : Crm.d.mercados; },
  async _alterar(el, c) {
    const chave = c.dataset.chave, linha = Crm.d[chave].find(x => x.id === c.dataset.id);
    if (!linha) return;
    try {
      const nova = Object.assign({}, linha);
      if (c.dataset.catCampo === 'ativo') nova.ativo = c.checked;
      else {
        const v = this.L.nomeValido(c.value, this._irmaos(chave, linha), linha.id);
        if (!v.ok) { App.toast(v.erro); this.renderParametros(el); return; }
        nova.nome = v.nome;
      }
      await this._gravar(chave, nova);
    } catch (err) { Crm.avisoErro(err); }
    this.renderParametros(el);
  },
  async _acao(el, b) {
    const chave = b.dataset.chave;
    try {
      if (b.dataset.catAcao === 'novo') {
        const dep = b.dataset.dep || '';
        const inp = el.querySelector(`[data-cat-novo="${chave}"]${dep ? `[data-dep="${dep}"]` : ''}`);
        const irmaos = chave === 'servicos' ? Crm.d.servicos.filter(x => x.departamento_id === dep) : Crm.d.mercados;
        const v = this.L.nomeValido(inp.value, irmaos);
        if (!v.ok) { App.toast(v.erro); return; }
        await this._gravar(chave, Object.assign({ id: crypto.randomUUID(), nome: v.nome, ordem: this.L.proximaOrdem(irmaos), ativo: true }, chave === 'servicos' ? { departamento_id: dep } : {}));
      } else if (b.dataset.catAcao === 'mover') {
        const linha = Crm.d[chave].find(x => x.id === b.dataset.id);
        if (!linha) return;
        for (const l of this.L.mover(this._irmaos(chave, linha), linha.id, Number(b.dataset.dir))) await this._gravar(chave, l);
      } else if (b.dataset.catAcao === 'apagar') {
        const linha = Crm.d[chave].find(x => x.id === b.dataset.id);
        if (!linha || !confirm(`Eliminar "${linha.nome}"? Não se pode desfazer.`)) return;
        await this._apagar(chave, linha.id);
      }
    } catch (err) { Crm.avisoErro(err); }
    this.renderParametros(el);
  }
};
