// Leads do BDT: regras puras, sem DOM nem rede — testadas em tests/leads-logica.test.js.
//
// Uma lead (linha de "leads", snake_case como vem da base de dados — ver supabase/leads.sql) é um contacto útil ou uma
// necessidade observada por alguém do BDT, registada ANTES do funil comercial. O "encaminhamento" é a triagem:
// sem potencial / para avaliação / oportunidade qualificada. As duas últimas passam a ser acompanhadas pelo BDT
// (responsável, próxima ação, prazo, estado, resultado) e podem dar origem a uma oportunidade no CRM.
const LeadsLogica = {
  // Listas de escolha (tabela leads_listas): chave → rótulo e coluna da lead onde o valor escolhido fica.
  LISTAS: {
    tipo_contacto: { rotulo: 'Tipo de contacto', campo: 'tipo_contacto' },
    departamento: { rotulo: 'Departamento', campo: 'departamento' },
    tipo_interacao: { rotulo: 'Tipo de interação / motivo', campo: 'tipo_interacao' },
    oferta: { rotulo: 'Serviço ou oferta BDT', campo: 'oferta' },
    area_tecnica: { rotulo: 'Área técnica / especialidade', campo: 'area_tecnica' },
    mercado: { rotulo: 'Mercado / setor', campo: 'mercado' },
    estado: { rotulo: 'Estado da lead (acompanhamento BDT)', campo: 'estado' }
  },
  ENCAMINHAMENTOS: {
    '': 'Por classificar',
    sem_potencial: 'Sem potencial identificado',
    para_avaliacao: 'Para avaliação BDT',
    qualificada: 'Oportunidade qualificada'
  },
  // Estados que fecham o acompanhamento (por nome: as listas são editáveis, por isso comparam-se sem acentos nem maiúsculas).
  ESTADOS_FECHADOS: ['ganha', 'sem seguimento', 'encerrada'],

  norm(t) { return String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); },

  codigo(l) { return l && l.numero != null && l.numero !== '' ? 'LEAD-' + String(l.numero).padStart(4, '0') : ''; },

  novo(inicial) {
    const i = inicial || {};
    return {
      id: null, numero: null, data: i.hoje || '', empresa_nome: '', codigo_giaf: '', contacto_nome: '', contacto_info: '',
      tipo_contacto: '', departamento: i.departamento || '', tipo_interacao: '', assunto: '', necessidade: '', oferta: '',
      area_tecnica: '', mercado: '', encaminhamento: '', proximo_passo: '', data_sugerida: null, notas: '',
      responsavel_id: null, proxima_acao: '', prazo: null, estado: '', resultado: '', oportunidade_id: null,
      criado_por: i.criado_por || null
    };
  },

  // A lead passa para o acompanhamento do BDT (a "folha CRM BDT" do ficheiro original).
  noAcompanhamento(l) { return l.encaminhamento === 'para_avaliacao' || l.encaminhamento === 'qualificada'; },

  validar(l) {
    if (!String(l.empresa_nome || '').trim()) return 'Indica a empresa ou entidade.';
    if (!l.data) return 'Indica a data do contacto.';
    if (l.data_sugerida && l.data_sugerida < l.data) return 'A data sugerida não pode ser anterior à data do contacto.';
    return '';
  },

  // Ao entrar no acompanhamento, a lead fica com o primeiro estado da lista ("Por qualificar") se ainda não tem nenhum.
  aplicarEstadoInicial(l, estadoInicial) {
    const r = Object.assign({}, l);
    if (this.noAcompanhamento(r) && !r.estado && estadoInicial) r.estado = estadoInicial;
    return r;
  },

  // Linha pronta a gravar: textos aparados, datas vazias a null; sem o que a base de dados preenche sozinha.
  paraGravar(l) {
    const t = k => String(l[k] == null ? '' : l[k]).trim();
    const r = {
      data: l.data, empresa_nome: t('empresa_nome'), codigo_giaf: t('codigo_giaf'), contacto_nome: t('contacto_nome'), contacto_info: t('contacto_info'),
      tipo_contacto: t('tipo_contacto'), departamento: t('departamento'), tipo_interacao: t('tipo_interacao'), assunto: t('assunto'),
      necessidade: t('necessidade'), oferta: t('oferta'), area_tecnica: t('area_tecnica'), mercado: t('mercado'),
      encaminhamento: l.encaminhamento || '', proximo_passo: t('proximo_passo'), data_sugerida: l.data_sugerida || null, notas: t('notas'),
      responsavel_id: l.responsavel_id || null, proxima_acao: t('proxima_acao'), prazo: l.prazo || null, estado: t('estado'),
      resultado: t('resultado'), oportunidade_id: l.oportunidade_id || null
    };
    if (l.id) r.id = l.id; else if (l.criado_por) r.criado_por = l.criado_por;
    return r;
  },

  // Opções de uma lista: as ativas por ordem, mais o valor que a lead já tem (mesmo que entretanto desativado/renomeado).
  opcoes(listas, lista, valorAtual) {
    const base = (listas || []).filter(x => x.lista === lista && x.ativo !== false).sort((a, b) => (a.ordem - b.ordem) || a.nome.localeCompare(b.nome, 'pt')).map(x => x.nome);
    if (valorAtual && !base.includes(valorAtual)) base.push(valorAtual);
    return base;
  },
  primeiroEstado(listas) { return this.opcoes(listas, 'estado')[0] || ''; },

  fechada(l) { return this.ESTADOS_FECHADOS.includes(this.norm(l.estado)); },
  // Prazo ultrapassado numa lead em acompanhamento que ainda não fechou.
  atrasada(l, hoje) { return this.noAcompanhamento(l) && !this.fechada(l) && !!l.prazo && l.prazo < hoje; },

  // Filtros da lista: texto livre (empresa, contacto, assunto, necessidade, GIAF, código) e uma escolha por critério.
  filtrar(leads, f) {
    const palavras = this.norm(f.texto).split(' ').filter(Boolean);
    return (leads || []).filter(l => {
      if (f.encaminhamento === '__acompanhamento') { if (!this.noAcompanhamento(l)) return false; }
      else if (f.encaminhamento && (l.encaminhamento || '') !== (f.encaminhamento === '__vazio' ? '' : f.encaminhamento)) return false;
      for (const k of ['estado', 'mercado', 'area_tecnica', 'oferta', 'departamento']) if (f[k] && l[k] !== f[k]) return false;
      if (f.resp && (l.responsavel_id || '') !== f.resp) return false;
      if (f.registou && (l.criado_por || '') !== f.registou) return false;
      if (palavras.length) {
        const feno = this.norm([this.codigo(l), l.empresa_nome, l.codigo_giaf, l.contacto_nome, l.contacto_info, l.assunto, l.necessidade, l.notas, l.resultado].join(' '));
        if (!palavras.every(p => feno.includes(p))) return false;
      }
      return true;
    });
  },

  // Indicadores do painel (os do "RESUMO" do ficheiro original).
  resumo(leads) {
    const n = (leads || []).length, por = e => leads.filter(l => l.encaminhamento === e).length, est = nome => leads.filter(l => this.norm(l.estado) === this.norm(nome)).length;
    return {
      registadas: n, semPotencial: por('sem_potencial'), paraAvaliacao: por('para_avaliacao'), qualificadas: por('qualificada'),
      porClassificar: leads.filter(l => !l.encaminhamento).length,
      noAcompanhamento: leads.filter(l => this.noAcompanhamento(l)).length,
      propostasEnviadas: est('Proposta enviada'), ganhas: est('Ganha'), comOportunidade: leads.filter(l => l.oportunidade_id).length
    };
  },

  // Rascunho da oportunidade no CRM a partir da lead (usa o formulário de oportunidades, que ainda deixa rever tudo).
  paraOportunidade(l) {
    const linhas = [];
    if (l.necessidade) linhas.push('Necessidade: ' + l.necessidade);
    if (l.oferta && this.norm(l.oferta) !== 'nao associada') linhas.push('Oferta BDT: ' + l.oferta);
    if (l.area_tecnica) linhas.push('Área técnica: ' + l.area_tecnica);
    if (l.mercado) linhas.push('Mercado: ' + l.mercado);
    if (l.contacto_nome || l.contacto_info) linhas.push('Contacto: ' + [l.contacto_nome, l.contacto_info].filter(Boolean).join(' · '));
    if (l.notas) linhas.push(l.notas);
    return {
      titulo: (l.assunto || l.necessidade || ('Lead ' + l.empresa_nome)).trim().slice(0, 140),
      descricao: linhas.join('\n'),
      origem: 'Lead ' + (this.codigo(l) || 'BDT')
    };
  },

  // Conta do CRM que corresponde à empresa da lead: primeiro pelo Nº GIAF, depois pelo nome (sem acentos nem maiúsculas).
  contaCorrespondente(l, contas) {
    const giaf = String(l.codigo_giaf || '').trim(), nome = this.norm(l.empresa_nome);
    if (giaf) { const c = (contas || []).find(x => String(x.numero_giaf || '').trim() === giaf); if (c) return c; }
    if (!nome) return null;
    return (contas || []).find(x => this.norm(x.nome) === nome) || null;
  },

  // Linhas para o Excel (cabeçalho + dados): uma folha só, com tudo (registo e acompanhamento).
  paraExcel(leads, nomePessoa) {
    const cab = ['ID', 'Data', 'Empresa / entidade', 'Código GIAF', 'Pessoa de contacto', 'E-mail / telefone', 'Tipo de contacto', 'Departamento',
      'Tipo de interação / motivo', 'Assunto / serviço', 'Necessidade / observação', 'Serviço ou oferta BDT', 'Área técnica', 'Mercado / setor',
      'Encaminhamento BDT', 'Registado por', 'Próximo passo sugerido', 'Data sugerida', 'Notas', 'Responsável', 'Próxima ação', 'Prazo', 'Estado', 'Resultado / notas'];
    const linhas = (leads || []).map(l => [this.codigo(l), l.data, l.empresa_nome, l.codigo_giaf, l.contacto_nome, l.contacto_info, l.tipo_contacto, l.departamento,
      l.tipo_interacao, l.assunto, l.necessidade, l.oferta, l.area_tecnica, l.mercado, this.ENCAMINHAMENTOS[l.encaminhamento || ''], nomePessoa(l.criado_por),
      l.proximo_passo, l.data_sugerida || '', l.notas, nomePessoa(l.responsavel_id), l.proxima_acao, l.prazo || '', l.estado, l.resultado]);
    return { cab, linhas };
  }
};
if (typeof module !== 'undefined') module.exports = LeadsLogica;
