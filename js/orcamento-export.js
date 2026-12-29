// Exportação da "Proposta Cliente" para Excel: preenche o modelo assets/orcamentos/Proposta_Cliente_Template.xlsx
// (a página para o cliente da folha de orçamentação — sem overhead, custos específicos, margem nem valores/hora).
// O modelo guarda o aspeto; aqui só se escrevem valores nas células (mesma técnica da reserva de viatura: JSZip).
const OrcExport = {
  TEMPLATE: 'assets/orcamentos/Proposta_Cliente_Template.xlsx',
  // Quantas linhas de lista o modelo tem (o excedente é indicado com "… e mais N").
  LISTAS: { consultoria: { primeira: 22, n: 10 }, formacao: { primeira: 34, n: 5 }, produtos: { primeira: 41, n: 8 } },
  AREAS: { titulo: 'A50', primeira: 51, n: 5 },
  RUBRICAS: ['consultoria', 'formacao', 'deslocacoes', 'consumiveis', 'produtos'],   // linhas 11..15 do modelo

  dataPT(iso) { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; },

  // dados: { cliente, projeto, data (ISO), validadeDias, responsavel, pc }  (pc = OrcLogica.propostaCliente(orc))
  // Devolve { ref: { t: 's'|'n', v } } — só as células a preencher.
  celulas(dados) {
    const c = {}, pc = dados.pc;
    const s = (ref, v) => { c[ref] = { t: 's', v: String(v === null || v === undefined ? '' : v) }; };
    const n = (ref, v) => { c[ref] = { t: 'n', v: Number(v) || 0 }; };
    s('B4', dados.cliente); s('B5', dados.projeto); s('B6', this.dataPT(dados.data)); n('D6', dados.validadeDias); s('B7', dados.responsavel);
    this.RUBRICAS.forEach((k, i) => n(`C${11 + i}`, pc.investimento[k]));
    n('C16', pc.total);
    Object.entries(this.LISTAS).forEach(([k, { primeira, n: max }]) => {
      const itens = pc.escopo[k] || [];
      const visiveis = itens.length > max ? itens.slice(0, max - 1) : itens;
      visiveis.forEach((t, i) => s(`A${primeira + i}`, `• ${t}`));
      if (itens.length > max) s(`A${primeira + max - 1}`, `… e mais ${itens.length - (max - 1)}`);
    });
    if (pc.porArea.length > 1) {
      s(this.AREAS.titulo, 'Investimento por área');
      pc.porArea.slice(0, this.AREAS.n).forEach((a, i) => { s(`A${this.AREAS.primeira + i}`, a.nome); n(`C${this.AREAS.primeira + i}`, a.total); });
    }
    return c;
  },

  esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); },
  // Troca o conteúdo das células indicadas, mantendo o estilo (s="…") que o modelo lá tem.
  preencherXml(xml, celulas) {
    let resultado = xml;
    Object.entries(celulas).forEach(([ref, { t, v }]) => {
      const re = new RegExp(`<c r="${ref}"([^>]*?)(?:/>|>[\\s\\S]*?</c>)`);
      const m = resultado.match(re);
      if (!m) throw new Error(`O modelo da proposta não tem a célula ${ref}.`);
      const estilo = (m[1].match(/\ss="(\d+)"/) || [])[1];
      const attr = estilo !== undefined ? ` s="${estilo}"` : '';
      const nova = t === 'n' ? `<c r="${ref}"${attr}><v>${Number.isFinite(v) ? v : 0}</v></c>`
        : (v === '' ? `<c r="${ref}"${attr}/>` : `<c r="${ref}"${attr} t="inlineStr"><is><t xml:space="preserve">${this.esc(v)}</t></is></c>`);
      resultado = resultado.replace(m[0], () => nova);
    });
    return resultado;
  },

  async gerar(dados, buffer) {
    const zip = await JSZip.loadAsync(buffer);
    const f = zip.file('xl/worksheets/sheet1.xml');
    if (!f) throw new Error('O modelo da proposta está corrompido.');
    zip.file('xl/worksheets/sheet1.xml', this.preencherXml(await f.async('string'), this.celulas(dados)));
    // O Excel recalcula ao abrir; nada de fórmulas no modelo, por isso não há cache a invalidar.
    return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', compression: 'DEFLATE' });
  },
  // Orçamento INTERNO (com custos, margens, custos específicos e valores/hora) — só para uso interno/arquivo: nunca vai para o cliente.
  // Mesmo aspeto do modelo da proposta ao cliente (faixa azul, Arial, cabeçalhos azuis, bordas cinzentas, totais em azul-claro).
  // ctx: { cliente, projeto, referencia, estado, data }. Devolve (Promise) o ficheiro .xlsx (ArrayBuffer). Precisa do JSZip.
  async interno(orc, ctx) {
    const X = typeof XlsxEstilo !== 'undefined' ? XlsxEstilo : require('./xlsx-estilo.js');
    const O = OrcLogica;
    ctx = ctx || {};
    const calc = O.calcOrcamento(orc), pc = O.propostaCliente(orc), par = { aluguer_saida: orc.aluguer_saida, custo_km: orc.custo_km };
    const fin = O.porFinanciamento(orc), acad = O.ehAcademia(orc);
    const r2 = v => O.arred(v), pct = v => O.arred(v * 100) / 100;   // percentagem como fração (o Excel mostra 12,5%)
    const AZUL = '1F3A5F', CLARO = 'E8EEF5', EUR = '#,##0.00 "€"', PCT = '0.0%';
    const base = { borda: 'modelo' };
    const T = (v, e) => ({ v: v === null || v === undefined ? '' : v, e: Object.assign({ borda: 'modelo', alinha: 'left', quebra: true }, e) });          // texto
    const D = (v, e) => ({ v: Number(v) || 0, e: Object.assign({ borda: 'modelo', alinha: 'right', formato: EUR }, e) });                                 // euros
    const N = (v, e) => ({ v: Number(v) || 0, e: Object.assign({ borda: 'modelo', alinha: 'right' }, e) });                                               // número simples
    const P = (v, e) => ({ v: Number(v) || 0, e: Object.assign({ borda: 'modelo', alinha: 'right', formato: PCT }, e) });                                 // percentagem
    const TOT = { negrito: true, fundo: CLARO };
    const TH = (v, direita) => ({ v, e: { negrito: true, cor: 'FFFFFF', fundo: AZUL, borda: 'modelo', alinha: direita ? 'right' : 'left', quebra: true } });
    const faixa = (titulo, sub, cols) => [
      { altura: 26, celulas: [{ v: titulo, colspan: cols, e: { negrito: true, tam: 16, cor: 'FFFFFF', fundo: AZUL } }] },
      { celulas: [{ v: sub, colspan: cols, e: { tam: 10, cor: 'FFFFFF', fundo: AZUL } }] }, {}
    ];
    const titulo = t => ({ altura: 20, celulas: [{ v: t, e: { negrito: true, tam: 12, cor: AZUL } }] });
    const campo = (rotulo, valor, cols) => ({ celulas: [{ v: rotulo, e: { negrito: true } }, T(valor, { colspan: cols || 2 })] });
    const nota = (t, cols) => ({ altura: 26, celulas: [{ v: t, colspan: cols, e: { italico: true, tam: 9, cor: '555555', alinha: 'left', quebra: true } }] });
    // Tabela: colunas [{ h, d: true quando numérica }], linhas de células já feitas.
    const cabecalho = cols => ({ altura: 30, celulas: cols.map(c => TH(c.h, c.d)) });

    const dataTxt = ctx.data ? OrcExport.dataPT(ctx.data) : '';
    const sub = `CITEVE | Uso interno — contém custos e margens. Não enviar ao cliente.`;
    const bloco = [
      campo('Cliente:', ctx.cliente), campo('Projeto / Serviço:', ctx.projeto), campo('Referência:', ctx.referencia),
      campo('Versão / Estado:', `v${orc.versao} · ${O.ESTADOS[orc.estado] || orc.estado || ''}`), campo('Data:', dataTxt)
    ];

    // ---------------- Resumo ----------------
    const resumo = [...faixa('ORÇAMENTO INTERNO', sub, 9), ...bloco];
    if (fin) resumo.push({ celulas: [{ v: 'Taxa de financiamento:', e: { negrito: true } }, N(O.n(orc.taxa_financiamento) / 100, { formato: PCT, alinha: 'left', colspan: 2 })] },
      { celulas: [{ v: 'Ocupação prevista:', e: { negrito: true } }, N(O.taxaAlocacao(orc) / 100, { formato: PCT, alinha: 'left', colspan: 2 })] });
    else if (!acad) resumo.push({ celulas: [{ v: 'Aluguer por saída:', e: { negrito: true } }, D(orc.aluguer_saida, { alinha: 'left', colspan: 2 })] },
      { celulas: [{ v: 'Custo por km:', e: { negrito: true } }, D(orc.custo_km, { alinha: 'left', colspan: 2 })] });
    resumo.push({}, titulo(fin ? 'Custo, receita e margem por área' : acad ? 'Ações de formação' : 'Preço e margem por área'));
    if (fin) {
      const cols = [{ h: 'Área' }, { h: 'Custo orçamentado', d: 1 }, { h: 'Receita prevista', d: 1 }, { h: 'Custo real previsto', d: 1 }, { h: 'Margem (€)', d: 1 }, { h: 'Margem (%)', d: 1 }];
      resumo.push(cabecalho(cols));
      calc.areas.forEach(a => resumo.push({ celulas: [T(a.area.nome, { negrito: true }), D(a.custo), D(a.precoFinal), D(a.custoReal), D(a.margem), P(a.margemPct)] }));
      resumo.push({ celulas: [T('TOTAL', TOT), D(calc.custo, TOT), D(calc.total, TOT), D(calc.custoReal, TOT), D(calc.margem, TOT), P(calc.margemPct, TOT)] });
    } else if (acad) {
      const acoes = orc.areas.flatMap(a => (a.linhas || []).filter(l => l.seccao === 'acao')), cc = l => l.dados.calc || {};
      resumo.push(cabecalho([{ h: 'Ação' }, { h: 'Custo total', d: 1 }, { h: 'Preço final', d: 1 }, { h: 'Margem (€)', d: 1 }, { h: 'Margem (%)', d: 1 }, { h: 'Estado' }]));
      acoes.forEach(l => resumo.push({ celulas: [T(l.descricao || 'Ação sem nome', { negrito: true }), D(cc(l).custo), D(cc(l).final), D(cc(l).margem), P(cc(l).margemPct), T(({ viavel: 'Viável', rever: 'Rever', critica: 'Crítica' })[cc(l).estado] || '—')] }));
      resumo.push({ celulas: [T('TOTAL', TOT), D(acoes.reduce((s, l) => s + O.n(cc(l).custo), 0), TOT), D(calc.total, TOT), D(calc.margem, TOT), P(calc.margemPct, TOT), T('', TOT)] });
    } else {
      const cols = [{ h: 'Área' }, { h: 'Horas vendáveis', d: 1 }, { h: 'Produtos', d: 1 }, { h: 'Despesas de deslocação', d: 1 }, { h: 'Consumíveis', d: 1 }, { h: 'Custos específicos', d: 1 }, { h: 'Preço final', d: 1 }, { h: 'Margem (€)', d: 1 }, { h: 'Margem (%)', d: 1 }];
      resumo.push(cabecalho(cols));
      calc.areas.forEach(a => resumo.push({ celulas: [T(a.area.nome, { negrito: true }), D(a.horasVendaveis), D(a.produtos), D(a.despesas), D(a.consumiveis), D(a.custosEspecificos), D(a.precoFinal), D(a.margem), P(a.margemPct)] }));
      resumo.push({ celulas: [T('TOTAL', TOT), D(calc.horasVendaveis, TOT), D(calc.produtos, TOT), D(calc.despesas, TOT), D(calc.consumiveis, TOT), D(calc.custosEspecificos, TOT), D(calc.total, TOT), D(calc.margem, TOT), P(calc.margemPct, TOT)] });
    }
    resumo.push({}, titulo('Vista do cliente (custos específicos já repartidos pelas rubricas)'),
      { celulas: [TH('Rubrica'), TH('Investimento (€)', true)] },
      ...O.RUBRICAS.map(r => ({ celulas: [T(r.rotulo), D(pc.investimento[r.k])] })),
      { celulas: [T('INVESTIMENTO TOTAL', TOT), D(pc.total, TOT)] });
    if (String(orc.notas || '').trim()) resumo.push({}, titulo('Notas internas'), { altura: 40, celulas: [T(String(orc.notas).trim(), { colspan: 5, alinha: 'left' })] });
    resumo.push({}, nota('Documento interno: não enviar ao cliente. Valores em euros, sem IVA.', 9));
    const folhas = [{ nome: 'Resumo', larguras: [34, 18, 18, 18, 18, 18, 18, 16, 14], paisagem: true, linhas: resumo }];

    // ---------------- Uma folha por área ----------------
    const equipaDoPerfil = id => (typeof App !== 'undefined' && App.state.equipas.find(e => e.id === id) || {}).nome || 'equipa';
    const consultor = l => (l.recurso_id ? (typeof App !== 'undefined' && App.state.recursos.find(r => r.id === l.recurso_id) || {}).nome
      : ((l.dados || {}).perfil_nome ? l.dados.perfil_nome : (l.dados || {}).perfil ? `Perfil médio — ${equipaDoPerfil(l.dados.perfil)}` : '')) || '';
    const custo = l => { const c = O.custoLinha(l, par); return r2(c.horas + c.outros); };   // horas × custo/hora + despesas, materiais, produtos
    orc.areas.forEach(area => {
      const linhas = [...faixa(`ORÇAMENTO INTERNO — ${area.nome || 'Área'}`, `${ctx.cliente || ''}${ctx.projeto ? ' | ' + ctx.projeto : ''} | v${orc.versao}`, 14)];
      O.seccoesDe(orc).forEach(sec => {
        const ls = (area.linhas || []).filter(l => l.seccao === sec.k);
        if (!ls.length) return;
        linhas.push(titulo(sec.rotulo));
        if (sec.k === 'consultoria') {
          linhas.push(cabecalho([{ h: 'Descrição' }, { h: 'Consultor' }, { h: 'Horas', d: 1 }, { h: 'Valor/hora', d: 1 }, { h: 'Custo/hora', d: 1 }, { h: 'Subtotal', d: 1 }, { h: 'Margem', d: 1 }, { h: 'Custo', d: 1 }]));
          ls.forEach(l => { const c = O.calcLinha(l, par), d = l.dados; linhas.push({ celulas: [T(l.descricao), T(consultor(l)), N(O.n(d.horas)), D(O.n(d.valor_hora)), D(O.n(d.custo_hora)), D(r2(c.valor)), D(r2(c.margem)), D(custo(l))] }); });
        } else if (sec.k === 'formacao') {
          linhas.push(cabecalho([{ h: 'Ação' }, { h: 'Consultor' }, { h: 'Horas sessão', d: 1 }, { h: 'Horas preparação', d: 1 }, { h: 'Valor/hora base', d: 1 }, { h: 'Custo/hora', d: 1 }, { h: 'Valor/hora efetivo', d: 1 }, { h: 'A faturar', d: 1 }, { h: 'Margem', d: 1 }, { h: 'Custo', d: 1 }]));
          ls.forEach(l => { const c = O.calcLinha(l, par), d = l.dados; linhas.push({ celulas: [T(l.descricao), T(consultor(l)), N(O.n(d.horas_sessao)), N(O.n(d.horas_prep)), D(O.n(d.valor_hora)), D(O.n(d.custo_hora)), D(r2(c.vhEfetivo)), D(r2(c.valor)), D(r2(c.margem)), D(custo(l))] }); });
        } else if (sec.k === 'deslocacao') {
          linhas.push(cabecalho([{ h: 'Motivo' }, { h: 'Consultor' }, { h: 'Saídas', d: 1 }, { h: 'Km', d: 1 }, { h: 'Portagens', d: 1 }, { h: 'Refeições', d: 1 }, { h: 'Estadias', d: 1 }, { h: 'Outros', d: 1 }, { h: 'Horas desloc.', d: 1 }, { h: 'Valor/hora', d: 1 }, { h: 'Despesas', d: 1 }, { h: 'Custo horas', d: 1 }, { h: 'Margem horas', d: 1 }, { h: 'Custo total', d: 1 }]));
          ls.forEach(l => { const c = O.calcLinha(l, par), d = l.dados; linhas.push({ celulas: [T(l.descricao), T(consultor(l)), N(O.n(d.saidas)), N(O.n(d.km)), D(O.n(d.portagens)), D(O.n(d.refeicoes)), D(O.n(d.estadias)), D(O.n(d.outros)), N(O.n(d.horas)), D(O.n(d.valor_hora)), D(r2(c.despesas)), D(r2(c.valorHoras)), D(r2(c.margemHoras)), D(custo(l))] }); });
        } else if (sec.k === 'acao') {
          linhas.push(cabecalho([{ h: 'Ação' }, { h: 'Formador' }, { h: 'Formandos', d: 1 }, { h: 'Custo formador', d: 1 }, { h: 'Sala', d: 1 }, { h: 'Material', d: 1 }, { h: 'E-learning', d: 1 }, { h: 'Conteúdos', d: 1 }, { h: 'Coordenação', d: 1 }, { h: 'Apoio adm.', d: 1 }, { h: 'Deslocação', d: 1 }, { h: 'Custos reais', d: 1 }, { h: 'Extras', d: 1 }, { h: 'Custos gerais', d: 1 }, { h: 'Custo total', d: 1 }, { h: 'Preço mínimo', d: 1 }, { h: 'Preço recomendado', d: 1 }, { h: 'Preço final', d: 1 }, { h: 'Margem (€)', d: 1 }, { h: 'Margem (%)', d: 1 }, { h: 'Estado' }]));
          ls.forEach(l => {
            const d = l.dados || {}, c = d.calc || {}, k = c.custos || {};
            linhas.push({ celulas: [T(l.descricao), T(d.trainer || ''), N(O.n(d.trainees)), D(k.formador), D(k.sala), D(k.material), D(k.elearning), D(k.conteudos), D(k.coordenacao), D(k.administrativo), D(k.deslocacao), D(k.reais), D(k.extras), D(k.gerais), D(c.custo),
              D(c.minimo), D(c.recomendado), D(c.final), D(c.margem), P(c.margemPct), T(({ viavel: 'Viável', rever: 'Rever', critica: 'Crítica' })[c.estado] || '—')] });
          });
        } else if (sec.k === 'consumivel') {
          linhas.push(cabecalho([{ h: 'Descrição' }, { h: 'Valor', d: 1 }]));
          ls.forEach(l => linhas.push({ celulas: [T(l.descricao), D(O.n(l.dados.valor))] }));
        } else {
          linhas.push(cabecalho([{ h: 'Produto' }, { h: 'Quantidade', d: 1 }, { h: 'Preço custo', d: 1 }, { h: 'Preço venda', d: 1 }, { h: 'Desconto', d: 1 }, { h: 'Venda final unit.', d: 1 }, { h: 'Subtotal venda', d: 1 }, { h: 'Margem (€)', d: 1 }, { h: 'Margem (%)', d: 1 }, { h: 'Custo', d: 1 }]));
          ls.forEach(l => { const c = O.calcLinha(l, par), d = l.dados; linhas.push({ celulas: [T(l.descricao), N(O.n(d.quantidade)), D(O.n(d.preco_custo)), D(O.n(d.preco_venda)), P(O.n(d.desconto) / 100, { formato: PCT }), D(r2(c.pvFinal)), D(r2(c.valor)), D(r2(c.margem)), P(c.margemPct), D(custo(l))] }); });
        }
        linhas.push({});
      });
      const a = calc.areas.find(x => x.area === area) || {};
      const linhaTot = (rot, cel, forte) => ({ celulas: [T(rot, Object.assign({ negrito: true }, forte ? TOT : {})), Object.assign(cel, { e: Object.assign({}, cel.e, forte ? TOT : { negrito: true }) })] });
      linhas.push(titulo(acad ? 'Total' : 'Totais da área'), ...(acad ? [] : [linhaTot('Custos específicos do departamento', D(O.n(area.custos_especificos)))]));
      if (fin) linhas.push(linhaTot('Custo orçamentado da área', D(a.custo || 0)), linhaTot(`Receita prevista (financiamento ${O.n(orc.taxa_financiamento)}%)`, D(a.precoFinal || 0), true), linhaTot(`Custo real previsto (ocupação ${O.taxaAlocacao(orc)}%)`, D(a.custoReal || 0)));
      else linhas.push(linhaTot('PREÇO FINAL DA ÁREA', D(a.precoFinal || 0), true));
      linhas.push(linhaTot('Margem (€)', D(a.margem || 0)), linhaTot('Margem (%)', P(a.margemPct || 0)));
      folhas.push({ nome: area.nome || 'Área', larguras: [38, 24, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 12], paisagem: true, linhas });
    });
    // ---------------- Imputação por departamento (ações da Academia) ----------------
    const imp = O.imputacaoPorDepartamento(orc);
    if (imp.total > 0) {
      const nomeEq = id => id ? ((typeof App !== 'undefined' && App.state.equipas.find(e => e.id === id) || {}).nome || 'equipa') : 'Por imputar';
      const li = [...faixa('IMPUTAÇÃO POR DEPARTAMENTO', `${ctx.cliente || ''}${ctx.projeto ? ' | ' + ctx.projeto : ''} | v${orc.versao} | Uso interno`, 6),
        titulo('Resumo por departamento'), cabecalho([{ h: 'Departamento' }, { h: 'Monitoria', d: 1 }, { h: 'Deslocações', d: 1 }, { h: 'Total', d: 1 }]),
        ...imp.departamentos.map(d => ({ celulas: [T(nomeEq(d.equipaId), { negrito: true }), D(d.monitoria), D(d.travel), D(d.total)] }))];
      if (imp.porImputar.total) li.push({ celulas: [T('Por imputar'), D(imp.porImputar.monitoria), D(imp.porImputar.travel), D(imp.porImputar.total)] });
      li.push({ celulas: [T('TOTAL', TOT), D(imp.departamentos.reduce((s, d) => s + d.monitoria, 0) + imp.porImputar.monitoria, TOT), D(imp.departamentos.reduce((s, d) => s + d.travel, 0) + imp.porImputar.travel, TOT), D(imp.total, TOT)] },
        {}, titulo('Por ação'), cabecalho([{ h: 'Ação' }, { h: 'Departamento' }, { h: 'Tipo' }, { h: '%', d: 1 }, { h: 'Valor', d: 1 }]));
      orc.areas.forEach(a => (a.linhas || []).filter(l => l.seccao === 'acao').forEach(l => ((l.dados.calc || {}).imputacao || []).forEach(r =>
        li.push({ celulas: [T(l.descricao), T(nomeEq(r.equipa_id)), T(r.tipo === 'travel' ? 'Deslocações' : 'Monitoria'), P(r.bp / 10000), D(r.valor)] }))));
      li.push({}, nota('A monitoria e as deslocações repartem-se pelos departamentos que as realizam; o resto do preço (margem, custos gerais, salas, materiais) fica na Academia.', 6));
      folhas.push({ nome: 'Imputação', larguras: [34, 26, 16, 14, 16, 12], paisagem: true, linhas: li });
    }
    return X.gerarLivro(folhas, JSZip, 'arraybuffer');
  },
  // A proposta do cliente como ficheiro (para anexar ao email) em vez de descarregar.
  async blobDaProposta(dados) {
    const r = await fetch(this.TEMPLATE, { cache: 'no-cache' });
    if (!r.ok) throw new Error('Não consegui abrir o modelo da proposta.');
    return this.gerar(dados, await r.arrayBuffer());
  },
  async descarregar(dados, nomeFicheiro) {
    const r = await fetch(this.TEMPLATE, { cache: 'no-cache' });
    if (!r.ok) throw new Error('Não consegui abrir o modelo da proposta.');
    const blob = await this.gerar(dados, await r.arrayBuffer());
    App.descarregarBlob(blob, nomeFicheiro);
  }
};
if (typeof module !== 'undefined') module.exports = OrcExport;
