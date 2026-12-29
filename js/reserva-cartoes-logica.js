// Pedido de reserva de viatura em cartões: que cartões há e o que falta para se poder enviar — regras puras (sem ecrã nem rede).
// O ecrã está em reserva-cartoes.js; quem valida a sério ao enviar continua a ser App.submeterFormReservaViatura.
const ReservaCartoesLogica = {
  CARTOES: ['motivo', 'destino', 'pessoas', 'conferir'],
  MAX_PESSOAS: 9,
  // Cartão a seguir (dir 1) ou antes (dir -1); '' se não houver.
  vizinho(id, dir) { return this.CARTOES[this.CARTOES.indexOf(id) + dir] || ''; },
  HORA_INICIO: '09:00',
  DURACAO_H: 4,
  // Datas e horas por defeito. Ao escolher a data de início (mudou = 'data'): começa às 09:00 e acaba no mesmo dia, 4 horas depois.
  // Ao mudar a hora de início (mudou = 'hora'), o fim acompanha. O que a pessoa escreveu não se altera, salvo um fim anterior ao início.
  // d: { dataInicio, horaInicio, dataFim, horaFim }; auto: os valores que a app tinha posto. Devolve { valores, auto }.
  preencherDatas(d, auto, mudou) {
    const v = { dataInicio: d.dataInicio, horaInicio: d.horaInicio, dataFim: d.dataFim, horaFim: d.horaFim }, novo = Object.assign({}, auto);
    const livre = k => !d[k] || d[k] === (auto || {})[k];
    if (!v.dataInicio) return { valores: v, auto: novo };
    if (mudou === 'data' && livre('horaInicio')) v.horaInicio = novo.horaInicio = this.HORA_INICIO;
    if (!v.horaInicio) return { valores: v, auto: novo };
    const [a, m, dia] = v.dataInicio.split('-').map(Number), [h, min] = v.horaInicio.split(':').map(Number);
    const fim = new Date(Date.UTC(a, m - 1, dia, h + this.DURACAO_H, min)).toISOString();   // UTC só para somar: não há fusos aqui
    const horaLivre = livre('horaFim');
    if (horaLivre) v.horaFim = novo.horaFim = fim.slice(11, 16);
    if (livre('dataFim') || v.dataFim < v.dataInicio) v.dataFim = novo.dataFim = horaLivre ? fim.slice(0, 10) : v.dataInicio;
    return { valores: v, auto: novo };
  },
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
