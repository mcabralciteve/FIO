// Reserva de viaturas: as outras pessoas (registadas na app) que vão na viatura. Vão em conhecimento no email do pedido.
// O nº de pessoas acompanha a lista e continua editável: se se escrever outro número, a diferença para a lista (gente de
// fora da app) mantém-se quando se junta ou tira um colega. A escolha é a de toda a app (js/selecao-pessoas.js). Regras puras testadas em tests/reserva-pessoas.test.js.
const ReservaPessoas = {
  escolhidas: [], // [{id, nome}]
  extras: 0,      // pessoas contadas além do requisitante e das escolhidas

  // ---------- Regras ----------
  numero(nEscolhidas, extras) { return Math.max(1, 1 + nEscolhidas + extras); },
  extrasDe(numero, nEscolhidas) { return numero - 1 - nEscolhidas; },
  // O que a nota ao lado do número explica. "quem": "tu", ou o nome de quem fez o pedido quando é outra pessoa a alterá-lo.
  nota(nEscolhidas, numero, quem) {
    const colegas = nEscolhidas === 1 ? '1 colega' : `${nEscolhidas} colegas`;
    if (!Number.isFinite(numero) || numero < 1) return '';
    const extras = this.extrasDe(numero, nEscolhidas);
    if (extras < 0) return `(menos do que as ${nEscolhidas + 1} pessoas indicadas — confirma)`;
    const partes = [quem || 'tu'];
    if (nEscolhidas) partes.push(colegas);
    if (extras) partes.push(`${extras} fora da lista`);
    return partes.length === 1 ? `(só ${partes[0]})` : `(${partes.join(' + ')})`;
  },
  // Quem ainda se pode juntar: pessoas ativas, tirando o requisitante e as que já estão na lista.
  candidatas(recursos, requisitanteId, escolhidas, inativa) {
    const fora = new Set([requisitanteId, ...(escolhidas || []).map(p => p.id)]);
    return (recursos || []).filter(r => !fora.has(r.id) && !(inativa && inativa(r)));
  },
  // Os endereços de quem vai (o email atual de cada pessoa) e os nomes de quem não tem.
  emails(escolhidas, recursos) {
    const emails = [], semEmail = [];
    (escolhidas || []).forEach(p => {
      const r = (recursos || []).find(x => x.id === p.id);
      const email = ((r && r.email) || '').trim();
      if (!email) semEmail.push(p.nome);
      else if (!emails.includes(email)) emails.push(email);
    });
    return { emails, semEmail };
  },
  // "A", "A e B", "A, B e C".
  juntar(nomes) {
    const n = (nomes || []).slice();
    if (n.length < 2) return n.join('');
    const ultimo = n.pop();
    return `${n.join(', ')} e ${ultimo}`;
  },

  // ---------- Ecrã ----------
  el(id) { return document.getElementById(id); },
  ligar() {
    const escolher = this.el('btnReservaEscolherPessoas'), etiquetas = this.el('reservaPessoasEscolhidas'), numero = this.el('reservaNumPessoas');
    if (!escolher || !etiquetas || !numero) return;
    escolher.addEventListener('click', () => this.escolher());
    etiquetas.addEventListener('click', ev => {
      const b = ev.target.closest('[data-tirar]');
      if (b && !b.disabled) this.tirar(b.dataset.tirar);
    });
    numero.addEventListener('input', () => {
      const v = Math.floor(Number(numero.value));
      if (numero.value !== '' && v >= 1) this.extras = this.extrasDe(v, this.escolhidas.length);
      this.mostrarNota();
    });
  },
  // Formulário de volta a vazio.
  reiniciar() {
    this.escolhidas = []; this.extras = 0;
    if (typeof document === 'undefined') return;
    this.mostrar();
  },
  // Um pedido já enviado volta ao formulário. "numPessoas" vem vazio nos pedidos antigos que não o registavam.
  carregar(participantes, numPessoas) {
    this.reiniciar();
    this.escolhidas = (participantes || []).map(p => ({ id: p.id, nome: p.nome }));
    const n = Math.floor(Number(numPessoas));
    this.extras = n >= 1 ? this.extrasDe(n, this.escolhidas.length) : 0;
    this.el('reservaNumPessoas').value = n >= 1 ? n : '';
    this.mostrar();
  },
  // Quem já ia mantém-se, mesmo que entretanto tenha ficado inativo e não apareça na escolha.
  escolher() {
    const S = App.state, requisitante = App.requisitanteDoFormReserva();
    SelecaoPessoas.abrir({
      titulo: 'Colegas que vão na viatura', varias: true, escolhidos: this.escolhidas.map(p => p.id),
      pessoas: this.candidatas(S.recursos, requisitante && requisitante.id, [], r => App.recursoInativo(r)),
      nota: 'Quem for de fora da app conta-se no nº de pessoas.',
      aoEscolher: ids => {
        this.escolhidas = ids.map(id => this.escolhidas.find(p => p.id === id) || { id, nome: SelecaoPessoas.nome(id) });
        this.atualizarNumero();
      }
    });
  },
  tirar(id) {
    this.escolhidas = this.escolhidas.filter(p => p.id !== id);
    this.atualizarNumero();
  },
  atualizarNumero() {
    this.el('reservaNumPessoas').value = this.numero(this.escolhidas.length, this.extras);
    this.mostrar();
  },
  mostrar() {
    const etiquetas = this.el('reservaPessoasEscolhidas');
    if (!etiquetas) return;
    const escolher = this.el('btnReservaEscolherPessoas');
    etiquetas.innerHTML = this.escolhidas.map(p => {
      const semEmail = !this.emails([p], App.state.recursos).emails.length;
      return `<span class="chip chip-pessoa">${escapeHtml(p.nome)}${semEmail ? ' <em>(sem email)</em>' : ''}` +
        `<button type="button" tabindex="-1" data-tirar="${escapeAttr(p.id)}" title="Retirar" aria-label="Retirar ${escapeAttr(p.nome)}"${escolher && escolher.disabled ? ' disabled' : ''}>${Icones.svg('x', 14)}</button></span>`;
    }).join('');
    this.mostrarNota();
    if (typeof ReservaCartoes !== 'undefined') ReservaCartoes.atualizar();
  },
  mostrarNota() {
    const nota = this.el('reservaNumPessoasHint'), numero = this.el('reservaNumPessoas');
    if (!nota || !numero) return;
    const requisitante = App.requisitanteDoFormReserva();
    const quem = requisitante && requisitante.id !== App.perfilAtual()?.recursoId ? requisitante.nome : 'tu';
    nota.textContent = this.nota(this.escolhidas.length, Math.floor(Number(numero.value || NaN)), quem);
  }
};
if (typeof module !== 'undefined') module.exports = ReservaPessoas;
