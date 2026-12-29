// Reserva de viaturas: as outras pessoas (registadas na app) que vão na viatura. Vão em conhecimento no email do pedido.
// O nº de pessoas acompanha a lista e continua editável: se se escrever outro número, a diferença para a lista (gente de
// fora da app) mantém-se quando se junta ou tira um colega. Regras puras testadas em tests/reserva-pessoas.test.js.
const ReservaPessoas = {
  MAXIMO: 30, // colegas mostrados de cada vez
  escolhidas: [], // [{id, nome}]
  extras: 0,      // pessoas contadas além do requisitante e das escolhidas
  filtro: { departamentoId: '', equipaId: '' },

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
  // Os departamentos e as áreas (equipas) com alguém para escolher; escolhido o departamento, só as áreas dele.
  // pessoas: [{ id, nome, equipaId, deptIds }].
  opcoesFiltro(pessoas, equipas, departamentos, departamentoId) {
    const porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt');
    return {
      departamentos: (departamentos || []).filter(d => pessoas.some(p => p.deptIds.includes(d.id))).sort(porNome),
      areas: (equipas || []).filter(e => (!departamentoId || e.departamentoId === departamentoId) && pessoas.some(p => p.equipaId === e.id)).sort(porNome)
    };
  },
  // A lista nunca abre com toda a gente: só depois de se escolher o departamento ou a área, ou de se escreverem duas letras.
  podeListar(filtro, texto) { return !!(filtro.departamentoId || filtro.equipaId || String(texto || '').trim().length >= 2); },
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
    const campo = this.el('reservaPessoaProcura'), lista = this.el('reservaPessoasLista'), dep = this.el('reservaPessoaDep'), area = this.el('reservaPessoaArea'),
      etiquetas = this.el('reservaPessoasEscolhidas'), numero = this.el('reservaNumPessoas');
    if (!campo || !lista || !dep || !area || !etiquetas || !numero) return;
    campo.addEventListener('input', () => this.mostrarLista());
    campo.addEventListener('keydown', ev => { if (ev.key === 'Enter') ev.preventDefault(); });   // aqui o Enter nunca envia o pedido
    dep.addEventListener('change', () => { this.filtro.departamentoId = dep.value; this.mostrarLista(); });
    area.addEventListener('change', () => { this.filtro.equipaId = area.value; this.mostrarLista(); });
    lista.addEventListener('click', ev => {
      const b = ev.target.closest('[data-pessoa]');
      if (!b || b.disabled) return;
      const id = b.dataset.pessoa, r = App.state.recursos.find(x => x.id === id);
      if (this.escolhidas.some(p => p.id === id)) this.tirar(id); else if (r) this.juntarPessoa(r);
      const novo = lista.querySelector(`[data-pessoa="${CSS.escape(id)}"]`);   // a lista foi redesenhada: o cursor fica onde estava
      if (novo) novo.focus({ preventScroll: true });
    });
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
    this.filtro = { departamentoId: '', equipaId: '' };
    if (typeof document === 'undefined') return;
    const campo = this.el('reservaPessoaProcura');
    if (campo) campo.value = '';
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
  juntarPessoa(pessoa) {
    if (this.escolhidas.some(p => p.id === pessoa.id)) return;
    this.escolhidas.push({ id: pessoa.id, nome: pessoa.nome });
    this.atualizarNumero();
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
    const campo = this.el('reservaPessoaProcura');
    etiquetas.innerHTML = this.escolhidas.map(p => {
      const semEmail = !this.emails([p], App.state.recursos).emails.length;
      return `<span class="chip chip-pessoa">${escapeHtml(p.nome)}${semEmail ? ' <em>(sem email)</em>' : ''}` +
        `<button type="button" tabindex="-1" data-tirar="${escapeAttr(p.id)}" title="Retirar" aria-label="Retirar ${escapeAttr(p.nome)}"${campo && campo.disabled ? ' disabled' : ''}>${Icones.svg('x', 14)}</button></span>`;
    }).join('');
    this.mostrarNota();
    this.mostrarLista();
    if (typeof ReservaCartoes !== 'undefined') ReservaCartoes.atualizar();
  },
  mostrarNota() {
    const nota = this.el('reservaNumPessoasHint'), numero = this.el('reservaNumPessoas');
    if (!nota || !numero) return;
    const requisitante = App.requisitanteDoFormReserva();
    const quem = requisitante && requisitante.id !== App.perfilAtual()?.recursoId ? requisitante.nome : 'tu';
    nota.textContent = this.nota(this.escolhidas.length, Math.floor(Number(numero.value || NaN)), quem);
  },
  // Os colegas que se podem juntar, pelos filtros; quem já vai fica marcado e um clique retira-o.
  mostrarLista() {
    const lista = this.el('reservaPessoasLista'), dep = this.el('reservaPessoaDep'), area = this.el('reservaPessoaArea'), campo = this.el('reservaPessoaProcura');
    if (!lista || !dep || !area || !campo) return;
    const S = App.state, requisitante = App.requisitanteDoFormReserva();
    const pessoas = this.candidatas(S.recursos, requisitante && requisitante.id, [], r => App.recursoInativo(r))
      .map(r => ({ id: r.id, nome: r.nome, equipaId: r.equipaId || '', deptIds: PessoasLogica.departamentosDaPessoa(r, S) }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    const f = this.filtro;
    if (!this.opcoesFiltro(pessoas, S.equipas, S.departamentos, '').departamentos.some(d => d.id === f.departamentoId)) f.departamentoId = '';
    const o = this.opcoesFiltro(pessoas, S.equipas, S.departamentos, f.departamentoId);
    if (!o.areas.some(e => e.id === f.equipaId)) f.equipaId = '';   // a área era de outro departamento
    this.preencher(dep, o.departamentos, f.departamentoId, 'Todos');
    this.preencher(area, o.areas, f.equipaId, 'Todas');
    const nome = (l, id) => ((l || []).find(x => x.id === id) || {}).nome || '';
    const nota = t => `<div class="sugestoes-nota">${t}</div>`;
    if (!this.podeListar(f, campo.value)) { lista.innerHTML = nota('Escolhe o departamento e a área, ou escreve o nome do colega.'); return; }
    const todas = CrmNovaOpLogica.filtrarPessoas(pessoas, { texto: campo.value, departamentoId: f.departamentoId, equipaId: f.equipaId }, S.equipas, S.departamentos);
    if (!todas.length) { lista.innerHTML = nota('Ninguém com esta pesquisa. Se for de fora da app, conta-o no nº de pessoas.'); return; }
    lista.innerHTML = todas.slice(0, this.MAXIMO).map(p => {
      const vai = this.escolhidas.some(x => x.id === p.id), onde = [nome(S.equipas, p.equipaId), ...p.deptIds.map(d => nome(S.departamentos, d))].filter(Boolean).join(' · ');
      return `<button type="button" class="crm-escolha-item${vai ? ' ativo' : ''}" data-pessoa="${escapeAttr(p.id)}" aria-pressed="${vai}"${campo.disabled ? ' disabled' : ''}>` +
        `<span><b>${escapeHtml(p.nome)}</b>${onde ? `<br><small>${escapeHtml(onde)}</small>` : ''}</span><small>${vai ? '✓ vai' : 'Juntar'}</small></button>`;
    }).join('') + (todas.length > this.MAXIMO ? nota(`Mais ${todas.length - this.MAXIMO}: escolhe a área ou escreve o nome.`) : '');
  },
  // Só redesenha as opções quando mudam, para não fechar uma lista aberta.
  preencher(campo, itens, valor, todos) {
    const html = `<option value="">${todos}</option>` + itens.map(i => `<option value="${escapeAttr(i.id)}">${escapeHtml(i.nome)}</option>`).join('');
    if (campo._html !== html) { campo.innerHTML = html; campo._html = html; }
    campo.value = valor;
  }
};
if (typeof module !== 'undefined') module.exports = ReservaPessoas;
