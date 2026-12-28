// CRM em "Só ver": a pessoa consulta tudo, mas não cria, altera nem apaga. Quem impede é a base de dados
// (supabase/crm/crm_so_ver.sql); aqui só se tira do ecrã o que gravaria. Um botão novo do CRM que grave junta-se a ESCONDER.
const CrmSoVer = {
  // Controlos que gravam (ou enviam) alguma coisa: saem do ecrã.
  ESCONDER: [
    // barras dos separadores
    ...['nova-op', 'novo-orcamento', 'novo-orcamento-academia', 'nova-conta', 'novo-contacto', 'nova-proposta', 'criar-orcamento', 'criar-orcamento-academia', 'nova-tarefa', 'rascunho-tarefa', 'rever-fechos',
      'importar-contas', 'importar-contactos', 'importar-oportunidades', 'contas-projetos', 'duplicados'].map(a => `[data-crm-acao="${a}"]`),
    // secções dentro das fichas
    ...['nova', 'novo', 'novo-academia', 'nova-proposta', 'criar-orc', 'criar-orc-academia', 'rascunho', 'usar-orc', 'ativar-orc', 'desligar', 'ligar', 'prova'].map(a => `[data-sec-acao="${a}"]`),
    // formulários
    '[data-acao-form="guardar"]', '[data-acao-form="eliminar"]', '#opGuardar', '#opGuardarPlano', '#ldGuardar', '#opEliminar', '#opCriarProjeto', '#opNovaConta', '#opRespAlterar',
    '#opNovoContacto', '#opEstAdd', '[data-est="del"]', '[data-pf-add]', '[data-pf-del]', '[data-pf-auto]', '#opLigarProj', '#ctGuardar', '#ctEliminar', '[data-ficha="editar"]',
    // orçamentos
    '[data-orc-acao="enviar"]', '[data-orc-acao="ativar"]', '[data-orc-acao^="estado|"]', '[data-orc-acao="nova-versao"]', '[data-orc-acao="pasta-clientes"]'
  ].join(','),
  // Campos que ficam à vista, mas parados.
  PARADOS: ['[data-op-ed]', '[data-crm-acao="concluir-tarefa"]', '[data-sec-acao="concluir"]', '[data-f]', '[data-pf]',
    '[data-crm-campos] input', '[data-crm-campos] select', '[data-crm-campos] textarea'].join(','),
  // As reuniões têm permissões próprias: a secção delas dentro das fichas fica como está.
  FORA: '#opSecReu, #ctSecReu',
  // Janelas com formulários do CRM: também levam o aviso (a janela é partilhada com o resto da app, que não o leva).
  FICHAS: '[data-crm-campos], [data-f], #orcEditor',
  AVISO: 'Tens o CRM em "Só ver": podes consultar tudo, mas não criar, alterar nem apagar.',

  ativo() { return typeof Crm !== 'undefined' && Crm.podeVer() && !Crm.podeEditar(); },
  aplicar(raiz, comAviso) {
    if (!this.ativo()) return;
    const cada = (seletor, fazer) => raiz.querySelectorAll(seletor).forEach(el => { if (!el.closest(this.FORA)) fazer(el); });
    cada(this.ESCONDER, el => { el.style.display = 'none'; });
    cada(this.PARADOS, el => { el.disabled = true; el.classList.add('crm-parado'); });
    cada('[data-op-id][draggable="true"], [data-prop-id][draggable="true"]', el => el.setAttribute('draggable', 'false'));
    // "Editar" passa a "Ver" (a ficha abre com os campos parados) e "Cancelar" passa a "Fechar".
    const renomear = (seletor, texto) => cada(seletor, el => { if (el.textContent !== texto) el.textContent = texto; });
    renomear('[data-sec-acao="editar"], [data-sec-acao="editar-proposta"], button[data-crm-acao="abrir-proposta"]', 'Ver');
    renomear('[data-acao-form="cancelar"]', 'Fechar');
    // Uma barra de ações que ficou sem botões não se mostra.
    cada('.crm-acoes-form', barra => {
      if (![...barra.querySelectorAll('button')].some(b => b.style.display !== 'none')) barra.style.display = 'none';
    });
    if ((comAviso || raiz.querySelector(this.FICHAS)) && !raiz.querySelector(':scope > .crm-aviso-so-ver')) {
      const p = document.createElement('p');
      p.className = 'crm-aviso-so-ver';
      p.textContent = this.AVISO;
      raiz.prepend(p);
    }
  },
  // ---------- Só de leitura numa oportunidade de que não se é responsável (ver Crm.podeAlterarOp) ----------
  // Ao contrário do "Só ver", isto aplica-se só às partes da janela da oportunidade (interações e follow-ups ficam abertos).
  DONO_ESCONDER: [
    ...['nova-proposta', 'criar-orc', 'criar-orc-academia', 'novo', 'novo-academia', 'usar-orc', 'desligar', 'ligar', 'prova', 'marcar-enviada'].map(a => `[data-sec-acao="${a}"]`),
    '[data-acao-form="guardar"]', '[data-acao-form="eliminar"]', '#opGuardar', '#opGuardarPlano', '#opEliminar', '#opCriarProjeto', '#opNovaConta', '#opRespAlterar', '#opNovoContacto', '#opEstAdd',
    '[data-est="del"]', '[data-pf-add]', '[data-pf-del]', '[data-pf-auto]', '#opLigarProj'
  ].join(','),
  DONO_PARADOS: ['[data-f]', '[data-pf]', 'input', 'select', 'textarea'].join(','),
  aplicarDono(el, texto) {
    el.querySelectorAll(this.DONO_ESCONDER).forEach(x => { x.style.display = 'none'; });
    el.querySelectorAll(this.DONO_PARADOS).forEach(x => { x.disabled = true; x.classList.add('crm-parado'); });
    el.querySelectorAll('[data-sec-acao="editar-proposta"]').forEach(x => { if (x.textContent !== 'Ver') x.textContent = 'Ver'; });
    el.querySelectorAll('.crm-acoes-form').forEach(barra => {
      if (![...barra.querySelectorAll('button')].some(b => b.style.display !== 'none')) barra.style.display = 'none';
    });
    if (!el.querySelector(':scope > .crm-aviso-so-ver')) {
      const p = document.createElement('p');
      p.className = 'crm-aviso-so-ver';
      p.textContent = texto;
      el.prepend(p);
    }
  },
  trancar(elementos, texto) {
    (elementos || []).filter(Boolean).forEach(el => {
      this.aplicarDono(el, texto);
      if (el._crmDono) return;
      el._crmDono = new MutationObserver(() => this.aplicarDono(el, texto));
      el._crmDono.observe(el, { childList: true, subtree: true });
    });
  },
  // Aplica já e sempre que o conteúdo for redesenhado. Liga-se uma vez por contentor; a editores não faz nada.
  observar(raiz, comAviso) {
    if (!raiz) return;
    if (!raiz._crmSoVer) {
      raiz._crmSoVer = new MutationObserver(() => this.aplicar(raiz, comAviso));
      raiz._crmSoVer.observe(raiz, { childList: true, subtree: true });
    }
    this.aplicar(raiz, comAviso);
  }
};
if (typeof module !== 'undefined') module.exports = CrmSoVer;
