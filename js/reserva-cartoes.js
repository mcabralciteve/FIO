// Pedido de reserva de viatura em cartões: navegação, o que falta e o resumo final. Os campos são os do formulário
// (index.html) e quem os lê e envia é o App; aqui só se mostra. Regras em reserva-cartoes-logica.js.
const ReservaCartoes = {
  atual: 'motivo',
  visitados: new Set(),
  datasAuto: {},  // as datas e horas que a app preencheu (ver ReservaCartoesLogica.preencherDatas)
  falha: null,   // o último envio falhou: { registar: o pedido tal como estava, se não se sabe se o email saiu }
  el(id) { return document.getElementById(id); },
  valor(id) { const c = this.el(id); return c ? c.value.trim() : ''; },
  ligar() {
    const raiz = this.el('reservaCartoes');
    if (!raiz) return;
    raiz.addEventListener('click', ev => {
      const ir = ev.target.closest('[data-reserva-ir]'), tipo = ev.target.closest('[data-reserva-tipo]');
      if (ir) this.ir(ir.dataset.reservaIr);
      else if (tipo) {
        const campo = this.el('reservaTipoAssociacao');
        if (campo.value === tipo.dataset.reservaTipo) return;   // voltar a escolher o mesmo apagava o que se editou
        campo.value = tipo.dataset.reservaTipo;
        // Chama-se o App em vez de lançar um "change": a app bloqueia os eventos que não vêm da pessoa (gestores de passwords).
        App.renderFormReservaViatura();
        App.preencherAutomaticosReserva();
        this.atualizar();
      }
    });
    this.el('reservaDataInicio').addEventListener('change', () => this.preencherDatas('data'));
    this.el('reservaHoraInicio').addEventListener('change', () => this.preencherDatas('hora'));
    ['input', 'change'].forEach(t => raiz.addEventListener(t, () => this.atualizar()));
    this.el('btnReservaAnterior').addEventListener('click', () => this.ir(ReservaCartoesLogica.vizinho(this.atual, -1)));
    this.el('btnReservaSeguinte').addEventListener('click', () => this.ir(ReservaCartoesLogica.vizinho(this.atual, 1)));
    [['btnReservaTeste', 'teste'], ['btnReservaPrograma', 'programa'], ['btnReservaRegistar', 'registar']]
      .forEach(([id, modo]) => this.el(id).addEventListener('click', () => App.submeterFormReservaViatura(modo)));
    this.atualizar();
  },
  // Só se pode registar sem voltar a enviar enquanto o pedido for exatamente o que se tentou enviar.
  retrato() { return JSON.stringify([this.dados(), this.valor('reservaGestor'), ReservaPessoas.escolhidas]); },
  falhou(semResposta) { this.falha = { registar: semResposta ? this.retrato() : '' }; },
  preencherDatas(mudou) {
    const r = ReservaCartoesLogica.preencherDatas(this.dados(), this.datasAuto, mudou), v = r.valores;
    this.datasAuto = r.auto;
    [['reservaHoraInicio', v.horaInicio], ['reservaDataFim', v.dataFim], ['reservaHoraFim', v.horaFim]]
      .forEach(([id, valor]) => { const c = this.el(id); if (c.value !== valor) c.value = valor; });
  },
  // Pedido novo: volta ao primeiro cartão.
  reiniciar() {
    this.atual = 'motivo';
    this.falha = null;
    this.datasAuto = {};
    this.visitados.clear();
    this.atualizar();
  },
  // Um pedido já enviado abre logo no resumo, com um botão para alterar cada parte.
  abrirNoResumo() {
    ReservaCartoesLogica.CARTOES.forEach(c => this.visitados.add(c));
    this.atual = 'conferir';
    this.falha = null;
    this.datasAuto = {};
    this.atualizar();
  },
  ir(id) {
    if (!id) return;
    this.visitados.add(this.atual);
    this.atual = id;
    this.atualizar();
    const campo = this.el('reservaCartoes').querySelector(`[data-reserva-cartao="${id}"]`)
      .querySelector('input:not([type=hidden]):not([disabled]),select:not([hidden]):not([disabled]),textarea:not([disabled])');
    if (campo && id !== 'conferir') campo.focus({ preventScroll: true });
  },
  dados() {
    const projeto = this.valor('reservaProjeto');
    return {
      tipo: this.valor('reservaTipoAssociacao'), projetoId: projeto, projetoOutro: projeto === App.RESERVA_PROJETO_OUTRO, nomeProjeto: this.valor('reservaProjetoOutro'),
      justificacao: this.valor('reservaJustificacao'), empresa: this.valor('reservaEmpresa'), localidade: this.valor('reservaLocalidade'),
      dataInicio: this.valor('reservaDataInicio'), horaInicio: this.valor('reservaHoraInicio'), dataFim: this.valor('reservaDataFim'), horaFim: this.valor('reservaHoraFim'),
      distanciaKm: this.valor('reservaDistanciaKm'), numPessoas: this.valor('reservaNumPessoas'), dataPedido: this.valor('reservaDataPedido')
    };
  },
  atualizar() {
    const raiz = typeof document === 'undefined' ? null : this.el('reservaCartoes');
    if (!raiz) return;
    const d = this.dados(), faltas = ReservaCartoesLogica.faltas(d), form = this.el('formReservaViatura');
    const bloqueado = form.dataset.bloqueado === '1', aEnviar = form.dataset.aEnviar === '1';
    raiz.querySelectorAll('.crm-passo').forEach(b => {
      const id = b.dataset.reservaIr, atual = id === this.atual, visto = this.visitados.has(id) && !atual, falta = faltas.some(f => f.cartao === id);
      b.classList.toggle('ativo', atual);
      if (atual) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      b.classList.toggle('feito', visto && !falta);
      b.classList.toggle('falta', visto && falta);
    });
    raiz.querySelectorAll('[data-reserva-cartao]').forEach(s => { s.hidden = s.dataset.reservaCartao !== this.atual; });
    raiz.querySelectorAll('[data-reserva-tipo]').forEach(b => {
      const sim = b.dataset.reservaTipo === d.tipo;
      b.classList.toggle('ativo', sim);
      b.setAttribute('aria-pressed', String(sim));
    });
    const ultimo = !ReservaCartoesLogica.vizinho(this.atual, 1), enviar = this.el('btnReservaViatura');
    this.el('btnReservaAnterior').disabled = bloqueado || !ReservaCartoesLogica.vizinho(this.atual, -1);
    this.el('btnReservaSeguinte').hidden = ultimo;
    enviar.hidden = !ultimo;
    // Fora do último cartão fica também inativo: assim o Enter num campo nunca envia o pedido sem se ver o resumo.
    const parado = bloqueado || aEnviar || !ultimo || faltas.length > 0, destinos = App.destinatariosReserva(), semPara = !destinos.para.length;
    enviar.disabled = parado || semPara;
    raiz.inert = aEnviar;   // o que se envia é o que está no ecrã
    const botao = (id, ver, inativo) => { this.el(id).hidden = !ultimo || !ver; this.el(id).disabled = inativo; };
    botao('btnReservaTeste', true, parado || semPara);
    botao('btnReservaPrograma', !!this.falha || semPara, parado);
    botao('btnReservaRegistar', !!(this.falha && this.falha.registar && this.falha.registar === this.retrato()), parado);
    this.el('reservaFaltas').innerHTML = !bloqueado && faltas.length
      ? 'Falta: ' + faltas.map(f => `<button type="button" class="crm-falta" data-reserva-ir="${f.cartao}">${escapeHtml(f.texto)}</button>`).join('') : '';
    if (ultimo) this.el('reservaResumo').innerHTML = this.resumo(d, bloqueado, destinos);
  },
  resumo(d, bloqueado, destinos) {
    const e = v => escapeHtml(v || '—'), dia = v => v ? escapeHtml(v.split('-').reverse().join('/')) : '—';
    const lista = this.el('reservaProjeto'), opcao = lista.selectedOptions[0], req = App.requisitanteDoFormReserva(), original = App.reservaEmAlteracao();
    const associado = d.tipo !== 'projeto' ? App.RESERVA_TIPOS_ATIVIDADE[d.tipo] : d.projetoOutro ? d.nomeProjeto : d.projetoId && opcao ? opcao.textContent : '';
    const requisitante = original ? original.requisitanteNome : req ? req.nome : '', gestor = this.valor('reservaGestor');
    const linha = (titulo, cartao, html) => `<div><span class="reserva-resumo-titulo">${titulo}</span><div>${html}</div>${cartao
      ? `<button type="button" class="btn btn-sm" data-reserva-ir="${cartao}" aria-label="Alterar ${titulo.toLowerCase()}"${bloqueado ? ' disabled' : ''}>Alterar</button>` : '<span></span>'}</div>`;
    return linha('Motivo', 'motivo', `<b>${e(associado)}</b><br>${e(d.justificacao)}${gestor ? `<br><small>Gestor: ${escapeHtml(gestor)}</small>` : ''}`) +
      linha('Destino e datas', 'destino', `<b>${e(d.empresa)}</b>, ${e(d.localidade)} (${e(d.distanciaKm)} km, ida e volta)<br>De ${dia(d.dataInicio)} ${escapeHtml(d.horaInicio)} até ${dia(d.dataFim)} ${escapeHtml(d.horaFim)}`) +
      linha('Pessoas', 'pessoas', `${e(ReservaPessoas.juntar([requisitante, ...ReservaPessoas.escolhidas.map(p => p.nome)].filter(Boolean)))}<br><small>${e(d.numPessoas)} na viatura</small>`) +
      linha('Automático', '', `Requisitante: ${e(requisitante)}<br>Área / Unidade: ${e(this.valor('reservaArea'))}<br>Chefia direta: ${e(this.valor('reservaChefia'))}`) +
      linha('Email', '', `Para: ${destinos.para.length ? escapeHtml(destinos.para.join('; ')) : '<span class="reserva-aviso">faltam os emails da equipa de viaturas (o Administrador configura em Configurações → Viaturas)</span>'}<br>` +
        `Em cópia: ${e(destinos.cc.join('; '))}<br>Anexo: Mapa de Despesas (DFRH-008/12), em Excel`);
  }
};
