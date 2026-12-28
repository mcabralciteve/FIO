// Registo de uma oportunidade nova em cartões — regras puras (sem ecrã nem rede), para se poderem testar.
// A interface está em crm.js (abrirOportunidade); quem valida a sério ao gravar continua a ser guardarOportunidadeDoForm.
const CrmNovaOpLogica = (() => {
  const CL = typeof CrmLogica !== 'undefined' ? CrmLogica : require('./crm-logica.js');
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

  return {
    // Pela ordem em que se percorrem. Só dois têm campos obrigatórios; os outros podem ficar em branco.
    CARTOES: [
      { id: 'oportunidade', nome: 'Oportunidade', obrigatorio: true },
      { id: 'origem', nome: 'Origem' },
      { id: 'estimativa', nome: 'Estimativa', obrigatorio: true },
      { id: 'previsao', nome: 'Previsão de execução' },
      { id: 'proximo', nome: 'Próximo passo' }
    ],
    // Cartão a seguir (dir 1) ou antes (dir -1); '' se não houver.
    vizinho(id, dir) {
      const c = this.CARTOES[this.CARTOES.findIndex(x => x.id === id) + dir];
      return c ? c.id : '';
    },

    // O que falta (ou está mal) para se poder criar: [{ cartao, texto }], pela ordem dos cartões. Vazio = pode criar-se.
    // d: { titulo, contaId, tipoId, etapaId, motivoId, fecho, responsavelId, refGiaf, dataContacto, erroEstimativa (ver CrmCatalogos.lerCampos), proximo, proximoData }
    // ctx: { etapas, hojeISO }
    faltas(d, ctx) {
      const f = [], junta = (cartao, texto) => f.push({ cartao, texto });
      if (!String(d.titulo || '').trim()) junta('oportunidade', 'Título');
      if (!d.contaId) junta('oportunidade', 'Conta');
      const etapa = (ctx.etapas || []).find(e => e.id === d.etapaId && e.tipo_id === d.tipoId);
      const enviada = CL.etapaEnviada(ctx.etapas, d.tipoId);
      if (!d.tipoId) junta('oportunidade', 'Tipo');
      if (!etapa) junta('oportunidade', 'Etapa');
      else if (etapa.categoria === 'perdida' && !d.motivoId) junta('oportunidade', 'Motivo da perda');
      else if (enviada && etapa.categoria === 'aberta' && etapa.ordem >= enviada.ordem) junta('oportunidade', `Etapa anterior a «${enviada.nome}»`);
      if (!d.fecho) junta('oportunidade', 'Data prevista de fecho');
      if (!d.responsavelId) junta('oportunidade', 'Responsável');
      const ref = String(d.refGiaf || '').trim();
      if (ref && !CL.refSoComAno(ref) && !CL.baseRefProposta(ref)) junta('oportunidade', 'Referência GIAF no formato AAAA/NNN');
      if (d.dataContacto && d.dataContacto > ctx.hojeISO) junta('origem', 'A data do contacto não pode ser no futuro');
      if (d.erroEstimativa) junta('estimativa', String(d.erroEstimativa).replace(/\.$/, ''));
      if (d.proximoData && !String(d.proximo || '').trim()) junta('proximo', 'Indica o próximo passo, ou limpa a data');
      return f;
    },

    // Numa oportunidade que já existe, a data prevista de fecho e o responsável não se podem apagar; as antigas que nunca os tiveram
    // continuam a gravar-se sem eles. Devolve '' ou a mensagem de erro.
    erroAoLimpar(antes, novo) {
      if (antes && antes.data_prevista_fecho && !novo.data_prevista_fecho) return 'A data prevista de fecho é obrigatória.';
      if (antes && antes.responsavel_id && !novo.responsavel_id) return 'O responsável comercial é obrigatório.';
      return '';
    },

    // O primeiro contacto (uma interação), ou null se não se indicou a data. A base exige um tipo: sem se perguntar qual foi, fica «outro».
    primeiroContacto(op, data) {
      if (!data) return null;
      const origem = String(op.origem || '').trim(), sobre = String(op.descricao || '').trim() || op.titulo;
      return {
        conta_id: op.conta_id, contacto_id: op.contacto_id || null, oportunidade_id: op.id, tipo: 'outro', data,
        resumo: `Primeiro contacto${origem ? ` (origem: ${origem})` : ''}: ${sobre}`
      };
    },

    // ---------- Escolha do responsável comercial ----------
    // pessoas: [{ id, nome, equipaId, deptIds }]. filtro: { texto (várias palavras, sem acentos: nome, área ou departamento), departamentoId, equipaId }.
    filtrarPessoas(pessoas, filtro, equipas, departamentos) {
      const f = filtro || {}, palavras = norm(f.texto).split(/\s+/).filter(Boolean);
      const nome = (lista, id) => ((lista || []).find(x => x.id === id) || {}).nome || '';
      return (pessoas || []).filter(p => {
        if (f.departamentoId && !(p.deptIds || []).includes(f.departamentoId)) return false;
        if (f.equipaId && p.equipaId !== f.equipaId) return false;
        const onde = norm([p.nome, nome(equipas, p.equipaId), ...(p.deptIds || []).map(d => nome(departamentos, d))].join(' '));
        return palavras.every(w => onde.includes(w));
      });
    },
    // Quem grava deixa de poder alterar a oportunidade se ela passar para esta pessoa? (numa nova, só depois dos minutos de criação)
    perdeEdicao(op, responsavelId, ctx) {
      const futura = { responsavel_id: responsavelId || null, criado_por_id: op && op.id ? op.criado_por_id : ctx.meuId, criado_em: '2000-01-01T00:00:00Z' };
      return !CL.podeAlterarOp(futura, ctx);
    }
  };
})();
if (typeof module !== 'undefined') module.exports = CrmNovaOpLogica;
