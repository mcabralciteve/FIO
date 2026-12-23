// Contas do quadro "Comparar" (Financeiro): indicadores derivados de cada departamento ou área, a partir dos totais que a Previsão
// já calcula para esse filtro. Puro (sem DOM, sem estado da app) — testado em tests/comparar-logica.test.js.
const CompararLogica = {
  LIMITE_SOBRECARGA: 100,   // % do custo da equipa coberto por horas em projetos
  LIMITE_FOLGA: 60,

  // t: { pessoas, rec, fat, backlog, pipeline, custo, custoHoras, recProjetos: [€ de cada projeto no ano] }
  // custo = null quando não se separa (filtro Tipo ligado): tudo o que depende dele fica null.
  indicadores(t) {
    const temCusto = t.custo !== null && t.custo !== undefined && t.custo > 0;
    const margem = temCusto ? t.rec - t.custo : null;
    const horasPct = temCusto ? t.custoHoras / t.custo * 100 : null;
    return {
      pessoas: t.pessoas, rec: t.rec, fat: t.fat, backlog: t.backlog, pipeline: t.pipeline,
      custo: temCusto ? t.custo : null,
      margem,
      margemPct: temCusto && t.rec > 49 ? margem / t.rec * 100 : null,
      horasPct,
      mesesCobertos: temCusto ? t.backlog / (t.custo / 12) : null,
      top3Pct: this.pesoDosMaiores(t.recProjetos, 3),
      alerta: horasPct === null ? '' : (horasPct > this.LIMITE_SOBRECARGA ? 'sobrecarga' : (horasPct < this.LIMITE_FOLGA ? 'folga' : ''))
    };
  },

  // Peso (%) dos n maiores valores no total. null quando não há receita.
  pesoDosMaiores(valores, n) {
    const v = (valores || []).filter(x => x > 0).sort((a, b) => b - a);
    const total = v.reduce((s, x) => s + x, 0);
    return total > 49 ? v.slice(0, n).reduce((s, x) => s + x, 0) / total * 100 : null;
  },

  // O que está no total e em nenhuma das partes (pessoas e projetos sem departamento). null quando não sobra nada.
  // Os 3 maiores projetos não se obtêm por diferença: ficam vazios.
  resto(total, partes) {
    const menos = c => total[c] - partes.reduce((s, p) => s + (p[c] || 0), 0);
    const t = { recProjetos: [], custo: null };
    ['pessoas', 'rec', 'fat', 'backlog', 'pipeline', 'custoHoras'].forEach(c => { t[c] = menos(c); });
    if (total.custo !== null && total.custo !== undefined) t.custo = menos('custo');
    const sobra = t.pessoas > 0 || [t.rec, t.fat, t.backlog, t.pipeline, t.custo || 0, t.custoHoras].some(v => Math.abs(v) > 49);
    return sobra ? t : null;
  },

  // Seleção do que comparar (ids de áreas; vazia = tudo). Carregar num grupo já todo escolhido tira-o; senão junta-o.
  alternar(selecao, ids) {
    const nova = new Set(selecao), todos = ids.length > 0 && ids.every(id => nova.has(id));
    ids.forEach(id => { if (todos) nova.delete(id); else nova.add(id); });
    return nova;
  },

  // ---------- gráficos ----------
  PISO_MARGEM: -100,        // margens % abaixo disto desenham-se no limite (senão esmagam as outras)
  METRICAS: [
    { id: 'rec', nome: 'Reconhecimento' }, { id: 'margemPct', nome: 'Margem %' }, { id: 'horasPct', nome: 'Horas em projetos' },
    { id: 'backlog', nome: 'Backlog' }, { id: 'porPessoa', nome: 'Por pessoa' }
  ],

  valorDe(i, metrica) {
    if (metrica === 'porPessoa') return i.pessoas > 0 ? i.rec / i.pessoas : null;
    return i[metrica];
  },

  // areas: [{ nome, i: indicadores }]. Ordena da maior para a menor, sem as que não têm valor. peso: 0..1, comprimento da barra.
  ranking(areas, metrica) {
    const linhas = areas.map(a => ({ nome: a.nome, v: this.valorDe(a.i, metrica) })).filter(l => l.v !== null && l.v !== undefined);
    const desenhado = l => metrica === 'margemPct' ? Math.max(l.v, this.PISO_MARGEM) : l.v;
    const max = Math.max(0, ...linhas.map(l => Math.abs(desenhado(l))));
    return linhas.sort((a, b) => b.v - a.v).map(l => ({ nome: l.nome, v: l.v, peso: max ? Math.abs(desenhado(l)) / max : 0 }));
  },

  // Dispersão margem % × horas em projetos: os pontos e os limites dos eixos. Fora ficam as áreas sem margem calculável.
  dispersao(areas) {
    const com = areas.filter(a => a.i.margemPct !== null && a.i.horasPct !== null);
    const pontos = com.map(a => ({ nome: a.nome, x: a.i.horasPct, y: Math.max(a.i.margemPct, this.PISO_MARGEM), margemPct: a.i.margemPct, rec: a.i.rec }));
    const teto = v => Math.ceil(v / 20) * 20;
    return {
      pontos, fora: areas.filter(a => !com.includes(a)).map(a => a.nome),
      xMax: teto(Math.max(120, ...pontos.map(p => p.x))),
      yMin: Math.floor(Math.min(0, ...pontos.map(p => p.y)) / 20) * 20,
      yMax: teto(Math.max(20, ...pontos.map(p => p.y)))
    };
  },

  // Uma linha sem gente nem valores não entra no quadro (vai para a nota "sem dados").
  semDados(t) {
    return !t.custoHoras && [t.rec, t.fat, t.backlog, t.pipeline].every(v => !(Math.abs(v) > 49));
  }
};
if (typeof module !== 'undefined') module.exports = CompararLogica;
