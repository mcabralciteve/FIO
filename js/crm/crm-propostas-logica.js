// Quadro (kanban) das Propostas: colunas por estado e o que se pode fazer ao arrastar um cartão — regras puras (sem ecrã nem rede).
// A interface está em crm.js (renderPropostas). Ao contrário das etapas do funil, os estados da proposta são fixos.
const CrmPropostasLogica = {
  COLUNAS: ['rascunho', 'enviada', 'aceite', 'rejeitada', 'expirada', 'anulada'],

  // [{ estado, propostas, total }], por esta ordem e com todas as colunas, mesmo vazias. As mais recentes primeiro (envio, senão criação).
  colunas(propostas, valorDe) {
    const quando = p => String(p.data_envio || p.criado_em || '');
    return this.COLUNAS.map(estado => {
      const lista = (propostas || []).filter(p => p.estado === estado).sort((a, b) => quando(b).localeCompare(quando(a)));
      return { estado, propostas: lista, total: lista.reduce((s, p) => s + (Number(valorDe(p)) || 0), 0) };
    });
  },

  // O que acontece ao largar a proposta na coluna "para": null (nada) ou { acao, texto }:
  //   'enviar'  abre a ação «Marcar proposta como enviada» (orçamento + proposta + etapa, com os pré-requisitos)
  //   'gravar'  muda só o estado da proposta
  //   'recusar' não muda nada; "texto" diz porquê e o que fazer
  // ctx: { vigenteEnvioId (a proposta que a ação de enviar usaria), orcamentoEnviado (tem um orçamento enviado ou validado), nome ('proposta'|'candidatura') }
  aoLargar(p, para, ctx) {
    if (!p || p.estado === para || !this.COLUNAS.includes(para)) return null;
    const c = ctx || {}, nome = c.nome || 'proposta', de = p.estado;
    const recusar = texto => ({ acao: 'recusar', texto }), gravar = { acao: 'gravar', texto: '' };
    if (para === 'anulada') return recusar(`Uma ${nome} só fica anulada quando a oportunidade recua para uma etapa anterior ao envio.`);
    if (para === 'enviada') {
      if (de === 'rascunho') {
        // A ação envia sempre a que está em vigor: arrastar uma versão antiga não pode enviar outra sem se dar por isso.
        return c.vigenteEnvioId === p.id ? { acao: 'enviar', texto: '' } : recusar(`Esta não é a ${nome} em vigor da oportunidade: só essa se pode marcar como enviada.`);
      }
      // Desfazer um engano: volta a «Enviada» a que já o tinha sido.
      if (de !== 'anulada' && p.data_envio && c.orcamentoEnviado) return gravar;
      return recusar(`Passa primeiro a ${nome} a rascunho e depois marca-a como enviada.`);
    }
    if (para === 'rascunho') {
      if (de === 'enviada') return recusar(`Para retirar o envio, recua a oportunidade de etapa: a ${nome} e o orçamento ficam anulados e podes reativá-los.`);
      if (de === 'aceite') return recusar(`Uma ${nome} aceite não volta a rascunho: cria uma nova versão.`);
      return gravar;
    }
    // Aceite, rejeitada e expirada são respostas a algo que já foi enviado.
    if (de === 'rascunho' || de === 'anulada') return recusar(`Só depois de enviada é que a ${nome} pode ficar aceite, rejeitada ou expirada.`);
    return gravar;
  }
};
if (typeof module !== 'undefined') module.exports = CrmPropostasLogica;
