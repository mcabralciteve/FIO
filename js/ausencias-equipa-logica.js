// Ausências → Vista de Equipa: mapa com uma linha por pessoa e uma coluna por dia. Regras puras (sem DOM nem rede), testadas em
// tests/ausencias-equipa-logica.test.js.
//  - cada ausência é uma barra contínua; os fins de semana e feriados ("bloqueados") pelo meio não a partem nem contam como dias;
//  - quem saiu da empresa aparece só até à data de saída (a mesma regra do Registo do Dia);
//  - "disponíveis" conta, em cada dia útil, quem não tem ausência nesse dia. Os pedidos por aprovar já contam como ausência.
const AusEquipaLogica = {
  _cal() { return typeof AusenciasCal !== 'undefined' ? AusenciasCal : require('./ausencias-calendario.js'); },
  _dia() { return typeof PreenchimentoDiaLogica !== 'undefined' ? PreenchimentoDiaLogica : require('./preenchimento-dia-logica.js'); },

  // Primeiro e último dia do período: "meses" meses a partir de ano/mes (mes: 0 a 11).
  periodo(ano, mes, meses) {
    const iso = d => d.toISOString().slice(0, 10);
    return { de: iso(new Date(Date.UTC(ano, mes, 1))), ate: iso(new Date(Date.UTC(ano, mes + meses, 0))) };
  },

  // pessoas: [{ id, nome, grupo, ativo, dataSaida }]; ausencias: [{ id, recursoId, tipo, dataInicio, dataFim, estado }]
  // Devolve { dias: [iso], linhas: [{ pessoa, faixas, barras }], totais: { iso: { total, disponiveis, ausentes: [barra], pouco } } }.
  mapa({ de, ate, pessoas, ausencias, bloqueado }) {
    const C = this._cal(), dias = C.diasDe({ dataInicio: de, dataFim: ate }), pos = new Map(dias.map((d, i) => [d, i]));
    const conta = (p, iso) => this._dia().contaNoDia(p, iso);
    const porPessoa = new Map();
    ausencias.filter(a => a.estado !== 'rejeitada').forEach(a => (porPessoa.get(a.recursoId) || porPessoa.set(a.recursoId, []).get(a.recursoId)).push(a));
    const linhas = pessoas.filter(p => conta(p, de)).map(p => {
      const barras = (porPessoa.get(p.id) || []).map(a => {
        const fim = p.dataSaida && p.dataSaida < a.dataFim ? p.dataSaida : a.dataFim;
        if (fim < a.dataInicio || a.dataInicio > ate || fim < de) return null;
        const i = a.dataInicio < de ? de : a.dataInicio, f = fim > ate ? ate : fim;
        return {
          id: a.id, pessoa: p, tipo: a.tipo, pendente: a.estado === 'pendente', dataInicio: a.dataInicio, dataFim: fim,
          dias: C.diasDe({ dataInicio: a.dataInicio, dataFim: fim }).filter(d => !bloqueado(d)).length,
          col: pos.get(i), tam: pos.get(f) - pos.get(i) + 1, vemDeAntes: a.dataInicio < de, continua: fim > ate
        };
      }).filter(Boolean).sort((a, b) => a.col - b.col || b.tam - a.tam);
      // Ausências sobrepostas da mesma pessoa (ex.: uma alteração por aprovar) ficam em faixas diferentes.
      const fins = [];
      barras.forEach(b => {
        let k = fins.findIndex(f => f < b.col);
        if (k < 0) k = fins.length;
        fins[k] = b.col + b.tam - 1; b.faixa = k;
      });
      return { pessoa: p, faixas: Math.max(1, fins.length), barras };
    }).sort((a, b) => (!a.pessoa.grupo - !b.pessoa.grupo) || String(a.pessoa.grupo).localeCompare(String(b.pessoa.grupo), 'pt') || a.pessoa.nome.localeCompare(b.pessoa.nome, 'pt'));
    const totais = {};
    dias.forEach((iso, i) => {
      if (bloqueado(iso)) return;
      const presentes = linhas.filter(l => conta(l.pessoa, iso));
      const ausentes = presentes.map(l => l.barras.filter(b => i >= b.col && i < b.col + b.tam).sort((a, b) => a.pendente - b.pendente)[0]).filter(Boolean);
      const disponiveis = presentes.length - ausentes.length;
      totais[iso] = { total: presentes.length, disponiveis, ausentes, pouco: disponiveis < presentes.length / 2 };
    });
    return { dias, linhas, totais };
  },
  // Quem mais está ausente, no mesmo grupo (equipa), em algum dia útil desta ausência.
  nosMesmosDias(barra, linhas, bloqueado) {
    const uteis = this._cal().diasDe(barra).filter(d => !bloqueado(d));
    return linhas.filter(l => l.pessoa.id !== barra.pessoa.id && l.pessoa.grupo === barra.pessoa.grupo)
      .flatMap(l => l.barras.filter(b => uteis.some(d => d >= b.dataInicio && d <= b.dataFim)));
  }
};
if (typeof module !== 'undefined') module.exports = AusEquipaLogica;
