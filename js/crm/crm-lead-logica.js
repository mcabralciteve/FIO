// Registo rápido de lead — regras puras (sem ecrã nem rede), para se poderem testar.
// Uma lead é uma oportunidade na primeira etapa do funil ("Lead"); o registo rápido cria, de uma vez, o que for preciso:
// a conta (como prospeto, se a empresa ainda não existir), o contacto, a oportunidade, a primeira interação e, se houver
// próximo passo, o follow-up. A triagem é feita depois por quem tem responsabilidade comercial (mudando de etapa).
const CrmLeadLogica = (() => {
  const CL = typeof CrmLogica !== 'undefined' ? CrmLogica : require('./crm-logica.js');
  const CC = typeof CrmCatalogosLogica !== 'undefined' ? CrmCatalogosLogica : require('./crm-catalogos-logica.js');
  const ISO = /^\d{4}-\d{2}-\d{2}$/;

  return {
    TIPOS_INTERACAO: ['chamada', 'reuniao', 'email', 'visita', 'outro'],

    // Conta que já existe com este nome (sem maiúsculas, pontuação nem "Lda"); null se não houver.
    contaPorNome(contas, nome) {
      const n = CL.normalizarNome(nome);
      return n ? ((contas || []).find(c => CL.normalizarNome(c.nome) === n) || null) : null;
    },
    // Contacto dessa conta com o mesmo nome (mesma regra); null se não houver.
    contactoPorNome(contactos, contaId, nome) {
      const n = CL.normalizarNome(nome);
      return n ? ((contactos || []).find(c => c.conta_id === contaId && CL.normalizarNome(c.nome) === n) || null) : null;
    },
    // "ana@x.pt / 912 345 678" → { email, telefone }. Um só campo para o que se sabe do contacto.
    separarContacto(texto) {
      let email = '', telefone = '';
      String(texto || '').split(/[\s/;,|]+/).filter(Boolean).forEach(p => {
        if (!email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p)) email = p;
        else if (/^\+?[\d().-]{6,}$/.test(p) || /^\+?\d+$/.test(p)) telefone = (telefone ? telefone + ' ' : '') + p;
      });
      return { email, telefone };
    },

    // f: { empresa, giaf, contactoNome, contactoInfo, tipoId, titulo, necessidade, origem, departamentoId, servicoId, mercadoId,
    //      responsavelId, data, tipoInteracao, proximoPasso, dataProximo }
    // ctx: { servicos, mercados, catalogos (bool: já há SQL das listas) }. Devolve '' se está bem, ou a mensagem de erro.
    validar(f, ctx) {
      if (!String(f.empresa || '').trim()) return 'Indica a empresa.';
      if (!String(f.titulo || '').trim()) return 'Indica o assunto / serviço.';
      if (!f.tipoId) return 'Escolhe o tipo de oportunidade.';
      if (String(f.contactoInfo || '').trim() && !String(f.contactoNome || '').trim()) return 'Indica o nome da pessoa de contacto.';
      if (f.data && !ISO.test(f.data)) return 'A data do contacto não é válida.';
      if (f.dataProximo && !ISO.test(f.dataProximo)) return 'A data sugerida não é válida.';
      if (f.dataProximo && !String(f.proximoPasso || '').trim()) return 'Indica o próximo passo, ou limpa a data sugerida.';
      if (f.tipoInteracao && !this.TIPOS_INTERACAO.includes(f.tipoInteracao)) return 'O tipo de contacto não é válido.';
      if (ctx && ctx.catalogos) {
        const e = CC.validar({ departamentoId: f.departamentoId, servicoId: f.servicoId, mercadoId: f.mercadoId }, ctx.servicos, ctx.mercados, true);
        if (e) return e;
      }
      return '';
    },

    // O que gravar, por ordem. estado: { contas, contactos, etapas }; opcoes: { novoId() (gera ids), catalogos (bool) }.
    // Devolve { erro } se não houver etapa para o tipo, senão:
    // { conta: { existente|nova }, contaPatch (Nº GIAF a acrescentar a uma conta que não o tinha, ou null), contacto, oportunidade, interacao, tarefa }.
    planear(f, estado, opcoes) {
      const novoId = opcoes.novoId, meu = f.meuId || null;
      const etapa = CL.etapasDoTipo(estado.etapas, f.tipoId).find(e => e.categoria === 'aberta');
      if (!etapa) return { erro: 'Este tipo de oportunidade não tem uma etapa em curso: define-a em Configurações → Funil CRM.' };
      const empresa = String(f.empresa).trim(), giaf = String(f.giaf || '').trim();
      const existente = this.contaPorNome(estado.contas, empresa);
      const conta = existente
        ? { existente }
        : { nova: { id: novoId(), nome: empresa, nif: '', setor: '', dimensao: '', morada: '', website: '', estado: 'prospeto', responsavel_id: f.responsavelId || meu, notas: 'Criada pelo registo rápido de lead.', numero_giaf: giaf } };
      const contaId = existente ? existente.id : conta.nova.id;
      const contaPatch = existente && giaf && !existente.numero_giaf ? { numero_giaf: giaf } : null;

      let contacto = null;
      const nomeC = String(f.contactoNome || '').trim();
      if (nomeC) {
        const jaExiste = existente ? this.contactoPorNome(estado.contactos, contaId, nomeC) : null;
        if (jaExiste) contacto = { existente: jaExiste };
        else {
          const { email, telefone } = this.separarContacto(f.contactoInfo);
          contacto = { novo: { id: novoId(), conta_id: contaId, nome: nomeC, cargo: '', email, telefone, papel_decisao: '', consentimento_rgpd: false, consentimento_data: null, notas: '' } };
        }
      }
      const contactoId = contacto ? (contacto.existente ? contacto.existente.id : contacto.novo.id) : null;

      const op = {
        id: novoId(), conta_id: contaId, contacto_id: contactoId, tipo_id: f.tipoId, etapa_id: etapa.id,
        titulo: String(f.titulo).trim(), descricao: String(f.necessidade || '').trim(), valor_estimado: 0, data_prevista_fecho: null,
        responsavel_id: f.responsavelId || meu, origem: String(f.origem || '').trim(), referencia_giaf: '',
        motivo_perda_id: null, motivo_perda_notas: '', projeto_id: null
      };
      if (opcoes.catalogos) Object.assign(op, { departamento_id: f.departamentoId || null, servico_id: f.servicoId || null, mercado_id: f.mercadoId || null });

      // A primeira interação: o contacto que deu origem à lead (a "ficha de interação").
      const interacao = { id: novoId(), conta_id: contaId, contacto_id: contactoId, oportunidade_id: op.id, tipo: f.tipoInteracao || 'outro', data: f.data || null, resumo: op.descricao || op.titulo, criado_por: meu };
      const proximo = String(f.proximoPasso || '').trim();
      const tarefa = proximo ? { id: novoId(), conta_id: contaId, oportunidade_id: op.id, descricao: proximo, responsavel_id: op.responsavel_id, data_limite: f.dataProximo || null, concluida: false, concluida_em: null } : null;
      return { conta, contaPatch, contacto, oportunidade: op, interacao, tarefa };
    }
  };
})();
if (typeof module !== 'undefined') module.exports = CrmLeadLogica;
