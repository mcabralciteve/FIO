// Registo rápido de lead (interface): um formulário curto que cria, de uma vez, a conta (como prospeto, se for nova), o contacto,
// a oportunidade na primeira etapa do funil ("Lead"), a primeira interação e, se houver próximo passo, o follow-up.
// Regras puras em crm-lead-logica.js. Abre-se pelo botão "Nova lead" das Oportunidades.
const CrmLead = {
  L: CrmLeadLogica,

  abrir() {
    const tipos = Crm.tiposAtivos();
    if (!tipos.length) { App.toast('Define primeiro os tipos de oportunidade em Configurações → Funil CRM.'); return; }
    const eu = Crm.meuRecursoId();
    const hoje = Crm.hoje();
    const tipoDef = CrmLogica.tipoPorDefeito(tipos);
    const html = `<div data-crm-campos>
      <p class="pagina-sub" style="margin-top:0;">Uma linha por contacto útil ou necessidade observada. Cria a oportunidade na primeira etapa do funil (<b>Lead</b>); quem tem responsabilidade comercial faz depois a triagem, mudando-a de etapa. Se a empresa ainda não existir, é criada como prospeto.</p>
      <div class="row-3">
        <label><span class="rotulo-campo"><span class="obrig">*</span> Data do contacto</span><input type="date" id="ldData" value="${escapeAttr(hoje)}"></label>
        <label><span class="rotulo-campo"><span class="obrig">*</span> Empresa / entidade</span><input type="text" id="ldEmpresa" list="ldEmpresas" autocomplete="off" placeholder="Escreve o nome…">
          <datalist id="ldEmpresas">${Crm.contasOrdenadas().map(c => `<option value="${escapeAttr(c.nome)}">`).join('')}</datalist></label>
        <label><span class="rotulo-campo">Código GIAF <span class="nota">(se existir)</span></span><input type="text" id="ldGiaf" autocomplete="off"></label>
      </div>
      <p class="hint" id="ldEmpresaNota" style="margin:0 0 6px;"></p>
      <div class="row-2">
        <label>Pessoa de contacto <input type="text" id="ldContactoNome" list="ldContactos" autocomplete="off"><datalist id="ldContactos"></datalist></label>
        <label>E-mail / telefone <input type="text" id="ldContactoInfo" autocomplete="off"></label>
      </div>
      <div class="row-3">
        <label>Tipo de contacto <select id="ldTipoInteracao">${Object.entries(Crm.TIPOS_INTERACAO).map(([k, v]) => `<option value="${k}"${k === 'reuniao' ? ' selected' : ''}>${escapeHtml(v)}</option>`).join('')}</select></label>
        <label>Origem <input type="text" id="ldOrigem" list="ldOrigens" placeholder="Como surgiu?"><datalist id="ldOrigens">${Crm.ORIGENS.map(x => `<option value="${escapeAttr(x)}">`).join('')}</datalist></label>
        <label>Tipo de oportunidade <select id="ldTipo">${Crm.opcoes(tipos, tipoDef.id, t => t.nome)}</select></label>
      </div>
      ${CrmCatalogos.htmlCampos({ id: null })}
      <label><span class="rotulo-campo"><span class="obrig">*</span> Assunto / serviço</span><input type="text" id="ldTitulo" placeholder="Ex.: Ensaio de resistência à abrasão"></label>
      <label>Necessidade / observação <textarea id="ldNecessidade" rows="3" placeholder="O que a empresa precisa ou o que observaste"></textarea></label>
      <div class="row-3">
        <label>Responsável Comercial <select id="ldResp">${Crm.optResponsaveis(eu, 'Sem responsável')}</select></label>
        <label>Próximo passo sugerido <input type="text" id="ldProximo" placeholder="Ex.: Agendar reunião"></label>
        <label>Data sugerida <input type="date" id="ldDataProximo"></label>
      </div>
      <div class="crm-acoes-form barra-guardar">
        <span id="ldMsg" class="calc-line barra-msg" style="color:var(--vermelho);"></span>
        <button type="button" class="btn btn-primary" id="ldGuardar" data-guardar>Registar lead</button>
        <button type="button" class="btn" id="ldCancelar">Cancelar</button>
      </div></div>`;
    Crm.abrir('Nova lead', html, true);
    const m = Crm.corpo(), q = s => m.querySelector(s);
    CrmCatalogos.ligarCampos(m, { id: null });
    const aoMudarEmpresa = () => {
      const conta = this.L.contaPorNome(Crm.d.contas, q('#ldEmpresa').value);
      const nota = q('#ldEmpresaNota');
      if (conta) {
        nota.textContent = `Conta existente: ${conta.nome}.`;
        if (!q('#ldGiaf').value && conta.numero_giaf) q('#ldGiaf').value = conta.numero_giaf;
      } else nota.textContent = q('#ldEmpresa').value.trim() ? 'Empresa nova: será criada uma conta (prospeto).' : '';
      q('#ldContactos').innerHTML = conta
        ? Crm.d.contactos.filter(c => c.conta_id === conta.id).map(c => `<option value="${escapeAttr(c.nome)}">`).join('') : '';
    };
    q('#ldEmpresa').addEventListener('input', aoMudarEmpresa);
    q('#ldEmpresa').addEventListener('change', aoMudarEmpresa);
    q('#ldContactoNome').addEventListener('change', () => {
      const conta = this.L.contaPorNome(Crm.d.contas, q('#ldEmpresa').value);
      const c = conta && this.L.contactoPorNome(Crm.d.contactos, conta.id, q('#ldContactoNome').value);
      if (c && !q('#ldContactoInfo').value) q('#ldContactoInfo').value = [c.email, c.telefone].filter(Boolean).join(' / ');
    });
    q('#ldCancelar').addEventListener('click', () => App.fecharModal());
    q('#ldGuardar').addEventListener('click', () => this.guardar(m));
    q('#ldEmpresa').focus();
  },

  async guardar(m) {
    const q = s => m.querySelector(s), msg = q('#ldMsg');
    const f = {
      empresa: q('#ldEmpresa').value, giaf: q('#ldGiaf').value, contactoNome: q('#ldContactoNome').value, contactoInfo: q('#ldContactoInfo').value,
      tipoId: q('#ldTipo').value, titulo: q('#ldTitulo').value, necessidade: q('#ldNecessidade').value, origem: q('#ldOrigem').value,
      departamentoId: q('#opDepartamento') ? q('#opDepartamento').value : '', servicoId: q('#opServico') ? q('#opServico').value : '', mercadoId: q('#opMercado') ? q('#opMercado').value : '',
      responsavelId: q('#ldResp').value, meuId: Crm.meuRecursoId(), data: q('#ldData').value, tipoInteracao: q('#ldTipoInteracao').value,
      proximoPasso: q('#ldProximo').value, dataProximo: q('#ldDataProximo').value
    };
    const erro = this.L.validar(f, { servicos: Crm.d.servicos, mercados: Crm.d.mercados, catalogos: CrmCatalogos.ativo() });
    if (erro) { msg.textContent = erro; return; }
    const plano = this.L.planear(f, { contas: Crm.d.contas, contactos: Crm.d.contactos, etapas: Crm.d.etapas }, { novoId: () => crypto.randomUUID(), catalogos: CrmCatalogos.ativo() });
    if (plano.erro) { msg.textContent = plano.erro; return; }
    // Uma conta parecida (mesmo NIF/Nº GIAF ou nome muito próximo) pede confirmação antes de criar outra.
    if (plano.conta.nova) {
      const dup = CrmLogica.duplicadoConta(Crm.d.contas, { nome: plano.conta.nova.nome, nif: '', numero_giaf: plano.conta.nova.numero_giaf });
      if (dup && !confirm(`Já existe a conta "${dup.nome}" (mesmo Nº GIAF ou nome parecido). Criar uma nova mesmo assim?`)) { msg.textContent = 'Nada foi gravado.'; return; }
    }
    const botao = q('#ldGuardar');
    botao.disabled = true;   // um duplo clique não cria duas leads
    msg.textContent = '';
    try {
      const semGiaf = c => (Crm.temNumeroGiaf === false ? Object.assign({}, c, { numero_giaf: undefined }) : c);
      if (plano.conta.nova) await Crm.gravar('contas', semGiaf(plano.conta.nova));
      if (plano.contaPatch && Crm.temNumeroGiaf !== false) await Crm.gravar('contas', Object.assign({}, plano.conta.existente, plano.contaPatch));
      if (plano.contacto && plano.contacto.novo) await Crm.gravar('contactos', plano.contacto.novo);
      await Crm.gravar('oportunidades', plano.oportunidade);
      await Crm.gravar('interacoes', plano.interacao);
      if (plano.tarefa) await Crm.gravar('tarefas', plano.tarefa);
    } catch (err) {
      botao.disabled = false;
      msg.textContent = 'Não foi possível registar tudo: ' + Crm.msgErro(err).replace(/\.?$/, '.') + ' Confirma o que ficou gravado antes de tentar outra vez.';
      Crm.renderAtual();
      return;
    }
    App.fecharModal();
    Crm.renderAtual();
    App.toast(`Lead registada: ${plano.oportunidade.titulo}.`);
  }
};
