// Propostas: o registo em cartões, o que falta para enviar ou aceitar, e o quadro (kanban) por estados — regras puras (sem ecrã nem rede).
// A interface está em crm.js (renderPropostas). Ao contrário das etapas do funil, os estados da proposta são fixos.
const CrmPropostasLogica = {
  // ---------- Registo de uma proposta nova, em cartões ----------
  CARTOES: [
    { id: 'oportunidade', nome: 'Oportunidade', obrigatorio: true },
    { id: 'documento', nome: 'Documento', obrigatorio: true },
    { id: 'faturacao', nome: 'Faturação' }
  ],
  vizinho(id, dir) {
    const c = this.CARTOES[this.CARTOES.findIndex(x => x.id === id) + dir];
    return c ? c.id : '';
  },
  // O que falta para se poder criar: [{ cartao, texto }]. d: { contaId, oportunidadeId, caminho, erroPlano }.
  faltasNova(d) {
    const f = [], junta = (cartao, texto) => f.push({ cartao, texto });
    if (!d.contaId) junta('oportunidade', 'Cliente');
    if (!d.oportunidadeId) junta('oportunidade', 'Oportunidade');
    if (!String(d.caminho || '').trim()) junta('documento', 'Diretório');
    if (d.erroPlano) junta('faturacao', String(d.erroPlano).replace(/\.$/, ''));
    return f;
  },

  // ---------- Enviar ou aceitar ----------
  // O que impede uma proposta de ser enviada ou aceite: o nº GIAF e a faturação toda definida. Lista de textos; vazia = pode avançar.
  // d: { candidatura (I&D: tem referência própria e não se fatura), refGiaf, plano: [{ pct }], semPlano (o plano é o do projeto, ou não está instalado) }
  faltasParaAvancar(d) {
    if (d.candidatura) return [];
    const f = [];
    if (!String(d.refGiaf || '').trim()) f.push('Falta o nº GIAF: preenche-o na ficha da oportunidade.');
    if (!d.semPlano) {
      const soma = Math.round((d.plano || []).reduce((s, p) => s + (Number(p.pct) || 0), 0) * 100) / 100;
      if (!(soma > 0)) f.push('Falta definir a faturação da proposta.');
      else if (soma !== 100) f.push(`A faturação soma ${String(soma).replace('.', ',')}%: tem de somar 100%.`);
    }
    return f;
  },
  // Ao gravar a ficha: só se exige ao passar a enviada/aceite, ou para não estragar uma que já estava completa. As antigas incompletas gravam-se.
  impedeGravar(estadoAntes, estadoDepois, faltasAntes, faltasDepois) {
    if (!['enviada', 'aceite'].includes(estadoDepois) || !faltasDepois.length) return false;
    return estadoAntes !== estadoDepois || !faltasAntes.length;
  },

  // ---------- Oportunidade ganha ----------
  // Uma oportunidade só passa a Ganha com uma proposta aceite: a que já está enviada passa a aceite nesse momento; um rascunho bloqueia.
  // propostas: as da oportunidade; ctx: { nome, semEtapaEnvio (I&D: aceita-se a partir do rascunho), faltasDe(p) → [textos] }
  // Devolve { ok, erros, proposta (a que fica aceite), aceitar (ainda é preciso passá-la a aceite) }.
  aoGanhar(propostas, ctx) {
    const c = ctx || {}, nome = c.nome || 'proposta', erros = [];
    const l = (propostas || []).slice().sort((a, b) => (b.versao || 0) - (a.versao || 0));
    const proposta = l.find(p => p.estado === 'aceite') || l.find(p => p.estado === 'enviada' || (p.estado === 'rascunho' && c.semEtapaEnvio)) || null;
    const aceitar = !!proposta && proposta.estado !== 'aceite';
    const rascunhos = l.filter(p => p.estado === 'rascunho' && p !== proposta);
    if (rascunhos.length) {
      const quais = rascunhos.map(p => p.referencia_giaf || 'v' + p.versao).join(', ');
      erros.push(proposta ? `Há outra ${nome} em rascunho (${quais}): apaga-a, se não vai ser usada, ou envia-a.` : `A ${nome} ${quais} ainda está em rascunho: marca-a primeiro como enviada.`);
    } else if (!proposta) erros.push(`Falta uma ${nome} enviada ou aceite.`);
    if (aceitar && c.faltasDe) erros.push(...c.faltasDe(proposta));
    return { ok: !erros.length, erros, proposta, aceitar };
  },
  // O que está por regularizar nas propostas de uma oportunidade já ganha; '' = em ordem.
  porRegularizar(propostas, nome) {
    const tem = e => (propostas || []).some(p => p.estado === e), n = nome || 'proposta';
    if (tem('aceite')) return tem('rascunho') ? `Outra ${n} em rascunho` : '';
    if (tem('rascunho')) return `${n[0].toUpperCase() + n.slice(1)} em rascunho`;
    if (tem('enviada')) return `${n[0].toUpperCase() + n.slice(1)} enviada, por aceitar`;
    return (propostas || []).length ? `Sem ${n} aceite` : `Sem ${n}`;
  },

  // ---------- Quadro ----------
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
  // ctx: { vigenteEnvioId (a proposta que a ação de enviar usaria), orcamentoEnviado (tem um orçamento enviado ou validado), nome ('proposta'|'candidatura'),
  //        semEtapaEnvio (o tipo de oportunidade não tem a etapa «Proposta enviada», como os de I&D: aí a resposta regista-se a partir do rascunho),
  //        ganhaComAceite (a oportunidade está ganha e tem uma proposta aceite: não volta a ter rascunhos nem perde a aceite) }
  aoLargar(p, para, ctx) {
    if (!p || p.estado === para || !this.COLUNAS.includes(para)) return null;
    const c = ctx || {}, nome = c.nome || 'proposta', de = p.estado;
    const recusar = texto => ({ acao: 'recusar', texto }), gravar = { acao: 'gravar', texto: '' };
    if (para === 'anulada') return recusar(`Uma ${nome} só fica anulada quando a oportunidade recua para uma etapa anterior ao envio.`);
    if (c.ganhaComAceite && (de === 'aceite' || para === 'rascunho')) return recusar(`A oportunidade está ganha com uma ${nome} aceite: para mexer nisso, reabre primeiro a oportunidade.`);
    if (para === 'enviada') {
      if (de === 'rascunho') {
        if (c.semEtapaEnvio) return recusar(`Este tipo de oportunidade não tem etapa de envio: a ${nome} passa diretamente a aceite, rejeitada ou expirada.`);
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
    if (de === 'anulada' || (de === 'rascunho' && !c.semEtapaEnvio)) return recusar(`Só depois de enviada é que a ${nome} pode ficar aceite, rejeitada ou expirada.`);
    return gravar;
  },
  // Estados que se podem escolher na ficha: o atual e os que o quadro também deixaria gravar.
  estadosNaFicha(p, ctx) {
    return this.COLUNAS.filter(e => e === p.estado || (this.aoLargar(p, e, ctx) || {}).acao === 'gravar');
  }
};
if (typeof module !== 'undefined') module.exports = CrmPropostasLogica;
