// Ecrã "Comparar" (Financeiro): os números da Previsão lado a lado, por departamento e área. Cada linha é a Previsão filtrada por
// essa Direção/Área (mesmas funções, mesmos valores); os indicadores derivados estão em js/comparar-logica.js. Só leitura.
const Comparar = {
  filtros: { ano: null, cenario: 'pond', tipo: '' },
  metrica: 'rec',        // métrica do ranking
  fechados: new Set(),   // departamentos recolhidos
  ligado: false,
  selecao: null,         // Set de ids de áreas escolhidas (vazio = tudo); lembrada neste browser
  CHAVE: 'fio.comparar.selecao',

  lerSelecao() {
    if (!this.selecao) {
      try { this.selecao = new Set(JSON.parse(localStorage.getItem(this.CHAVE) || '[]')); }
      catch (e) { this.selecao = new Set(); }
    }
    return this.selecao;
  },
  guardarSelecao(nova) {
    this.selecao = nova;
    try { localStorage.setItem(this.CHAVE, JSON.stringify([...nova])); } catch (e) { /* sem armazenamento: vale só nesta sessão */ }
  },

  // Áreas que a pessoa pode ver e, dessas, as escolhidas (null = sem escolha: conta tudo).
  visiveis() { const a = Previsao.ambito(); return App.state.equipas.filter(e => Previsao.noAmbito(e.id, a)); },
  escolhidas() {
    const sel = this.lerSelecao(), ids = this.visiveis().map(e => e.id).filter(id => sel.has(id));
    return ids.length ? new Set(ids) : null;
  },
  // Corre fn com o âmbito da Previsão reduzido às áreas escolhidas, para os totais serem só delas.
  soEscolhidas(escolha, fn) {
    if (!escolha) return fn();
    const tinha = Object.prototype.hasOwnProperty.call(Previsao, 'ambito'), antes = Previsao.ambito;
    Previsao.ambito = () => escolha;
    try { return fn(); } finally { if (tinha) Previsao.ambito = antes; else delete Previsao.ambito; }
  },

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
      const pessoas = R.equipa ? R.equipa.nPessoas : App.state.recursos.filter(r => r.ativo !== false && Previsao.casaPessoa(r)).length;
      return {
        pessoas,
        mensal: { meses, real: recR, contratado: recC, ops: recP },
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
    const escolha = this.escolhidas();
    return this.soEscolhidas(escolha, () => this.montar(hoje, escolha));
  },

  montar(hoje, escolha) {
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
      const todas = equipas.map(e => ({ id: e.id, nome: e.nome, t: this.totais(dados, { equipa: e.id }) }));
      const semArea = CompararLogica.resto(t, todas.map(a => a.t));   // quem está no departamento sem equipa (o diretor)
      const areas = todas
        .filter(a => a.t.pessoas || !CompararLogica.semDados(a.t))
        .map(a => ({ id: a.id, nome: a.nome, ativa: !CompararLogica.semDados(a.t), mensal: a.t.mensal, i: CompararLogica.indicadores(a.t) }));
      const nTodas = S.equipas.filter(e => e.departamentoId === d.id).length;
      departamentos.push({ id: d.id, nome: d.nome, parte: escolha && equipas.length < nTodas ? `${equipas.length} de ${nTodas} áreas` : '', i: CompararLogica.indicadores(t), areas, semArea: semArea && CompararLogica.indicadores(semArea) });
    });
    const tudo = this.totais(dados, {});
    const resto = !escolha && ambito === null ? CompararLogica.resto(tudo, partes) : null;
    return { escolha: !!escolha, departamentos, vazios, resto: resto && CompararLogica.indicadores(resto), total: CompararLogica.indicadores(tudo), estadoCrm: dados.ops.estado, tipos: dados.calc.linhas.concat(dados.ops.linhas).map(l => l.tipo) };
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
      return `<tr class="total"><td><button type="button" class="comp-dep" data-comp-dep="${escapeAttr(d.id)}" aria-expanded="${aberto}">${aberto ? '▾' : '▸'} ${escapeHtml(d.nome)}</button>${d.parte ? ` <span class="comp-parte">${d.parte}</span>` : ''}</td>${this.celulas(d.i)}</tr>` +
        (aberto ? d.areas.map(a => `<tr><td class="comp-area">${escapeHtml(a.nome)}</td>${this.celulas(a.i)}</tr>`).join('') + (d.semArea ? `<tr><td class="comp-area" title="Pessoas do departamento que não estão em nenhuma equipa, como o diretor">Direção (sem equipa)</td>${this.celulas(d.semArea)}</tr>` : '') : '');
    }).join('') + (q.resto ? `<tr class="total"><td title="Pessoas e projetos sem área ou numa área sem departamento">Sem departamento</td>${this.celulas(q.resto)}</tr>` : '');
    const total = q.departamentos.length > 1 || q.escolha || Previsao.ambito() === null ? `<tr class="total"><td>${q.escolha ? 'Total da seleção' : 'Total'}</td>${this.celulas(q.total)}</tr>` : '';
    return `<thead><tr>${cab.map(([t, dica]) => `<th title="${escapeAttr(dica)}">${t}</th>`).join('')}</tr></thead>
      <tbody>${corpo || `<tr><td colspan="${cab.length}">Sem departamentos com dados neste filtro.</td></tr>`}${corpo ? total : ''}</tbody>`;
  },

  // Zona "O que comparar": um botão por departamento e por área.
  htmlSelecao() {
    const S = App.state, sel = this.escolhidas() || new Set(), porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt');
    const minhas = this.visiveis();
    const botao = (ids, nome, classe, ligado) => `<button type="button" class="comp-chip${classe}" data-comp-sel="${escapeAttr(ids.join(','))}" aria-pressed="${ligado}">${escapeHtml(nome)}</button>`;
    const grupos = S.departamentos.slice().sort(porNome).map(d => {
      const eq = minhas.filter(e => e.departamentoId === d.id).sort(porNome);
      if (!eq.length) return '';
      return `<div class="comp-grupo">${botao(eq.map(e => e.id), d.nome, ' dep', eq.every(e => sel.has(e.id)))}${eq.map(e => botao([e.id], e.nome, '', sel.has(e.id))).join('')}</div>`;
    }).join('');
    return `<div class="comp-selecao-topo"><h3>O que comparar</h3><button type="button" class="comp-chip" data-comp-sel="" aria-pressed="${!sel.size}">Tudo</button>
      <span class="prev-sub">Escolhe departamentos ou áreas soltas; o quadro e os gráficos mostram só esses.</span></div><div class="comp-grupos">${grupos}</div>`;
  },

  // ---------- gráficos (só as áreas com valores ou horas) ----------
  cartao(titulo, sub, corpo) { return `<div class="card comp-cartao"><h3 style="margin:0 0 4px;">${titulo}</h3><p class="prev-sub" style="margin:0 0 10px;">${sub}</p>${corpo}</div>`; },

  htmlRanking(areas) {
    const m = this.metrica;
    const texto = v => m === 'horasPct' ? Math.round(v) + '%' : (m === 'margemPct' ? (v < CompararLogica.PISO_MARGEM ? '< −100%' : Math.round(v) + '%') : Previsao.k(v) + (Math.abs(v) < 50 ? '' : ' k€'));
    const botoes = `<span class="prev-seg">${CompararLogica.METRICAS.map(x => `<button type="button" data-comp-metrica="${x.id}" aria-pressed="${x.id === m}">${x.nome}</button>`).join('')}</span>`;
    const barras = CompararLogica.ranking(areas, m).map(l => `<div class="comp-rank"><span>${escapeHtml(l.nome)}</span>
      <div class="comp-pista"><div class="comp-barra${l.v < 0 ? ' negativa' : ''}" style="width:${(l.peso * 100).toFixed(1)}%"></div></div><b>${texto(l.v)}</b></div>`).join('');
    const nota = { rec: 'Realizado mais previsto no ano.', margemPct: 'Margem ÷ reconhecimento. A vermelho as negativas.', horasPct: 'Custo das horas em projetos ÷ custo da equipa.', backlog: 'Contratado por reconhecer, todos os anos.', porPessoa: 'Reconhecimento do ano ÷ pessoas.' }[m];
    return this.cartao('Ranking das áreas', nota, `<div style="margin-bottom:12px;">${botoes}</div>${barras || '<p class="prev-sub">Sem valores para esta medida.</p>'}`);
  },

  htmlDispersao(areas) {
    const D = CompararLogica.dispersao(areas), titulo = 'Margem contra horas em projetos';
    const sub = 'Cada círculo é uma área; o tamanho é o reconhecimento. Linhas tracejadas: 60% e 100% das horas.';
    if (!D.pontos.length) return this.cartao(titulo, sub, '<p class="prev-sub">Sem margem calculável neste filtro.</p>');
    const W = 620, H = 330, pl = 46, pr = 24, pt = 28, pb = 40;
    const x = v => pl + (W - pl - pr) * v / D.xMax, y = v => pt + (H - pt - pb) * (D.yMax - v) / (D.yMax - D.yMin);
    const maxRec = Math.max(1, ...D.pontos.map(p => p.rec)), raio = v => 6 + 18 * Math.sqrt(Math.max(v, 0) / maxRec);
    const passo = (de, ate) => Math.max(20, Math.ceil((ate - de) / 120) * 20);
    let s = `<svg viewBox="0 0 ${W} ${H}" class="prev-grafico" role="img" aria-label="${titulo}">`;
    for (let v = D.yMin, p = passo(D.yMin, D.yMax); v <= D.yMax; v += p) s += `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" class="prev-grelha"/><text x="${pl - 6}" y="${y(v) + 3}" text-anchor="end" class="prev-eixo">${v}%</text>`;
    for (let v = 0, p = passo(0, D.xMax); v <= D.xMax; v += p) s += `<text x="${x(v)}" y="${H - pb + 14}" text-anchor="middle" class="prev-eixo">${v}%</text>`;
    s += `<line x1="${pl}" x2="${W - pr}" y1="${y(0)}" y2="${y(0)}" class="comp-zero"/>`;
    [CompararLogica.LIMITE_FOLGA, CompararLogica.LIMITE_SOBRECARGA].forEach(v => { s += `<line x1="${x(v)}" x2="${x(v)}" y1="${pt}" y2="${H - pb}" class="comp-limite"/>`; });
    s += `<text x="${(pl + W - pr) / 2}" y="${H - 6}" text-anchor="middle" class="prev-eixo">Horas em projetos</text><text x="12" y="${(pt + H - pb) / 2}" text-anchor="middle" class="prev-eixo" transform="rotate(-90 12 ${(pt + H - pb) / 2})">Margem %</text>`;
    D.pontos.slice().sort((a, b) => b.rec - a.rec).forEach(p => {
      const r = raio(p.rec), mp = p.margemPct < CompararLogica.PISO_MARGEM ? '< −100%' : Math.round(p.margemPct) + '%';
      const esq = x(p.x) + r + 40 > W;
      s += `<circle cx="${x(p.x)}" cy="${y(p.y)}" r="${r}" class="comp-ponto"><title>${escapeHtml(p.nome)} · horas ${Math.round(p.x)}% · margem ${mp} · reconhecimento ${Previsao.kk(p.rec)}</title></circle>
        <text x="${x(p.x) + (esq ? -r - 4 : r + 4)}" y="${y(p.y) + 4}" text-anchor="${esq ? 'end' : 'start'}" class="prev-valor">${escapeHtml(p.nome)}</text>`;
    });
    const fora = D.fora.length ? `<p class="prev-sub" style="margin:6px 0 0;">Sem reconhecimento, ficam de fora: ${D.fora.map(escapeHtml).join(', ')}.</p>` : '';
    return this.cartao(titulo, sub, s + '</svg>' + fora);
  },

  // Um gráfico por área, todos com a mesma escala: realizado, contratado previsto e oportunidades empilhados.
  htmlMensal(areas, ano) {
    const com = areas.filter(a => a.i.rec > 49);
    if (!com.length) return '';
    const soma = (s, m) => s.real[m] + s.contratado[m] + s.ops[m];
    const teto = Math.max(1, ...com.flatMap(a => a.mensal.meses.map(m => soma(a.mensal, m))));
    const corR = `rgb(${Previsao.COR_REAL})`, corC = AnaliseHoras.PALETA[0], corP = AnaliseHoras.PALETA[1];
    const W = 240, H = 100, base = H - 14, bw = W / 12;
    const um = a => {
      const s = a.mensal;
      let g = `<svg viewBox="0 0 ${W} ${H}" class="prev-grafico" role="img" aria-label="${escapeAttr(`Reconhecimento por mês de ${a.nome}`)}">`;
      s.meses.forEach((m, i) => {
        let topo = base;
        [[s.real[m], corR, 'realizado'], [s.contratado[m], corC, 'contratado previsto'], [s.ops[m], corP, 'oportunidades']].forEach(([v, cor, nome]) => {
          const h = (base - 4) * v / teto;
          if (!(h > 0.3)) return;
          topo -= h;
          g += `<rect x="${i * bw + 2}" y="${topo}" width="${bw - 4}" height="${h}" fill="${cor}" rx="1.5"><title>${Previsao.rotuloMes(m)}/${ano} · ${nome} ${Previsao.kk(v)}</title></rect>`;
        });
      });
      g += `<line x1="0" x2="${W}" y1="${base}" y2="${base}" class="prev-grelha"/><text x="2" y="${H - 3}" class="prev-eixo">${Previsao.rotuloMes(s.meses[0])}</text><text x="${W - 2}" y="${H - 3}" text-anchor="end" class="prev-eixo">${Previsao.rotuloMes(s.meses[11])}</text></svg>`;
      return `<div><div class="comp-mini-titulo"><b>${escapeHtml(a.nome)}</b><span>máx. ${Previsao.k(Math.max(...s.meses.map(m => soma(s, m))))} k€</span></div>${g}</div>`;
    };
    const legenda = [[corR, 'realizado'], [corC, 'contratado previsto'], [corP, 'oportunidades']].map(([c, n]) => `<span class="comp-legenda"><i style="background:${c}"></i>${n}</span>`).join('');
    return this.cartao(`Reconhecimento por mês em ${ano}`, `Mesma escala em todas as áreas. ${legenda}`, `<div class="comp-minis">${com.map(um).join('')}</div>`);
  },

  htmlGraficos(q, ano) {
    const areas = q.departamentos.flatMap(d => d.areas).filter(a => a.ativa);
    if (!areas.length) return '';
    return `<div class="comp-duas">${this.htmlRanking(areas)}${this.htmlDispersao(areas)}</div>${this.htmlMensal(areas, ano)}`;
  },

  render() {
    const el = document.getElementById('compTabela');
    if (!el || !this.podeVer()) return;
    const hoje = DateUtil.todayISO(), ano = this.filtros.ano || Number(hoje.slice(0, 4)), f = this.filtros;
    document.getElementById('compSelecao').innerHTML = this.htmlSelecao();
    const q = this.quadro(hoje);
    el.innerHTML = this.tabela(q, ano);
    document.getElementById('compGraficos').innerHTML = this.htmlGraficos(q, ano);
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
      const ano = ev.target.closest('[data-comp-ano]'), cen = ev.target.closest('[data-comp-cenario]'), dep = ev.target.closest('[data-comp-dep]'), met = ev.target.closest('[data-comp-metrica]'), sel = ev.target.closest('[data-comp-sel]');
      if (ano) this.filtros.ano = Number(ano.dataset.compAno);
      else if (cen) this.filtros.cenario = cen.dataset.compCenario;
      else if (sel) this.guardarSelecao(sel.dataset.compSel ? CompararLogica.alternar(this.escolhidas() || [], sel.dataset.compSel.split(',')) : new Set());
      else if (met) this.metrica = met.dataset.compMetrica;
      else if (dep) { const id = dep.dataset.compDep; if (this.fechados.has(id)) this.fechados.delete(id); else this.fechados.add(id); }
      else return;
      this.render();
    });
  }
};
if (typeof module !== 'undefined') module.exports = Comparar;
