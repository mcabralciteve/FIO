// Departamento, serviço(s) e mercado nas oportunidades (interface). Regras puras em crm-catalogos-logica.js;
// as tabelas são supabase/crm/crm_servicos_mercados.sql. Sem esse SQL (Crm.temCatalogos === false) nada disto aparece e a
// oportunidade grava-se como antes.
//   1) campos no formulário da oportunidade (htmlCampos / ligarCampos / lerCampos);
//   2) editor das listas, só para o Administrador, em Configurações → Comercial (renderParametros).
// Os botões do editor usam data-cat-* (e só o Administrador os vê).
const CrmCatalogos = {
  TABELAS: { servicos: 'crm_servicos', mercados: 'crm_mercados', opServicos: 'crm_oportunidade_servicos', estimativa: 'crm_oportunidade_estimativa' },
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
  // Com a tabela da Estimativa (supabase/crm/crm_oportunidade_estimativa.sql): departamentos/áreas afetados, cada um com o seu valor
  // estimado, e os serviços desses departamentos. Sem ela: um departamento, uma área opcional e os serviços (como antes).
  estimativaAtiva() { return this.ativo() && Crm.temEstimativa === true; },
  htmlCampos(o) {
    if (!this.ativo()) return '';
    if (this.estimativaAtiva()) return this.htmlEstimativa(o);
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
  htmlEstimativa(o) {
    const nova = !o.id, obrig = nova ? '<span class="obrig">*</span> ' : '';
    const grelha = 'display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) 120px 32px;gap:6px;align-items:center;';
    return `<div id="opCatalogos">
      <div class="crm-est" id="opEstimativa" style="margin:6px 0;">
        <span class="rotulo-campo">${obrig}Estimativa <span class="nota">(áreas afetadas e o valor de cada parte, antes de haver proposta; podes pôr várias áreas do mesmo departamento)</span></span>
        <div class="hint" style="${grelha}margin-top:4px;"><span>Departamento</span><span>Área</span><span>Valor (€)</span><span></span></div>
        <div id="opEstLinhas"></div>
        <div style="${grelha}margin:4px 0;"><span><button type="button" class="btn btn-sm" id="opEstAdd">+ Área</button></span><label for="opValor" style="text-align:right;margin:0;font-weight:700;">${Crm.rotuloValorOp(o)}</label>${Crm.inputValorOp(o)}<span></span></div>
        <p class="hint" id="opEstNota" style="margin:4px 0 0;"></p>
      </div>
      <div class="row-2">
        <div class="crm-servicos-campo"><span class="rotulo-campo">${obrig}Serviços <span class="nota">(dos departamentos da estimativa; podes escolher vários)</span></span><div id="opServicos" class="crm-servicos-lista"></div></div>
        <label><span class="rotulo-campo">${obrig}Mercado</span><select id="opMercado">${Crm.opcoes(this.L.mercadosEscolhiveis(Crm.d.mercados, o.mercado_id), o.mercado_id, m => m.nome + (m.ativo === false ? ' (inativo)' : ''), 'Seleciona…')}</select></label>
      </div></div>`;
  },
  // As linhas da estimativa como estão no ecrã (as vazias incluídas: quem valida é a lógica).
  lerLinhas(m) {
    return Array.from(m.querySelectorAll('#opEstLinhas [data-est-id]')).map(r => ({
      id: r.dataset.estId || null, departamento_id: r.querySelector('[data-est="dep"]').value, equipa_id: r.querySelector('[data-est="area"]').value || null,
      valor: Number(r.querySelector('[data-est="valor"]').value) || 0
    }));
  },
  ligarEstimativa(m, o) {
    const caixa = m.querySelector('#opEstLinhas'), caixaServ = m.querySelector('#opServicos'), inpValor = m.querySelector('#opValor'), nota = m.querySelector('#opEstNota');
    if (!caixa || !caixaServ) return;
    const valorDoOrcamento = !!(inpValor && inpValor.readOnly);   // já há proposta com orçamento: o valor da oportunidade é o do orçamento
    const grelha = 'display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) 120px 32px;gap:6px;align-items:center;margin:4px 0;';
    const opcoesArea = (dep, sel) => '<option value="">' + (dep ? 'Escolhe a área…' : 'Escolhe o departamento') + '</option>'
      + (dep ? this.L.areasDoDepartamento(App.state.equipas, dep, sel).map(e => `<option value="${escapeAttr(e.id)}"${e.id === sel ? ' selected' : ''}>${escapeHtml(e.nome)}</option>`).join('') : '');
    const htmlLinha = l => `<div class="crm-est-linha" data-est-id="${escapeAttr(l.id || '')}" style="${grelha}">
        <select data-est="dep" aria-label="Departamento">${Crm.opcoes(this.departamentos(), l.departamento_id, d => d.nome, 'Departamento…')}</select>
        <select data-est="area" aria-label="Área"${l.departamento_id ? '' : ' disabled'}>${opcoesArea(l.departamento_id, l.equipa_id)}</select>
        <input type="number" data-est="valor" min="0" step="0.01" value="${Number(l.valor) || 0}" aria-label="Valor estimado (€)" style="text-align:right;">
        <button type="button" class="btn-icon" data-est="del" title="Retirar esta linha" aria-label="Retirar esta linha">${Icones.svg('x', 14)}</button></div>`;
    const marcados = () => Array.from(caixaServ.querySelectorAll('input[type=checkbox]:checked')).map(c => c.value);
    const preencherServicos = escolhidos => {
      const deps = this.L.departamentosDe(this.lerLinhas(m));
      if (!deps.length) { caixaServ.innerHTML = '<span class="hint">Escolhe primeiro o departamento.</span>'; return; }
      const nomeDep = id => (this.departamentos().find(d => d.id === id) || {}).nome || '';
      const blocos = deps.map(d => {
        const lista = this.L.servicosEscolhiveis(Crm.d.servicos, d, escolhidos);
        const cab = deps.length > 1 ? `<b class="nota" style="display:block;margin-top:4px;">${escapeHtml(nomeDep(d))}</b>` : '';
        return cab + (lista.length ? lista.map(s => `<label class="crm-servico-opt"><input type="checkbox" value="${escapeAttr(s.id)}"${escolhidos.includes(s.id) ? ' checked' : ''}> ${escapeHtml(s.nome)}${s.ativo === false ? ' (inativo)' : ''}</label>`).join('')
          : (deps.length > 1 ? '<span class="hint">Ainda sem serviços.</span>' : ''));
      });
      caixaServ.innerHTML = blocos.join('') || '<span class="hint">Este departamento ainda não tem serviços.</span>';
    };
    // Total, nota e serviços: a seguir a qualquer mudança nas linhas.
    const atualizar = (refazerServicos) => {
      const cheias = this.lerLinhas(m).filter(l => l.departamento_id);
      if (inpValor && !valorDoOrcamento) {
        inpValor.readOnly = !o.id || cheias.length > 0;   // só uma oportunidade antiga, sem linhas, ainda se escreve à mão
        inpValor.title = inpValor.readOnly ? 'Soma dos valores das linhas da estimativa.' : '';
        if (cheias.length) inpValor.value = this.L.totalEstimativa(cheias);
      }
      nota.textContent = valorDoOrcamento ? 'Já há orçamento: o valor da oportunidade é o do orçamento; estas linhas ficam como estimativa inicial.'
        : !cheias.length ? ''
          : this.L.totalEstimativa(cheias) > 0 ? 'O valor estimado é a soma das linhas. Quando houver proposta com orçamento, passa a valer o do orçamento.'
            : 'Com o valor a 0, a oportunidade ainda não conta na Previsão.';
      if (refazerServicos) preencherServicos(this.L.servicosAposMudarDepartamentos(Crm.d.servicos, marcados(), this.L.departamentosDe(cheias)));
    };
    const linhas = this.L.linhasDaOp(Crm.d.estimativa, o, App.state.equipas);
    caixa.innerHTML = (linhas.length ? linhas : [{ id: null, departamento_id: '', equipa_id: null, valor: 0 }]).map(htmlLinha).join('');
    preencherServicos(o.id ? this.servicosDaOp(o) : []);
    atualizar(false);
    caixa.addEventListener('change', ev => {
      const campo = ev.target.dataset && ev.target.dataset.est, linha = ev.target.closest('.crm-est-linha');
      if (!linha) return;
      if (campo === 'dep') {
        const selArea = linha.querySelector('[data-est="area"]'), dep = ev.target.value;
        selArea.innerHTML = opcoesArea(dep, ''); selArea.disabled = !dep;
        // Uma oportunidade antiga sem linhas: o valor que já tinha passa para a primeira linha, em vez de ir a 0.
        const inpLinha = linha.querySelector('[data-est="valor"]');
        if (dep && inpValor && !inpValor.readOnly && !(Number(inpLinha.value) > 0)) inpLinha.value = Number(inpValor.value) || 0;
        atualizar(true);
      } else if (campo === 'area') atualizar(false);
    });
    caixa.addEventListener('input', ev => { if (ev.target.dataset && ev.target.dataset.est === 'valor') atualizar(false); });
    caixa.addEventListener('click', ev => {
      const b = ev.target.closest('[data-est="del"]');
      if (!b) return;
      b.closest('.crm-est-linha').remove();
      atualizar(true);
    });
    m.querySelector('#opEstAdd').addEventListener('click', () => {
      // A linha nova traz o departamento da anterior (para juntar mais áreas do mesmo departamento).
      const anteriores = this.lerLinhas(m), dep = anteriores.length ? anteriores[anteriores.length - 1].departamento_id : '';
      caixa.insertAdjacentHTML('beforeend', htmlLinha({ id: null, departamento_id: dep, equipa_id: null, valor: 0 }));
      const nova = caixa.lastElementChild.querySelector(dep ? '[data-est="area"]' : '[data-est="dep"]');
      if (nova) nova.focus();
      atualizar(true);
    });
    const selMerc = m.querySelector('#opMercado'), selConta = m.querySelector('#opConta');
    if (selMerc && selConta) {
      selMerc.addEventListener('change', ev => { if (ev.isTrusted) selMerc.dataset.manual = '1'; });
      m._herdarMercado = () => {   // também a chama quem cria a conta a meio do formulário (Crm.abrirOportunidade)
        if (selMerc.dataset.manual === '1' || o.id) return;
        const herdado = this.L.mercadoHerdado(Crm.idx.conta.get(selConta.value), Crm.d.mercados);
        if (herdado) selMerc.value = herdado;
      };
      selConta.addEventListener('change', m._herdarMercado);
    }
  },
  // Grava as linhas da estimativa: só o que mudou (apaga, atualiza e acrescenta).
  async gravarEstimativa(opId, linhas) {
    if (Crm.temEstimativa !== true) return;
    const T = this.TABELAS.estimativa;
    const dif = this.L.diferencaEstimativa(Crm.d.estimativa.filter(l => l.oportunidade_id === opId), linhas);
    if (dif.remover.length) {
      const { error } = await supabaseClient.from(T).delete().eq('oportunidade_id', opId).in('id', dif.remover);
      if (error) throw error;
      Crm.d.estimativa = Crm.d.estimativa.filter(l => !dif.remover.includes(l.id));
    }
    for (const l of dif.atualizar) {
      const { data, error } = await supabaseClient.from(T).update({ departamento_id: l.departamento_id, equipa_id: l.equipa_id, valor: l.valor, ordem: l.ordem }).eq('id', l.id).select().single();
      if (error) throw error;
      Crm.d.estimativa = Crm.d.estimativa.map(x => (x.id === l.id ? data : x));
    }
    if (dif.adicionar.length) {
      const novas = dif.adicionar.map(l => ({ id: crypto.randomUUID(), oportunidade_id: opId, departamento_id: l.departamento_id, equipa_id: l.equipa_id, valor: l.valor, ordem: l.ordem }));
      const { data, error } = await supabaseClient.from(T).insert(novas).select();
      if (error) throw error;
      Crm.d.estimativa = Crm.d.estimativa.concat(data || novas);
    }
  },
  // Serviço depende do departamento; a Área responsável (equipa) também se restringe ao departamento escolhido.
  ligarCampos(m, o) {
    if (this.estimativaAtiva()) { this.ligarEstimativa(m, o); return; }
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
      m._herdarMercado = () => {   // também a chama quem cria a conta a meio do formulário (Crm.abrirOportunidade)
        if (selMerc.dataset.manual === '1' || o.id) return;
        const herdado = this.L.mercadoHerdado(Crm.idx.conta.get(selConta.value), Crm.d.mercados);
        if (herdado) selMerc.value = herdado;
      };
      selConta.addEventListener('change', m._herdarMercado);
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
    if (this.estimativaAtiva() && m.querySelector('#opEstLinhas')) {
      const todas = this.lerLinhas(m), cheias = todas.filter(l => l.departamento_id);
      const servicoIds = Array.from(m.querySelectorAll('#opServicos input[type=checkbox]:checked')).map(c => c.value);
      const mercadoId = m.querySelector('#opMercado').value;
      const erro = this.L.validarEstimativa({ linhas: todas, servicoIds, mercadoId }, Crm.d.servicos, Crm.d.mercados, App.state.equipas, ehNova);
      if (erro) return { erro };
      const campos = { servico_id: null, mercado_id: mercadoId || null };
      // O departamento e a área «principais» (linha de maior valor) vão para a oportunidade: Previsão, Capacidade, Forecast e filtros usam-nos.
      if (cheias.length || ehNova) {
        const p = this.L.principal(cheias);
        campos.departamento_id = p.departamentoId || null;
        if (Crm.temPrevisao !== false) campos.equipa_id = p.equipaId || null;
      }
      return { campos, servicoIds, linhas: cheias };
    }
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
