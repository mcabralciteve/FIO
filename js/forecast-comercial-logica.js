// Forecast comercial (Financeiro → Comercial): regras puras (sem ecrã nem rede), para se poderem testar.
// Recebe as oportunidades do CRM já carregadas e devolve, por mês de fecho previsto, o valor bruto e o ponderado
// pela probabilidade da etapa, mais o que já foi ganho no mês. Usa sempre a CATEGORIA da etapa, nunca o nome.
//
// ctx:
//   categoriaDe(op) → 'aberta' | 'ganha' | 'perdida';   probabilidade(op) → 0..100;   valorDe(op) → valor em €;
//   hojeISO → 'AAAA-MM-DD';   meses → ['AAAA-MM', …] do horizonte;
//   ambito → Set de ids de áreas que a pessoa pode ver, ou null (toda a empresa);
//   deptDaArea(equipaId) → id do departamento dessa área (ou '');
//   filtros → { tipoId, deptId, equipaId, soMinhas };   meuRecursoId → quem pergunta (para «só as que giro»).
const ForecastComercialLogica = {
  // 'AAAA-MM' de hoje e dos n-1 meses seguintes.
  mesesSeguintes(hojeISO, n) {
    let a = Number(hojeISO.slice(0, 4)), m = Number(hojeISO.slice(5, 7));
    const r = [];
    for (let i = 0; i < n; i++) { r.push(`${a}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; a++; } }
    return r;
  },
  // Os 12 meses do ano civil de hoje.
  mesesDoAno(hojeISO) {
    const a = hojeISO.slice(0, 4);
    return Array.from({ length: 12 }, (_, i) => `${a}-${String(i + 1).padStart(2, '0')}`);
  },

  // A oportunidade está dentro do que a pessoa pode ver (as áreas do âmbito) e dos filtros do ecrã?
  // Sem âmbito vê-se tudo; com âmbito, o que não tem área atribuída fica de fora (só quem vê tudo o vê).
  entra(op, ctx) {
    const f = ctx.filtros || {};
    if (ctx.ambito && !ctx.ambito.has(op.equipa_id || '')) return false;
    if (f.tipoId && op.tipo_id !== f.tipoId) return false;
    if (f.equipaId && op.equipa_id !== f.equipaId) return false;
    // Direção: a da própria oportunidade, ou a da área responsável.
    if (f.deptId && op.departamento_id !== f.deptId && !(op.equipa_id && ctx.deptDaArea && ctx.deptDaArea(op.equipa_id) === f.deptId)) return false;
    if (f.soMinhas && (!ctx.meuRecursoId || op.responsavel_id !== ctx.meuRecursoId)) return false;
    return true;
  },

  _vazio() { return { n: 0, bruto: 0, ponderado: 0 }; },

  calcular(ops, ctx) {
    const meses = ctx.meses;
    const hoje = ctx.hojeISO;
    const porMes = new Map(meses.map(m => [m, { mes: m, n: 0, bruto: 0, ponderado: 0, ganhoN: 0, ganho: 0 }]));
    const r = {
      meses: [...porMes.values()],
      atrasadas: this._vazio(), semData: this._vazio(), depois: this._vazio(), antes: this._vazio(),
      semValor: 0, ganhoFora: { n: 0, valor: 0 }, maiores: [], total: this._vazio(), ganho: { n: 0, valor: 0 }
    };
    const somar = (o, valor, pond) => { o.n++; o.bruto += valor; o.ponderado += pond; };
    const ultimo = meses[meses.length - 1];
    (ops || []).forEach(op => {
      if (!this.entra(op, ctx)) return;
      const cat = ctx.categoriaDe(op);
      if (cat === 'perdida') return;
      const valor = Number(ctx.valorDe(op)) || 0;
      if (cat === 'ganha') {
        // Ganho no mês em que se fechou.
        const k = (op.data_fecho || '').slice(0, 7);
        const linha = porMes.get(k);
        if (linha) { linha.ganhoN++; linha.ganho += valor; r.ganho.n++; r.ganho.valor += valor; }
        else r.ganhoFora.n++, r.ganhoFora.valor += valor;
        return;
      }
      if (!(valor > 0)) { r.semValor++; return; }
      const pond = valor * Math.min(100, Math.max(0, Number(ctx.probabilidade(op)) || 0)) / 100;
      if (!op.data_prevista_fecho) { somar(r.semData, valor, pond); return; }
      if (op.data_prevista_fecho < hoje) { somar(r.atrasadas, valor, pond); return; }
      const k = op.data_prevista_fecho.slice(0, 7);
      const linha = porMes.get(k);
      if (!linha) { somar(k > ultimo ? r.depois : r.antes, valor, pond); return; }
      linha.n++; linha.bruto += valor; linha.ponderado += pond;
      somar(r.total, valor, pond);
      r.maiores.push({ op, valor, ponderado: pond, mes: k });
    });
    r.maiores.sort((a, b) => b.ponderado - a.ponderado || b.valor - a.valor || String(a.op.titulo || '').localeCompare(String(b.op.titulo || ''), 'pt'));
    r.maiores = r.maiores.slice(0, 10);
    return r;
  },

  // O mesmo forecast, repartido por Área ('area') ou por Direção ('dept'). Só entra o que está dentro do horizonte (as em curso
  // com fecho previsto num dos meses; as ganhas fechadas num deles), por isso a soma dos grupos bate com o total de calcular().
  // A direção é a da própria oportunidade; se não tiver, a da área responsável. Sem nada disso: grupo «sem».
  // ctx leva ainda nomeArea(id) e nomeDept(id). Ordena pelo ponderado (e, a seguir, pelo ganho); o grupo «sem» vai sempre para o fim.
  porGrupo(ops, ctx, por) {
    const grupos = new Map();
    const chaveDe = op => {
      if (por === 'area') return op.equipa_id || '';
      return op.departamento_id || (op.equipa_id && ctx.deptDaArea ? ctx.deptDaArea(op.equipa_id) : '') || '';
    };
    const dar = k => {
      if (!grupos.has(k)) {
        const nome = k ? ((por === 'area' ? ctx.nomeArea(k) : ctx.nomeDept(k)) || '(removido)') : (por === 'area' ? 'Sem área' : 'Sem direção');
        grupos.set(k, { id: k, nome, sem: !k, n: 0, bruto: 0, ponderado: 0, ganhoN: 0, ganho: 0 });
      }
      return grupos.get(k);
    };
    const nos = new Set(ctx.meses);
    (ops || []).forEach(op => {
      if (!this.entra(op, ctx)) return;
      const cat = ctx.categoriaDe(op);
      if (cat === 'perdida') return;
      const valor = Number(ctx.valorDe(op)) || 0;
      if (cat === 'ganha') {
        if (!nos.has((op.data_fecho || '').slice(0, 7))) return;
        const g = dar(chaveDe(op)); g.ganhoN++; g.ganho += valor;
        return;
      }
      if (!(valor > 0) || !op.data_prevista_fecho || op.data_prevista_fecho < ctx.hojeISO || !nos.has(op.data_prevista_fecho.slice(0, 7))) return;
      const g = dar(chaveDe(op));
      g.n++; g.bruto += valor; g.ponderado += valor * Math.min(100, Math.max(0, Number(ctx.probabilidade(op)) || 0)) / 100;
    });
    return [...grupos.values()].sort((a, b) => (a.sem - b.sem) || b.ponderado - a.ponderado || b.ganho - a.ganho || a.nome.localeCompare(b.nome, 'pt'));
  }
};
if (typeof module !== 'undefined') module.exports = ForecastComercialLogica;
