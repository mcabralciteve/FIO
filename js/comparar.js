// Ecrã "Comparar" (Financeiro): os números da Previsão lado a lado, por departamento e área. Cada linha é a Previsão filtrada por
// essa Direção/Área (mesmas funções, mesmos valores); os indicadores derivados estão em js/comparar-logica.js. Só leitura.
const Comparar = {
  filtros: { ano: null, cenario: 'pond', tipo: '' },
  fechados: new Set(),   // departamentos recolhidos
  ligado: false,

  // Mesmo acesso e âmbito da Previsão: quem vê uma vê a outra.
  podeVer() { return Previsao.podeVer(); },

  async aoAbrir() {
    this.ligarEventos();
    this.render();
    if (Crm.podeVer() && !Crm.carregado && !Crm.erroCarga) {
      try { await Crm.carregar(); } catch (e) { /* sem CRM: o quadro mostra só o contratado */ }
      if (App.abaAtiva === 'comparar') this.render();
    }
  },

  // Corre fn com os filtros da Previsão trocados pelos deste ecrã, e repõe-nos: a Previsão fica como a pessoa a deixou.
  comFiltros(filtros, fn) {
    const antes = Previsao.filtros;
    Previsao.filtros = Object.assign({}, antes, { dept: '', equipa: '' }, filtros);
    try { return fn(); } finally { Previsao.filtros = antes; }
  },

  // Totais de uma fatia ({ dept } ou { equipa } ou {} = tudo), com as contas do ecrã da Previsão.
  totais(dados, fatia) {
    return this.comFiltros(Object.assign({}, this.filtros, fatia), () => {
      const L = PrevisaoLogica, { hoje, meses, calc, ops } = dados;
      const linhasC = Previsao.filtrar(calc.linhas), linhasO = Previsao.filtrar(ops.linhas);
      const sc = L.somar.bind(L), tot = s => L.total(s, meses);
      const recR = sc(linhasC.map(l => l.real && l.real.rec), meses), fatR = sc(linhasC.map(l => l.real && l.real.fat), meses);
      const recC = sc(linhasC.map(l => l.rec && l.rec.porMes), meses), fatC = sc(linhasC.map(l => l.fat.porMes), meses);
      const recP = sc(linhasO.map(l => l.rec.porMes), meses), fatP = sc(linhasO.map(l => l.fat.porMes), meses);
      const recCT = sc([recR, recC], meses), recT = sc([recCT, recP], meses);
      const semHoras = sc(linhasC.map(l => l.rec && l.rec.porMesSemHoras), meses);
      const R = Previsao.rentabilidade(hoje, meses, calc.custos, recCT, recT, semHoras);
      const pessoas = R.equipa ? R.equipa.nPessoas : App.state.recursos.filter(r => r.ativo !== false && Previsao.casaEquipa(r.equipaId || '')).length;
      return {
        pessoas,
        rec: tot(recT), fat: tot(sc([fatR, fatC, fatP], meses)),
        backlog: linhasC.reduce((s, l) => s + (l.rec ? l.rec.porReconhecer : 0), 0),
        pipeline: tot(recP),
        custo: R.equipa ? tot(R.equipa.porMes) : null,
        custoHoras: tot(R.planCom) + tot(R.planSem),
        recProjetos: linhasC.map(l => tot(sc([l.real && l.real.rec, l.rec && l.rec.porMes], meses)))
      };
    });
  },

  // Linhas do quadro: cada departamento visível, as suas áreas, o total, e os nomes dos departamentos sem dados.
  quadro(hoje) {
    const S = App.state, meses = PrevisaoLogica.mesesDoAno(this.filtros.ano || Number(hoje.slice(0, 4)));
    Previsao.mesHoje = hoje.slice(0, 7);
    const dados = this.comFiltros(this.filtros, () => ({ hoje, meses, calc: Previsao.calcular(hoje, meses), ops: Previsao.oportunidades(hoje, meses) }));
    const ambito = Previsao.ambito(), porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt');
    const departamentos = [], vazios = [], partes = [];
    S.departamentos.slice().sort(porNome).forEach(d => {
      const equipas = S.equipas.filter(e => e.departamentoId === d.id && Previsao.noAmbito(e.id, ambito)).sort(porNome);
      if (!equipas.length) return;
      const t = this.totais(dados, { dept: d.id });
      if (!t.pessoas && CompararLogica.semDados(t)) { vazios.push(d.nome); return; }   // com gente tem custo: aparece
      partes.push(t);
      const areas = equipas.map(e => ({ id: e.id, nome: e.nome, t: this.totais(dados, { equipa: e.id }) }))
        .filter(a => a.t.pessoas || !CompararLogica.semDados(a.t))
        .map(a => ({ id: a.id, nome: a.nome, i: CompararLogica.indicadores(a.t) }));
      departamentos.push({ id: d.id, nome: d.nome, i: CompararLogica.indicadores(t), areas });
    });
    const tudo = this.totais(dados, {});
    const resto = ambito === null ? CompararLogica.resto(tudo, partes) : null;
    return { departamentos, vazios, resto: resto && CompararLogica.indicadores(resto), total: CompararLogica.indicadores(tudo), estadoCrm: dados.ops.estado, tipos: dados.calc.linhas.concat(dados.ops.linhas).map(l => l.tipo) };
  },

  celulas(i) {
    const k = v => v === null ? '–' : Previsao.k(v);
    const pct = v => v === null ? '–' : (v < -100 ? '< −100%' : Math.round(v) + '%');
    const neg = v => v !== null && v < -49 ? ' class="neg"' : '';
    const selo = i.alerta ? ` class="comp-${i.alerta}"` : '';
    return `<td>${i.pessoas}</td><td>${k(i.rec)}</td><td>${k(i.fat)}</td><td>${k(i.backlog)}</td><td>${k(i.pipeline)}</td><td>${k(i.custo)}</td>
      <td${neg(i.margem)}>${k(i.margem)}</td><td${neg(i.margem)}>${pct(i.margemPct)}</td><td><span${selo}>${pct(i.horasPct)}</span></td>
      <td>${i.mesesCobertos === null ? '–' : Math.round(i.mesesCobertos)}</td><td>${pct(i.top3Pct)}</td>`;
  },

  tabela(q, ano) {
    const cab = [
      ['Departamento / área', ''], ['Pessoas', 'Pessoas com custo/hora que contam no ano'],
      ['Reconhec.', `Realizado mais previsto em ${ano}, em k€`], ['Faturação', `Emitida mais prevista em ${ano}, em k€. A fatura conta na área do projeto`],
      ['Backlog', 'Contratado por reconhecer de hoje em diante (todos os anos), em k€'], ['Pipeline', `Oportunidades a reconhecer em ${ano}, conforme o cenário, em k€`],
      ['Custo equipa', 'Dias úteis × 8 h × custo/hora, ano inteiro, em k€'], ['Margem', 'Reconhecimento − custo da equipa, em k€'], ['Margem %', 'Margem ÷ reconhecimento'],
      ['Horas em projetos', 'Custo das horas registadas e planeadas no Gantt ÷ custo da equipa. Não inclui oportunidades nem backlog sem horas'],
      ['Meses cobertos', 'Backlog ÷ custo mensal da equipa'], ['3 maiores', 'Peso dos 3 maiores projetos no reconhecimento contratado do ano']
    ];
    const corpo = q.departamentos.map(d => {
      const aberto = !this.fechados.has(d.id);
      return `<tr class="total"><td><button type="button" class="comp-dep" data-comp-dep="${escapeAttr(d.id)}" aria-expanded="${aberto}">${aberto ? '▾' : '▸'} ${escapeHtml(d.nome)}</button></td>${this.celulas(d.i)}</tr>` +
        (aberto ? d.areas.map(a => `<tr><td class="comp-area">${escapeHtml(a.nome)}</td>${this.celulas(a.i)}</tr>`).join('') : '');
    }).join('') + (q.resto ? `<tr class="total"><td title="Pessoas e projetos sem área ou numa área sem departamento">Sem departamento</td>${this.celulas(q.resto)}</tr>` : '');
    const total = q.departamentos.length > 1 || Previsao.ambito() === null ? `<tr class="total"><td>Total</td>${this.celulas(q.total)}</tr>` : '';
    return `<thead><tr>${cab.map(([t, dica]) => `<th title="${escapeAttr(dica)}">${t}</th>`).join('')}</tr></thead>
      <tbody>${corpo || `<tr><td colspan="${cab.length}">Sem departamentos com dados neste filtro.</td></tr>`}${corpo ? total : ''}</tbody>`;
  },

  render() {
    const el = document.getElementById('compTabela');
    if (!el || !this.podeVer()) return;
    const hoje = DateUtil.todayISO(), ano = this.filtros.ano || Number(hoje.slice(0, 4)), f = this.filtros;
    const q = this.quadro(hoje);
    el.innerHTML = this.tabela(q, ano);
    document.getElementById('compAno').innerHTML = Previsao.anos(hoje).map(a => `<button type="button" data-comp-ano="${a}" aria-pressed="${a === ano}">${a}</button>`).join('');
    document.querySelectorAll('#compCenario [data-comp-cenario]').forEach(b => b.setAttribute('aria-pressed', b.dataset.compCenario === f.cenario ? 'true' : 'false'));
    const tipos = [...new Set(q.tipos.concat(f.tipo ? [f.tipo] : []))].sort((a, b) => a.localeCompare(b, 'pt'));
    document.getElementById('compTipo').innerHTML = '<option value="">Todos</option>' + tipos.map(t => `<option value="${escapeAttr(t)}"${f.tipo === t ? ' selected' : ''}>${escapeHtml(t)}</option>`).join('');
    const notas = [];
    if (q.vazios.length) notas.push(`Sem valores neste filtro: ${q.vazios.map(escapeHtml).join(', ')}.`);
    if (f.tipo) notas.push('Com o filtro "Tipo" ligado, o custo da equipa não se separa: margem, horas em projetos e meses cobertos ficam por mostrar.');
    if (f.cenario !== 'contratado' && q.estadoCrm !== 'ok') notas.push(q.estadoCrm === 'a-carregar' ? 'A carregar as oportunidades do CRM…' : 'Sem as oportunidades do CRM: o quadro mostra só o contratado.');
    document.getElementById('compNotas').innerHTML = notas.map(n => `<p class="prev-sub" style="margin:6px 0 0;">${n}</p>`).join('');
  },

  ligarEventos() {
    if (this.ligado) return;
    const raiz = document.getElementById('tab-comparar');
    if (!raiz) return;
    this.ligado = true;
    raiz.addEventListener('change', ev => {
      if (ev.target.id !== 'compTipo') return;
      this.filtros.tipo = ev.target.value;
      this.render();
    });
    raiz.addEventListener('click', ev => {
      const ano = ev.target.closest('[data-comp-ano]'), cen = ev.target.closest('[data-comp-cenario]'), dep = ev.target.closest('[data-comp-dep]');
      if (ano) this.filtros.ano = Number(ano.dataset.compAno);
      else if (cen) this.filtros.cenario = cen.dataset.compCenario;
      else if (dep) { const id = dep.dataset.compDep; if (this.fechados.has(id)) this.fechados.delete(id); else this.fechados.add(id); }
      else return;
      this.render();
    });
  }
};
if (typeof module !== 'undefined') module.exports = Comparar;
