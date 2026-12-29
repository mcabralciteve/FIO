// Registo do Dia → Vista de equipa: calendário do mês com o preenchimento de cada dia (cores) e, ao clicar num dia, o detalhe
// por pessoa e os registos de cada uma. As regras (cores, horas esperadas, ordem) estão em js/preenchimento-dia-logica.js.
const VistaEquipa = {
  dia: null,            // dia aberto no painel ('AAAA-MM-DD') ou null
  abertas: new Set(),   // ids das pessoas com os registos à vista no painel

  NOMES_MES: ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'],
  DIAS: ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'],
  h(n) { return (Math.round(n * 100) / 100).toLocaleString('pt-PT', { maximumFractionDigits: 2 }); },

  render() {
    const e = App.els;
    if (!e.calendarioRegistos) return;
    if (!App.calMesAtual) { const hoje = new Date(); App.calMesAtual = { ano: hoje.getFullYear(), mes: hoje.getMonth() }; }
    const { ano, mes } = App.calMesAtual, f = App.filtrosCalendarioRegisto;
    const inicio = new Date(ano, mes, 1), fim = new Date(ano, mes + 1, 0);
    inicio.setDate(inicio.getDate() - inicio.getDay());
    fim.setDate(fim.getDate() + (6 - fim.getDay()));
    const de = DateUtil.toISO(inicio), ate = DateUtil.toISO(fim), hojeISO = DateUtil.todayISO();

    // Só entram pessoas de quem se veem TODAS as horas: com horas parciais (gestor de projeto), os dias pareceriam sempre por
    // preencher. As dos projetos que gere estão na Listagem. Entram também as que ainda não registaram nada.
    const ambito = App.ambitoHoras();
    const visiveis = App.state.recursos.filter(r => HorasPermissoesLogica.tudoDe(ambito, r.id) &&
      (PreenchimentoDiaLogica.contaNoDia(r, de) || PreenchimentoDiaLogica.contaNoDia(r, ate)));
    const daOrg = App.filtrarOrgRegisto(e.fCalDept, e.fCalEquipa, visiveis, f);
    if (e.fCalPessoa) {
      e.fCalPessoa.innerHTML = '<option value="">Todas</option>' + App.opcoesPessoasPorDepartamento(daOrg, r => r.nome, true);
      e.fCalPessoa.value = daOrg.some(r => r.nome === f.pessoa) ? f.pessoa : '';
    }
    const escolhida = e.fCalPessoa ? e.fCalPessoa.value : '';
    const pessoas = daOrg.filter(r => !escolhida || r.nome === escolhida);
    if (e.calMesLabel) e.calMesLabel.textContent = `${this.NOMES_MES[mes]} ${ano}`;

    const nomes = new Set(pessoas.map(r => r.nome)), registos = new Map();
    App.state.registos.forEach(r => {
      if (r.data < de || r.data > ate || !nomes.has(r.pessoa)) return;
      const k = r.data + '|' + r.pessoa;
      (registos.get(k) || registos.set(k, []).get(k)).push(r);
    });
    if (this.dia && (this.dia < de || this.dia > ate)) this.fechar();
    this._variasEquipas = new Set(pessoas.map(r => r.equipaId || '')).size > 1;

    let html = '<div class="cal-cabecalho">' + this.DIAS.map(d => `<div>${d.slice(0, 3)}</div>`).join('') + '</div><div class="cal-grelha">', aberto = null;
    for (let c = new Date(inicio); c <= fim; c = DateUtil.addDays(c, 1)) {
      const iso = DateUtil.toISO(c);
      const d = PreenchimentoDiaLogica.dia({
        iso, hojeISO, motivoDia: App.diaBloqueadoRegisto(iso, null),   // sem pessoa: só fim de semana ou feriado
        pessoas: pessoas.filter(r => PreenchimentoDiaLogica.contaNoDia(r, iso) || registos.has(iso + '|' + r.nome)).map(r => {
          const a = App.ausenciaNoDia(iso, r);
          return { id: r.id, nome: r.nome, ausencia: a ? (a.tipo || 'Ausência') + (a.estado === 'pendente' ? ' (pendente)' : '') : '', registos: registos.get(iso + '|' + r.nome) || [] };
        })
      });
      if (iso === this.dia) aberto = d;
      html += this.htmlDia(d, c, c.getMonth() !== mes, iso === hojeISO);
    }
    e.calendarioRegistos.innerHTML = html + '</div>';
    e.calendarioRegistos.onclick = ev => this.escolher(ev.target.closest('[data-ve-dia]'));
    e.calendarioRegistos.onkeydown = ev => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const el = ev.target.closest('[data-ve-dia]');
      if (el) { ev.preventDefault(); this.escolher(el); }
    };
    this.renderPainel(aberto);
  },

  // Texto por baixo da barra: nunca só a cor a dizer o estado.
  resumo(d) {
    const ausentes = d.ausentes ? `${d.ausentes} ausente${d.ausentes > 1 ? 's' : ''}` : '';
    if (d.motivoDia) return [d.motivoDia, d.registado ? this.h(d.registado) + ' h registadas' : ''].filter(Boolean).join(' · ');
    if (d.estado === 'livre') return d.ausentes ? 'Todos ausentes' : '';
    if (d.estado === 'cinza') return ['Sem registos', ausentes].filter(Boolean).join(' · ');
    return [`${d.completas} de ${d.previstas} completo${d.previstas > 1 ? 's' : ''}`, d.falta && d.estado !== 'aberto' ? `faltam ${this.h(d.falta)} h` : '', ausentes].filter(Boolean).join(' · ');
  },
  htmlDia(d, data, foraDoMes, hoje) {
    // Um dia futuro sem nada lançado mostra só o número: ainda não falta nada.
    const vazio = d.estado === 'livre' || (d.estado === 'aberto' && !hoje && !d.registado);
    const texto = d.estado === 'aberto' && vazio ? (d.ausentes ? `${d.ausentes} ausente${d.ausentes > 1 ? 's' : ''}` : '') : this.resumo(d);
    const rotulo = `${data.getDate()} de ${this.NOMES_MES[data.getMonth()].toLowerCase()}${vazio ? '' : `, ${this.h(d.contado)} de ${this.h(d.esperado)} horas`}${texto ? ', ' + texto : ''}. Ver detalhe por pessoa`;
    return `<div class="cal-dia ve-dia ve-${d.estado}${foraDoMes ? ' fora-mes' : ''}${hoje ? ' hoje' : ''}${d.iso === this.dia ? ' ve-sel' : ''}" data-dia-iso="${d.iso}" data-ve-dia="${d.iso}" role="button" tabindex="0" aria-label="${escapeAttr(rotulo)}">
      <span class="cal-dia-numero">${data.getDate()}${hoje ? ' <span class="ve-hoje">Hoje</span>' : ''}</span>
      ${vazio ? '' : `<span class="ve-horas">${this.h(d.contado)}<small>/${this.h(d.esperado)} h</small></span>
      <span class="ve-barra"><i style="width:${Math.round(d.pct * 100)}%"></i></span>`}
      ${texto ? `<span class="ve-texto">${escapeHtml(texto)}</span>` : ''}
    </div>`;
  },

  escolher(el) {
    if (!el) return;
    const iso = el.dataset.veDia;
    if (this.dia === iso) this.fechar();
    else { this.dia = iso; this.abertas.clear(); }
    this.render();
    const novo = App.els.calendarioRegistos.querySelector(`[data-ve-dia="${iso}"]`);
    if (novo) novo.focus({ preventScroll: true });
    // Em ecrãs estreitos o painel fica por baixo do calendário.
    const painel = document.getElementById('veDetalhe');
    if (this.dia && painel && window.matchMedia('(max-width:1100px)').matches) painel.scrollIntoView({ block: 'nearest' });
  },
  fechar() { this.dia = null; this.abertas.clear(); },

  renderPainel(d) {
    const painel = document.getElementById('veDetalhe');
    if (!painel) return;
    painel.hidden = !d;
    painel.parentElement.classList.toggle('ve-com-detalhe', !!d);
    if (!d) { painel.innerHTML = ''; return; }
    const data = DateUtil.parseISO(d.iso), faltam = d.pessoas.filter(p => p.falta > 0).length;
    const sub = d.esperado
      ? `${this.h(d.contado)} de ${this.h(d.esperado)} h${d.falta ? ` · faltam ${this.h(d.falta)} h de ${faltam} pessoa${faltam > 1 ? 's' : ''}` : ' · tudo registado'}`
      : (this.resumo(d) || 'Ninguém tinha horas a registar');
    painel.innerHTML = `<div class="ve-det-topo"><div><h3>${this.DIAS[data.getDay()]}, ${data.getDate()} de ${this.NOMES_MES[data.getMonth()].toLowerCase()}</h3><p class="hint">${escapeHtml(sub)}</p></div>
        <button type="button" class="ib" data-ve-fechar title="Fechar" aria-label="Fechar o detalhe do dia">${Icones.svg('x', 18)}</button></div>
      <div class="ve-det-lista">${d.pessoas.length ? d.pessoas.map(p => this.htmlPessoa(p, d.iso)).join('') : '<p class="hint">Sem pessoas para mostrar com estes filtros.</p>'}</div>`;
    painel.onclick = ev => {
      if (ev.target.closest('[data-ve-fechar]')) { this.fechar(); this.render(); return; }
      const mes = ev.target.closest('[data-ve-mes]'), reg = ev.target.closest('[data-ve-registo]');
      if (mes) App.irParaRegistoDoDia(d.iso, mes.dataset.veMes);
      else if (reg) App.abrirModalBlocoDia(reg.dataset.veRegisto, null, null, { mudarPessoa: true });
    };
    painel.querySelectorAll('details[data-ve-pessoa]').forEach(el => el.addEventListener('toggle', () => {
      if (el.open) this.abertas.add(el.dataset.vePessoa); else this.abertas.delete(el.dataset.vePessoa);
    }));
  },
  htmlPessoa(p, iso) {
    const r = App.state.recursos.find(x => x.id === p.id);
    const cor = !p.esperado ? 'livre' : !p.falta ? 'verde' : !p.registado ? 'cinza' : p.registado / p.esperado >= PreenchimentoDiaLogica.LIMITE_AMARELO ? 'amarelo' : 'vermelho';
    const nota = [this._variasEquipas ? App.orgParaRegisto(r).equipaNome : '', p.ausencia].filter(Boolean).join(' · ');
    const horas = p.esperado ? `${this.h(p.registado)}/${this.h(p.esperado)} h` : (p.registado ? this.h(p.registado) + ' h' : '—');
    const registos = p.registos.slice().sort((a, b) => (Number(b.horas) || 0) - (Number(a.horas) || 0)).map(x => this.htmlRegisto(x)).join('');
    return `<details class="ve-pessoa ve-${cor}" data-ve-pessoa="${escapeAttr(p.id)}"${this.abertas.has(p.id) ? ' open' : ''}>
      <summary><span class="ve-nome"><b>${escapeHtml(p.nome)}</b>${nota ? `<small>${escapeHtml(nota)}</small>` : ''}</span><span class="ve-valor">${horas}</span>
        ${p.esperado ? `<span class="ve-barra"><i style="width:${Math.min(100, Math.round(p.registado / p.esperado * 100))}%"></i></span>` : ''}</summary>
      <div class="ve-registos">${registos || '<p class="hint">Sem registos neste dia.</p>'}
        <button type="button" class="btn btn-sm" data-ve-mes="${escapeAttr(p.id)}">Abrir o mês desta pessoa</button></div>
    </details>`;
  },
  htmlRegisto(r) {
    const tipo = App.tipoDoRegisto(r), projeto = App.projetoDoRegisto(r);
    const titulo = r.projetoNome || (projeto && projeto.nome) || tipo.nome;
    const linha = [titulo === tipo.nome ? '' : tipo.nome, App.nomeTarefaRegisto(r) || r.oportunidadeTexto, r.projetoNome ? '' : r.cliente].filter(Boolean).join(' · ');
    return `<button type="button" class="ve-registo" data-ve-registo="${escapeAttr(r.id)}" title="Abrir este registo"><i style="background:${escapeAttr(tipo.cor)}"></i>
      <span><b>${escapeHtml(titulo)}</b>${linha ? `<small>${escapeHtml(linha)}</small>` : ''}${r.notas ? `<small>${escapeHtml(r.notas)}</small>` : ''}</span><em>${this.h(Number(r.horas) || 0)} h</em></button>`;
  }
};
