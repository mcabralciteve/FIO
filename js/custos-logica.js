// Custo por hora de cada pessoa ao longo do tempo: regras puras, testadas em tests/custos-logica.test.js.
// recurso.precoCusto é o custo ATUAL; recurso.custosAntes guarda os anteriores: [{ ate: 'AAAA-MM-01', custo }], por ordem de data,
// cada um a valer nos meses ANTES de "ate" (e depois do anterior). Vêm de recursos_custos_historico (supabase/custos_historico.sql).
// Muda-se sempre no início de um mês: as contas da app são mensais, e assim cada mês tem um só custo.
const CustosLogica = {
  n(v) { const x = Number(v); return Number.isFinite(x) ? x : 0; },
  mesValido(mes) { return /^20\d\d-(0[1-9]|1[0-2])$/.test(mes || ''); },
  mesAnterior(mes) { const [a, m] = mes.split('-').map(Number); return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`; },
  // Custo/hora da pessoa num mês 'AAAA-MM' (aceita também uma data). Sem mês, o atual.
  noMes(pessoa, mes) {
    if (!pessoa) return 0;
    const m = String(mes || '').slice(0, 7);
    const c = m ? (pessoa.custosAntes || []).find(x => m < x.ate.slice(0, 7)) : null;
    return this.n(c ? c.custo : pessoa.precoCusto);
  },
  // Muda o custo atual. opcoes: { mes: 'AAAA-MM' a partir do qual vale o novo, sempreSeZero: quem estava a 0 passa a ter o novo
  // também no passado }. Os meses antes de "mes" ficam com o custo que tinham. Sem mês (pessoa nova, ou SQL por correr), não há histórico.
  mudar(pessoa, novo, opcoes) {
    const o = opcoes || {}, atual = this.n(pessoa.precoCusto);
    novo = this.n(novo);
    if (novo === atual) return false;
    if (o.mes && !(o.sempreSeZero && atual === 0)) {
      const antes = this.noMes(pessoa, this.mesAnterior(o.mes)), lista = (pessoa.custosAntes || []).filter(x => x.ate.slice(0, 7) < o.mes);
      pessoa.custosAntes = antes === novo ? lista : lista.concat({ ate: o.mes + '-01', custo: antes });
    }
    pessoa.precoCusto = novo;
    return true;
  },
  // "16 €/h até 11/2026, 20 €/h até 02/2027" ('' sem histórico).
  descrever(pessoa) {
    return ((pessoa && pessoa.custosAntes) || []).map(x => { const [a, m] = this.mesAnterior(x.ate.slice(0, 7)).split('-'); return `${this.n(x.custo)} €/h até ${m}/${a}`; }).join(', ');
  },
  // Diferença do histórico entre dois estados, para o gravar: { gravar: [linhas], apagar: [{ recurso_id, ate }] }.
  diferencas(antes, depois) {
    const mapa = rs => { const m = new Map(); (rs || []).filter(r => !r.custoOculto).forEach(r => (r.custosAntes || []).forEach(x => m.set(r.id + '|' + x.ate, { recurso_id: r.id, ate: x.ate, preco_custo: this.n(x.custo) }))); return m; };
    const a = mapa(antes), d = mapa(depois), ficam = new Set((depois || []).map(r => r.id));
    return {
      gravar: [...d].filter(([k, l]) => !a.has(k) || a.get(k).preco_custo !== l.preco_custo).map(([, l]) => l),
      apagar: [...a].filter(([k, l]) => !d.has(k) && ficam.has(l.recurso_id)).map(([, l]) => ({ recurso_id: l.recurso_id, ate: l.ate }))   // pessoa eliminada: a base apaga em cascata
    };
  }
};
if (typeof module !== 'undefined') module.exports = CustosLogica;
