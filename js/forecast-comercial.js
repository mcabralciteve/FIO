// Ecrã "Forecast comercial" (separador do Comercial): quanto se espera fechar em cada mês, em bruto e ponderado pela probabilidade da etapa,
// e o que já se ganhou. As contas estão em js/forecast-comercial-logica.js (puras, testadas); aqui junta-se o que vem do CRM e desenha-se.
// Acesso = o do Comercial (a base de dados só deixa ler o CRM a essas pessoas), por isso vê-se o CRM todo; os filtros de Direção/Área servem para afunilar.
const ForecastComercial = {
  MESES: ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'],
  filtros: { periodo: 'ano', tipoId: '', deptId: '', equipaId: '', soMinhas: false, por: 'area', funilTipoId: '' },   // por = como se reparte o forecast: 'area' | 'dept'
  ligado: false,

  podeVer() { return Crm.podeVer(); },
  ambito() { return null; },   // sem limite por área: quem tem o Comercial já lê todas as oportunidades
  eur(v) { return (Math.round(v) || 0).toLocaleString('pt-PT') + ' €'; },
  kk(v) { return (v / 1000).toLocaleString('pt-PT', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' k€'; },
  rotuloMes(m) { return this.MESES[Number(m.slice(5)) - 1]; },

  async aoAbrir() {
    this.ligarEventos();
    this.render();
    if (Crm.podeVer() && !Crm.carregado && !Crm.erroCarga) {
      try { await Crm.carregar(); } catch (e) { /* o erro fica em Crm.erroCarga e o ecrã di-lo */ }
      if (App.abaAtiva === 'forecast') this.render();
    }
  },

  meses(hojeISO) {
    const L = ForecastComercialLogica;
    return this.filtros.periodo === '6m' ? L.mesesSeguintes(hojeISO, 6) : this.filtros.periodo === '12m' ? L.mesesSeguintes(hojeISO, 12) : L.mesesDoAno(hojeISO);
  },

  contexto(hojeISO) {
    const S = App.state, f = this.filtros;
    return {
      hojeISO, meses: this.meses(hojeISO),
      categoriaDe: op => CrmLogica.categoriaDe(op, Crm.idx.etapa),
      probabilidade: op => CrmLogica.probabilidadeDe(op, Crm.idx.etapa),
      // Valor da proposta vigente (reflexo dos orçamentos); senão o valor estimado — como na Previsão.
      valorDe: op => {
        const vigente = CrmLogica.propostaVigente(Crm.d.propostas, op.id);
        const vp = vigente ? Crm.valorProposta(vigente) : 0;
        return vp > 0 ? vp : (Number(op.valor_estimado) || 0);
      },
      ambito: this.ambito(),
      // As áreas da Estimativa de cada oportunidade: o valor reparte-se por elas (sem Estimativa, uma só parte).
      partesDe: op => Crm.partesDaOp(op),
      deptDaArea: id => { const e = S.equipas.find(x => x.id === id); return e ? e.departamentoId || '' : ''; },
      nomeArea: id => { const e = S.equipas.find(x => x.id === id); return e ? e.nome : ''; },
      nomeDept: id => { const d = S.departamentos.find(x => x.id === id); return d ? d.nome : ''; },
      resultadoDe: op => CrmLogica.resultadoDe(op, Crm.idx.etapa),
      motivoNome: id => (id && Crm.idx.motivo && Crm.idx.motivo.get(id) ? Crm.idx.motivo.get(id).nome : ''),
      filtros: { tipoId: f.tipoId, deptId: f.deptId, equipaId: f.equipaId, soMinhas: f.soMinhas },
      meuRecursoId: Crm.meuRecursoId()
    };
  },

  desenharFiltros() {
    const f = this.filtros, S = App.state, ambito = this.ambito();
    const opt = (valor, rotulo, sel) => `<option value="${escapeAttr(valor)}"${sel ? ' selected' : ''}>${escapeHtml(rotulo)}</option>`;
    const tipos = [...Crm.d.tipos].sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
    if (f.tipoId && !tipos.some(t => t.id === f.tipoId)) f.tipoId = '';
    document.getElementById('fcTipo').innerHTML = opt('', 'Todos', !f.tipoId) + tipos.map(t => opt(t.id, t.nome, f.tipoId === t.id)).join('');
    const visiveis = S.equipas.filter(e => !ambito || ambito.has(e.id));
    const depts = S.departamentos.filter(d => !ambito || visiveis.some(e => e.departamentoId === d.id));
    if (f.deptId && !depts.some(d => d.id === f.deptId)) f.deptId = '';
    document.getElementById('fcDept').innerHTML = opt('', 'Todas', !f.deptId) + [...depts].sort((a, b) => a.nome.localeCompare(b.nome, 'pt')).map(d => opt(d.id, d.nome, f.deptId === d.id)).join('');
    const equipas = visiveis.filter(e => !f.deptId || e.departamentoId === f.deptId).sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    if (f.equipaId && !equipas.some(e => e.id === f.equipaId)) f.equipaId = '';
    document.getElementById('fcEquipa').innerHTML = opt('', 'Todas', !f.equipaId) + equipas.map(e => opt(e.id, e.nome, f.equipaId === e.id)).join('');
    document.querySelectorAll('#fcPeriodo [data-fc-periodo]').forEach(b => b.setAttribute('aria-pressed', b.dataset.fcPeriodo === f.periodo ? 'true' : 'false'));
    document.getElementById('fcMinhas').checked = !!f.soMinhas;
  },

  // Três barras por mês: ganho, ponderado e bruto (a tracejado, para se ver o que falta converter).
  grafico(linhas) {
    const H = 230, W = Math.max(620, linhas.length * 54), pl = 36, pr = 6, pt = 14, pb = 22, n = linhas.length;
    const maxV = Math.max(...linhas.flatMap(l => [l.bruto, l.ponderado, l.ganho]), 1) / 1000;
    const teto = Math.max(10, Math.ceil(maxV / 10) * 10);
    const bw = (W - pl - pr) / n, y = v => pt + (H - pt - pb) * (1 - v / teto), h = v => (H - pt - pb) * v / teto;
    const cor = { ganho: 'var(--verde)', pond: '#2a6ea6', bruto: '#2a6ea6' };
    let s = `<svg viewBox="0 0 ${W} ${H}" class="prev-grafico" role="img" aria-label="Forecast por mês de fecho previsto"><defs><pattern id="fcHach" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="var(--branco)"/><line x1="0" y1="0" x2="0" y2="6" stroke="${cor.bruto}" stroke-width="2.4"/></pattern></defs>`;
    [0, .5, 1].forEach(fr => { const v = teto * fr; s += `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" class="prev-grelha"/><text x="${pl - 5}" y="${y(v) + 3}" text-anchor="end" class="prev-eixo">${Math.round(v)}</text>`; });
    linhas.forEach((l, i) => {
      const x0 = pl + i * bw, w = bw * .26, gap = bw * .04, ini = x0 + bw * .1;
      const quando = `${this.rotuloMes(l.mes)}/${l.mes.slice(0, 4)}`;
      [[l.ganho, `fill="${cor.ganho}"`, 'ganho'], [l.ponderado, `fill="${cor.pond}"`, 'ponderado'], [l.bruto, `fill="url(#fcHach)" stroke="${cor.bruto}"`, 'bruto']].forEach(([v, estilo, nome], k) => {
        const alt = h(v / 1000);
        if (!(alt > 0)) return;
        const x = ini + k * (w + gap);
        s += `<rect x="${x}" y="${H - pb - alt}" width="${w}" height="${alt}" ${estilo} rx="2"><title>${quando} · ${nome} ${this.kk(v)}</title></rect>`;
        if (v >= 500) s += `<text x="${x + w / 2}" y="${H - pb - alt - 3}" text-anchor="middle" class="prev-valor" style="font-size:8.5px;">${Math.round(v / 1000)}</text>`;
      });
      s += `<text x="${x0 + bw / 2}" y="${H - 7}" text-anchor="middle" class="prev-eixo">${this.rotuloMes(l.mes)}</text>`;
    });
    return s + '</svg>';
  },

  // Barras horizontais por grupo (Área ou Direção): ganho, ponderado e bruto (a tracejado), à escala do maior valor.
  graficoGrupos(grupos) {
    if (!grupos.length) return '';
    const L = 120, W = 620, pr = 46, lh = 40, pt = 4, n = grupos.length, H = pt + n * lh + 4;
    const maxV = Math.max(...grupos.flatMap(g => [g.bruto, g.ponderado, g.ganho]), 1);
    const larg = v => (W - L - pr) * v / maxV;
    let s = `<svg viewBox="0 0 ${W} ${H}" class="prev-grafico" style="max-height:none;max-width:720px;" role="img" aria-label="Forecast por ${this.filtros.por === 'area' ? 'Área' : 'Direção'}"><defs><pattern id="fcHachG" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="var(--branco)"/><line x1="0" y1="0" x2="0" y2="6" stroke="#2a6ea6" stroke-width="2.4"/></pattern></defs>`;
    grupos.forEach((g, i) => {
      const y0 = pt + i * lh, nome = g.nome.length > 24 ? g.nome.slice(0, 23) + '…' : g.nome;
      s += `<text x="${L - 8}" y="${y0 + lh / 2 + 3}" text-anchor="end" class="prev-eixo" style="font-size:11px;"><title>${escapeAttr(g.nome)}</title>${escapeHtml(nome)}</text>`;
      [[g.ganho, 'fill="var(--verde)"', 'ganho'], [g.ponderado, 'fill="#2a6ea6"', 'ponderado'], [g.bruto, 'fill="url(#fcHachG)" stroke="#2a6ea6"', 'bruto']].forEach(([v, estilo, rot], k) => {
        const w = larg(v), y = y0 + 3 + k * 12;
        if (!(w > 0)) return;
        s += `<rect x="${L}" y="${y}" width="${w}" height="10" ${estilo} rx="2"><title>${escapeAttr(g.nome)} · ${rot} ${this.kk(v)}</title></rect><text x="${L + w + 4}" y="${y + 9}" class="prev-eixo">${(v / 1000).toLocaleString('pt-PT', { maximumFractionDigits: 1 })}</text>`;
      });
    });
    return s + '</svg>';
  },

  cartaoGrupos(r, contexto) {
    const por = this.filtros.por;
    const grupos = ForecastComercialLogica.porGrupo(Crm.d.oportunidades, contexto, por);
    const rot = por === 'area' ? 'Área' : 'Direção';
    const seg = `<span class="prev-seg" id="fcPor"><button type="button" data-fc-por="area" aria-pressed="${por === 'area'}">Por Área</button><button type="button" data-fc-por="dept" aria-pressed="${por === 'dept'}">Por Direção</button></span>`;
    let h = `<div class="card" style="margin-bottom:14px;"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;"><h3 style="margin:0;">Forecast por ${rot} (k€)</h3>${seg}</div>`;
    if (!grupos.length) return h + `<p class="prev-sub" style="margin-top:10px;">Nada a prever neste período.</p></div>`;
    const tot = r.total.ponderado || 0;
    h += `<div style="margin-top:8px;">${this.graficoGrupos(grupos)}</div><div class="an-legenda"><span><i style="background:var(--verde)"></i>Ganho</span><span><i style="background:#2a6ea6"></i>Ponderado</span><span><i style="background:repeating-linear-gradient(45deg,#2a6ea6 0 2px,#fff 2px 5px);border:1px solid #2a6ea6"></i>Bruto</span></div>`;
    h += `<div class="table-scroll" style="margin-top:10px;"><table class="fc-tabela"><thead><tr><th>${rot}</th><th>Em curso</th><th>Bruto</th><th>Ponderado</th><th>% do ponderado</th><th>Ganhas</th><th>Ganho</th></tr></thead><tbody>` +
      grupos.map(g => `<tr><td>${escapeHtml(g.nome)}</td><td>${g.n}</td><td>${this.eur(g.bruto)}</td><td>${this.eur(g.ponderado)}</td><td>${tot > 0 ? Math.round(g.ponderado / tot * 100) + '%' : '–'}</td><td>${g.ganhoN}</td><td>${this.eur(g.ganho)}</td></tr>`).join('') +
      `</tbody></table></div>`;
    if (grupos.some(g => g.sem)) h += `<p class="prev-sub" style="margin-top:8px;">As oportunidades sem ${por === 'area' ? 'área' : 'direção'} ficam no grupo «Sem ${por === 'area' ? 'área' : 'direção'}»: preenche-a na ficha da oportunidade para entrarem no grupo certo.</p>`;
    return h + `</div>`;
  },

  // Funil de vendas de um tipo de oportunidade: o que está agora em cada etapa em curso, as taxas de passagem (estimadas),
  // o que se fechou no período e os motivos de perda. O tipo vem do filtro «Tipo» se estiver escolhido; senão, do seletor do cartão.
  cartaoFunil(contexto) {
    const f = this.filtros;
    const tipos = [...Crm.d.tipos].sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
    if (!tipos.length) return '';
    let tipoId = f.tipoId || f.funilTipoId;
    if (!tipos.some(t => t.id === tipoId)) tipoId = tipos[0].id;
    const etapas = CrmLogica.etapasDoTipo(Crm.d.etapas, tipoId).filter(e => e.categoria === 'aberta');
    const r = ForecastComercialLogica.funil(Crm.d.oportunidades, contexto, tipoId, etapas);
    const tipoNome = (tipos.find(t => t.id === tipoId) || {}).nome || '';
    const seletor = f.tipoId ? `<span class="prev-sub">tipo: <b>${escapeHtml(tipoNome)}</b> (filtro acima)</span>`
      : `<label class="zoom-label" style="flex-direction:row;align-items:center;gap:6px;margin:0;">Tipo <select id="fcFunilTipo">${tipos.map(t => `<option value="${escapeAttr(t.id)}"${t.id === tipoId ? ' selected' : ''}>${escapeHtml(t.nome)}</option>`).join('')}</select></label>`;
    let h = `<div class="card" style="margin-bottom:14px;"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;"><h3 style="margin:0;">Funil de vendas</h3>${seletor}</div>`;
    if (!etapas.length) return h + `<p class="prev-sub" style="margin-top:10px;">Este tipo não tem etapas em curso.</p></div>`;
    const max = Math.max(...r.etapas.map(l => l.n), 1);
    h += `<div style="margin-top:10px;">` + r.etapas.map(l => {
      const w = l.n ? Math.max(4, Math.round(l.n / max * 100)) : 0;
      return `<div style="display:grid;grid-template-columns:150px 1fr 40px;gap:8px;align-items:center;margin-bottom:5px;font-size:12.5px;"><span style="text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeAttr(l.etapa.nome)}">${escapeHtml(l.etapa.nome)}</span><span style="display:block;background:var(--cinza-100);border-radius:4px;height:18px;"><i style="display:block;height:100%;width:${w}%;background:#2a6ea6;border-radius:4px;"></i></span><b>${l.n}</b></div>`;
    }).join('') + `</div>`;
    const pct = v => v === null ? '–' : Math.round(v * 100) + '%';
    h += `<div class="table-scroll" style="margin-top:10px;"><table class="fc-tabela"><thead><tr><th>Etapa</th><th>Probabilidade</th><th>Em curso</th><th>Bruto</th><th>Ponderado</th><th title="Em curso nesta etapa ou nas seguintes, mais as ganhas">Alcançaram</th><th title="Alcançaram esta etapa ÷ alcançaram a anterior (estimativa)">Passagem</th></tr></thead><tbody>` +
      r.etapas.map(l => `<tr><td>${escapeHtml(l.etapa.nome)}</td><td>${Math.round(Number(l.etapa.probabilidade) || 0)}%</td><td>${l.n}</td><td>${this.eur(l.bruto)}</td><td>${this.eur(l.ponderado)}</td><td>${l.alcancaram}</td><td>${pct(l.passagem)}</td></tr>`).join('') +
      `<tr class="fc-total"><td>Total em curso</td><td></td><td>${r.total.n}</td><td>${this.eur(r.total.bruto)}</td><td>${this.eur(r.total.ponderado)}</td><td></td><td></td></tr></tbody></table></div>`;
    const fe = r.fechadas, periodo = f.periodo === 'ano' ? `em ${contexto.hojeISO.slice(0, 4)}` : 'no período';
    const kpi = (valor, rot, sub) => `<div class="an-kpi"><b>${valor}</b><span>${rot}</span>${sub ? `<small class="prev-sub">${sub}</small>` : ''}</div>`;
    h += `<div class="an-kpis" style="margin-top:12px;">` +
      kpi(pct(fe.conversao), `Taxa de conversão ${periodo}`, `${fe.ganhas.n} ganhas em ${fe.ganhas.n + fe.perdidas.n + fe.abandonadas.n} fechadas`) +
      kpi(pct(fe.conversaoValor), 'Conversão em valor', `${this.kk(fe.ganhas.valor)} ganhos de ${this.kk(fe.ganhas.valor + fe.perdidas.valor + fe.abandonadas.valor)} fechados`) +
      kpi(String(fe.perdidas.n), 'Perdidas', `${this.kk(fe.perdidas.valor)} ${periodo}`) +
      kpi(String(fe.abandonadas.n), 'Abandonadas', `${this.kk(fe.abandonadas.valor)} ${periodo} · contam na conversão`) +
      `</div>`;
    if (r.motivos.length) h += `<p class="prev-sub" style="margin-top:10px;"><b>Principais motivos de perda ${periodo}:</b> ${r.motivos.map(m => `${escapeHtml(m.nome)} (${m.n})`).join(' · ')}</p>`;
    h += `<p class="prev-sub" style="margin-top:8px;">«Alcançaram» e «Passagem» são uma <b>estimativa</b>: a app não guarda o histórico de etapas, por isso conta o que está agora nesta etapa ou numa seguinte, mais as ganhas. As perdidas não entram (não se sabe em que etapa caíram), por isso as taxas tendem a ficar otimistas. A conversão e as perdidas seguem o período escolhido (pela data de fecho); as etapas mostram o que está em curso hoje.</p>`;
    return h + `</div>`;
  },

  render() {
    const corpo = document.getElementById('forecastCorpo');
    if (!corpo || !this.podeVer()) return;
    const msg = t => { document.getElementById('fcConteudo').innerHTML = `<p class="prev-sub">${t}</p>`; };
    // "A minha visão" (js/vista-preferida.js): na primeira vez abre nas minhas, ou no que escolhi da última vez.
    if (Crm.carregado && this._vistaDe !== App.usuarioAtualId) {
      this._vistaDe = App.usuarioAtualId;
      const eu = Crm.meuRecursoId();
      this.filtros.soMinhas = !!eu && VistaPreferida.soMinhas(App.usuarioAtualId, 'forecast', Crm.d.oportunidades.some(o => o.responsavel_id === eu));
    }
    this.desenharFiltros();
    if (!Crm.carregado) { msg(Crm.erroCarga ? 'Não consegui carregar o CRM. Volta a abrir este separador daqui a pouco.' : 'A carregar as oportunidades…'); return; }
    const hojeISO = DateUtil.todayISO(), ambito = this.ambito();
    const contexto = this.contexto(hojeISO);
    const r = ForecastComercialLogica.calcular(Crm.d.oportunidades, contexto);
    const kpi = (valor, rot, sub) => `<div class="an-kpi"><b>${valor}</b><span>${rot}</span>${sub ? `<small class="prev-sub">${sub}</small>` : ''}</div>`;
    const periodo = this.filtros.periodo === 'ano' ? `em ${hojeISO.slice(0, 4)}` : 'no período';
    const conv = r.total.bruto > 0 ? Math.round(r.total.ponderado / r.total.bruto * 100) : 0;
    let h = (ambito ? `<p class="prev-sub">A mostrar só as tuas áreas: <b>${escapeHtml(Previsao.nomesDoAmbito(ambito))}</b>.</p>` : '');
    h += `<div class="an-kpis">` +
      kpi(this.kk(r.total.ponderado), 'Forecast ponderado', `${r.total.n} oportunidades em curso ${periodo} · ${conv}% do bruto`) +
      kpi(this.kk(r.total.bruto), 'Pipeline bruto', 'valor total das que se espera fechar no período') +
      kpi(this.kk(r.ganho.valor), 'Já ganho', `${r.ganho.n} fechada${r.ganho.n === 1 ? '' : 's'} ${periodo}`) +
      kpi(this.kk(r.atrasadas.bruto), 'Em atraso', `${r.atrasadas.n} com a data de fecho já passada`) +
      kpi(String(r.semData.n), 'Sem data de fecho', r.semData.n ? `${this.kk(r.semData.bruto)} fora do mapa` : 'tudo com data') +
      `</div>`;
    const avisos = [];
    if (r.semValor) avisos.push(`${r.semValor} oportunidade${r.semValor === 1 ? '' : 's'} em curso <b>sem valor</b> não ${r.semValor === 1 ? 'entra' : 'entram'} nas contas.`);
    if (r.atrasadas.n) avisos.push(`${r.atrasadas.n} em curso com a <b>data de fecho já passada</b> (${this.kk(r.atrasadas.bruto)}): atualiza a data para entrarem no mês certo.`);
    if (r.semData.n) avisos.push(`${r.semData.n} em curso <b>sem data prevista de fecho</b> (${this.kk(r.semData.bruto)}).`);
    if (r.depois.n) avisos.push(`${r.depois.n} ${r.depois.n === 1 ? 'fecha' : 'fecham'} depois deste período (${this.kk(r.depois.bruto)}).`);
    h += avisos.map(a => `<p class="prev-aviso">${a}</p>`).join('');
    h += `<div class="card" style="margin-bottom:14px;"><h3 style="margin-top:0;">Forecast por mês de fecho previsto (k€)</h3>${this.grafico(r.meses)}
      <div class="an-legenda"><span><i style="background:var(--verde)"></i>Ganho (pela data de fecho)</span><span><i style="background:#2a6ea6"></i>Ponderado (valor × probabilidade da etapa)</span><span><i style="background:repeating-linear-gradient(45deg,#2a6ea6 0 2px,#fff 2px 5px);border:1px solid #2a6ea6"></i>Bruto (em curso)</span></div></div>`;
    const linhas = r.meses.map(l => `<tr><td>${this.rotuloMes(l.mes)}/${l.mes.slice(0, 4)}</td><td>${l.n}</td><td>${this.eur(l.bruto)}</td><td>${this.eur(l.ponderado)}</td><td>${l.ganhoN}</td><td>${this.eur(l.ganho)}</td></tr>`).join('');
    h += `<div class="card" style="margin-bottom:14px;"><h3 style="margin-top:0;">Por mês</h3><div class="table-scroll"><table class="fc-tabela"><thead><tr><th>Mês</th><th>Em curso</th><th>Bruto</th><th>Ponderado</th><th>Ganhas</th><th>Ganho</th></tr></thead><tbody>${linhas}
      <tr class="fc-total"><td>Total</td><td>${r.total.n}</td><td>${this.eur(r.total.bruto)}</td><td>${this.eur(r.total.ponderado)}</td><td>${r.ganho.n}</td><td>${this.eur(r.ganho.valor)}</td></tr></tbody></table></div></div>`;
    h += this.cartaoGrupos(r, contexto);
    h += this.cartaoFunil(contexto);
    if (r.maiores.length) {
      const nomeConta = op => (Crm.idx.conta.get(op.conta_id) || {}).nome || '';
      const etapaNome = op => (Crm.idx.etapa.get(op.etapa_id) || {}).nome || '';
      h += `<div class="card"><h3 style="margin-top:0;">Maiores no período (por valor ponderado)</h3><div class="table-scroll"><table class="fc-tabela"><thead><tr><th>Oportunidade</th><th>Conta</th><th>Etapa</th><th>Fecho previsto</th><th>Valor</th><th>Ponderado</th></tr></thead><tbody>` +
        r.maiores.map(m => `<tr><td><a href="#" data-fc-op="${escapeAttr(m.op.id)}">${escapeHtml(m.op.titulo || '(sem título)')}</a></td><td>${escapeHtml(nomeConta(m.op))}</td><td>${escapeHtml(etapaNome(m.op))}</td><td>${escapeHtml(m.op.data_prevista_fecho || '')}</td><td>${this.eur(m.valor)}</td><td>${this.eur(m.ponderado)}</td></tr>`).join('') +
        `</tbody></table></div></div>`;
    }
    // Redesenhar tudo faria o ecrã saltar: guarda e repõe a posição do scroll.
    const cont = document.getElementById('fcConteudo');
    let sc = cont.parentElement;
    while (sc && !(sc.scrollHeight > sc.clientHeight && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
    const topo = sc ? sc.scrollTop : 0;
    cont.innerHTML = h;
    if (sc) sc.scrollTop = topo;
  },

  ligarEventos() {
    if (this.ligado) return;
    const raiz = document.getElementById('tab-forecast');
    if (!raiz) return;
    this.ligado = true;
    const f = this.filtros;
    raiz.addEventListener('change', ev => {
      const id = ev.target.id;
      if (id === 'fcTipo') f.tipoId = ev.target.value;
      else if (id === 'fcDept') { f.deptId = ev.target.value; f.equipaId = ''; }
      else if (id === 'fcEquipa') f.equipaId = ev.target.value;
      else if (id === 'fcMinhas') { f.soMinhas = ev.target.checked; VistaPreferida.guardar(App.usuarioAtualId, 'forecast', f.soMinhas); }
      else if (id === 'fcFunilTipo') f.funilTipoId = ev.target.value;
      else return;
      this.render();
    });
    raiz.addEventListener('click', ev => {
      const op = ev.target.closest('[data-fc-op]');
      if (op) { ev.preventDefault(); App.empurrarRetorno({ rotulo: 'Forecast', aba: 'forecast' }); Crm.irPara('op', op.dataset.fcOp); return; }
      const por = ev.target.closest('[data-fc-por]');
      if (por) { f.por = por.dataset.fcPor; this.render(); return; }
      const per = ev.target.closest('[data-fc-periodo]');
      if (per) { f.periodo = per.dataset.fcPeriodo; this.render(); return; }
      if (ev.target.closest('#btnFcLimpar')) { Object.assign(f, { tipoId: '', deptId: '', equipaId: '', soMinhas: false }); this.render(); }
    });
  }
};
if (typeof module !== 'undefined') module.exports = ForecastComercial;
