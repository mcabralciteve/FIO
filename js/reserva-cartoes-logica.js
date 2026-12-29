// Pedido de reserva de viatura em cartões: que cartões há e o que falta para se poder enviar — regras puras (sem ecrã nem rede).
// O ecrã está em reserva-cartoes.js; quem valida a sério ao enviar continua a ser App.submeterFormReservaViatura.
const ReservaCartoesLogica = {
  CARTOES: ['motivo', 'destino', 'pessoas', 'conferir'],
  MAX_PESSOAS: 9,
  // Cartão a seguir (dir 1) ou antes (dir -1); '' se não houver.
  vizinho(id, dir) { return this.CARTOES[this.CARTOES.indexOf(id) + dir] || ''; },
  // O que falta (ou está mal): [{ cartao, texto }], pela ordem dos cartões. Vazio = pode enviar-se.
  // d: os campos como estão no formulário (texto). projetoOutro: escolheu-se "Outro projeto" e o nome escreve-se em nomeProjeto.
  faltas(d) {
    const f = [], vazio = v => !String(v == null ? '' : v).trim();
    const junta = (cartao, texto) => f.push({ cartao, texto }), exige = (cartao, valor, texto) => { if (vazio(valor)) junta(cartao, texto); };
    exige('motivo', d.tipo, 'Associar a');
    if (d.tipo === 'projeto') {
      if (d.projetoOutro) exige('motivo', d.nomeProjeto, 'Nome do projeto');
      else exige('motivo', d.projetoId, 'Projeto');
    }
    exige('motivo', d.justificacao, 'Justificação');
    exige('destino', d.empresa, 'Empresa / Evento');
    exige('destino', d.localidade, 'Localidade');
    exige('destino', d.dataInicio, 'Data de início');
    exige('destino', d.horaInicio, 'Hora de início');
    exige('destino', d.dataFim, 'Data de fim');
    exige('destino', d.horaFim, 'Hora de fim');
    if (d.dataInicio && d.dataFim && (d.dataFim < d.dataInicio || (d.dataFim === d.dataInicio && d.horaInicio && d.horaFim && d.horaFim <= d.horaInicio))) {
      junta('destino', 'O fim tem de ser depois do início');
    }
    if (vazio(d.distanciaKm)) junta('destino', 'Distância');
    else if (!/^\d+$/.test(String(d.distanciaKm).trim())) junta('destino', 'Distância em km, sem casas decimais');
    const n = Number(d.numPessoas);
    if (vazio(d.numPessoas) || !Number.isInteger(n) || n < 1 || n > this.MAX_PESSOAS) junta('pessoas', `Nº de pessoas (de 1 a ${this.MAX_PESSOAS})`);
    exige('conferir', d.dataPedido, 'Data do pedido');
    return f;
  }
};
if (typeof module !== 'undefined') module.exports = ReservaCartoesLogica;
