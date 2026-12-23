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

  // Uma linha sem gente nem valores não entra no quadro (vai para a nota "sem dados").
  semDados(t) {
    return !t.custoHoras && [t.rec, t.fat, t.backlog, t.pipeline].every(v => !(Math.abs(v) > 49));
  }
};
if (typeof module !== 'undefined') module.exports = CompararLogica;
