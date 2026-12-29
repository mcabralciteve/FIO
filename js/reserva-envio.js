// Envio do pedido de viatura pela própria app, com o Excel em anexo (Edge Function "viatura-enviar").
// Quem recebe: a equipa de viaturas; em cópia, quem vai e quem pede. A função volta a calcular os destinatários e só envia se
// forem os que a pessoa viu no resumo. Regras testadas em tests/reserva-envio.test.js.
const ReservaEnvio = {
  // ids: quem fica em cópia (participantes, requisitante e quem envia). inativa(r): já saiu da empresa.
  destinatarios(emailsViaturas, ids, recursos, inativa) {
    const vistos = new Set(), limpar = l => l.map(x => String(x || '').trim()).filter(x => x && !vistos.has(x.toLowerCase()) && vistos.add(x.toLowerCase()));
    const para = limpar(emailsViaturas || []);
    return { para, cc: limpar((ids || []).map(id => (recursos || []).find(r => r.id === id)).filter(r => r && !(inativa && inativa(r))).map(r => r.email)) };
  },
  // O que dizer de uma resposta com erro. semResposta: não se sabe se o email saiu, por isso não se pode repetir às cegas.
  lerErro(status, corpo) {
    if (corpo && corpo.erro) return { erro: corpo.erro, semResposta: false };
    if (status === 404) return { erro: 'O envio pela app ainda não está instalado.', semResposta: false };
    return { erro: 'Não tive resposta do envio. Antes de repetires, vê na tua caixa de email se chegou a cópia.', semResposta: true };
  },
  // Devolve { para } se enviou, ou { erro, semResposta }.
  async enviar(corpo, blob) {
    const excelBase64 = OrcEnvio.base64DeBuffer(await blob.arrayBuffer());
    try {
      const { data, error } = await supabaseClient.functions.invoke('viatura-enviar', { body: Object.assign({ excelBase64 }, corpo) });
      if (!error) return data && data.ok ? { para: data.para || [] } : this.lerErro(200, data);
      let detalhe = null;
      try { detalhe = await error.context.json(); } catch (e) { /* sem resposta legível */ }
      return this.lerErro(error.context && error.context.status, detalhe);
    } catch (err) {
      console.error(err);
      return this.lerErro(0, null);
    }
  }
};
if (typeof module !== 'undefined') module.exports = ReservaEnvio;
