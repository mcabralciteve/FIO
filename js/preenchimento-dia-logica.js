// Vista de equipa do Registo do Dia: quanto falta registar em cada dia. Regras puras (sem DOM nem rede), testadas em
// tests/preenchimento-dia-logica.test.js.
//   verde    toda a gente tem o dia completo        amarelo  80% ou mais das horas esperadas
//   vermelho abaixo de 80%                          cinza    ninguém registou nada
// Hoje e os dias futuros ficam sem cor enquanto não estiverem completos. As horas a mais de uma pessoa nunca tapam as que
// faltam a outra: de cada uma contam, no máximo, as que se esperam dela.
const PreenchimentoDiaLogica = {
  HORAS_DIA: 8,
  LIMITE_AMARELO: 0.8,
  _r(n) { return Math.round(n * 100) / 100; },
  // A pessoa ainda estava na empresa nesse dia? Quem saiu conta até à data de saída; inativo sem data não conta.
  contaNoDia(r, iso) { return r.dataSaida ? iso <= r.dataSaida : r.ativo !== false; },

  // pessoas: [{ id, nome, ausencia ('' ou o motivo), registos: [{ horas }] }]; motivoDia: fim de semana ou feriado ('' = dia útil).
  dia({ iso, hojeISO, motivoDia, pessoas }) {
    const lista = (pessoas || []).map(p => {
      const registado = this._r((p.registos || []).reduce((s, r) => s + (Number(r.horas) || 0), 0));
      const esperado = motivoDia || p.ausencia ? 0 : this.HORAS_DIA;
      return Object.assign({}, p, { registado, esperado, falta: this._r(Math.max(0, esperado - registado)) });
    });
    const soma = campo => this._r(lista.reduce((s, p) => s + p[campo], 0));
    const esperado = soma('esperado'), falta = soma('falta'), registado = soma('registado');
    const contado = this._r(esperado - falta), pct = esperado ? contado / esperado : 0;
    const comHoras = lista.filter(p => p.esperado > 0);
    return {
      iso, motivoDia: motivoDia || '', pessoas: this.ordenar(lista), esperado, contado, registado, falta, pct,
      previstas: comHoras.length, completas: comHoras.filter(p => !p.falta).length, ausentes: lista.filter(p => p.ausencia && !motivoDia).length,
      estado: this.estado({ iso, hojeISO, esperado, falta, registado, pct })
    };
  },
  // 'verde' | 'amarelo' | 'vermelho' | 'cinza' | 'aberto' (hoje ou futuro, por completar) | 'livre' (ninguém tinha de registar)
  estado({ iso, hojeISO, esperado, falta, registado, pct }) {
    if (!esperado) return 'livre';
    if (!falta) return 'verde';
    if (iso >= hojeISO) return 'aberto';
    if (!registado) return 'cinza';
    return pct + 1e-9 >= this.LIMITE_AMARELO ? 'amarelo' : 'vermelho';
  },
  // Primeiro quem tem mais horas em falta; depois os completos; os ausentes no fim.
  ordenar(lista) {
    return lista.slice().sort((a, b) => b.falta - a.falta || (b.esperado > 0) - (a.esperado > 0) || a.nome.localeCompare(b.nome, 'pt'));
  }
};
if (typeof module !== 'undefined') module.exports = PreenchimentoDiaLogica;
