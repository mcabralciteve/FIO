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

  // Uma oportunidade com várias áreas (Estimativa) reparte-se em partes: cada uma é uma cópia da oportunidade com a sua área, a sua
  // direção e a fração do valor (_fracao; soma 1). Só ficam as partes que o âmbito e os filtros deixam ver. A primeira parte que
  // fica leva _primeira = true: é a que conta como «uma oportunidade» (n), para não se contar a mesma duas vezes.
  // ctx.partesDe(op) → [{ equipaId, deptId, fracao }] (opcional; sem ele a oportunidade é uma só parte, como estava).
  partes(ops, ctx) {
    const out = [];
    (ops || []).forEach(op => {
      const ps = ctx.partesDe ? ctx.partesDe(op) : [{ equipaId: op.equipa_id || '', deptId: op.departamento_id || '', fracao: 1 }];
      let primeira = true;
      ps.forEach(p => {
        const copia = Object.assign({}, op, { equipa_id: p.equipaId || null, departamento_id: p.deptId || null, _fracao: p.fracao, _primeira: false });
        if (!this.entra(copia, ctx)) return;
        copia._primeira = primeira; primeira = false;
        out.push(copia);
      });
    });
    return out;
  },

  calcular(ops, ctx) {
    const meses = ctx.meses;
    const hoje = ctx.hojeISO;
    const porMes = new Map(meses.map(m => [m, { mes: m, n: 0, bruto: 0, ponderado: 0, ganhoN: 0, ganho: 0 }]));
    const r = {
      meses: [...porMes.values()],
      atrasadas: this._vazio(), semData: this._vazio(), depois: this._vazio(), antes: this._vazio(),
      semValor: 0, ganhoFora: { n: 0, valor: 0 }, maiores: [], total: this._vazio(), ganho: { n: 0, valor: 0 }
    };
    const ultimo = meses[meses.length - 1];
    const maiores = new Map();
    this.partes(ops, ctx).forEach(op => {
      const cat = ctx.categoriaDe(op), um = op._primeira ? 1 : 0;
      if (cat === 'perdida') return;
      const valor = (Number(ctx.valorDe(op)) || 0) * op._fracao;
      if (cat === 'ganha') {
        // Ganho no mês em que se fechou.
        const k = (op.data_fecho || '').slice(0, 7);
        const linha = porMes.get(k);
        if (linha) { linha.ganhoN += um; linha.ganho += valor; r.ganho.n += um; r.ganho.valor += valor; }
        else r.ganhoFora.n += um, r.ganhoFora.valor += valor;
        return;
      }
      if (!(valor > 0)) { r.semValor += um; return; }
      const pond = valor * Math.min(100, Math.max(0, Number(ctx.probabilidade(op)) || 0)) / 100;
      const somar1 = (o) => { o.n += um; o.bruto += valor; o.ponderado += pond; };
      if (!op.data_prevista_fecho) { somar1(r.semData); return; }
      if (op.data_prevista_fecho < hoje) { somar1(r.atrasadas); return; }
      const k = op.data_prevista_fecho.slice(0, 7);
      const linha = porMes.get(k);
      if (!linha) { somar1(k > ultimo ? r.depois : r.antes); return; }
      linha.n += um; linha.bruto += valor; linha.ponderado += pond;
      somar1(r.total);
      // Nos maiores, uma oportunidade com várias áreas aparece uma vez, com a soma das partes que entram.
      const m = maiores.get(op.id);
      if (m) { m.valor += valor; m.ponderado += pond; } else maiores.set(op.id, { op, valor, ponderado: pond, mes: k });
    });
    r.maiores = [...maiores.values()];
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
    // Cada parte da oportunidade conta no seu grupo (área ou direção); n conta a oportunidade uma vez por grupo.
    const vistos = new Set();
    const dar = k => {
      if (!grupos.has(k)) {
        const nome = k ? ((por === 'area' ? ctx.nomeArea(k) : ctx.nomeDept(k)) || '(removido)') : (por === 'area' ? 'Sem área' : 'Sem direção');
        grupos.set(k, { id: k, nome, sem: !k, n: 0, bruto: 0, ponderado: 0, ganhoN: 0, ganho: 0 });
      }
      return grupos.get(k);
    };
    const nos = new Set(ctx.meses);
    this.partes(ops, ctx).forEach(op => {
      const cat = ctx.categoriaDe(op);
      if (cat === 'perdida') return;
      const valor = (Number(ctx.valorDe(op)) || 0) * op._fracao;
      const chave = chaveDe(op), novo = !vistos.has(op.id + '|' + chave);
      if (cat === 'ganha') {
        if (!nos.has((op.data_fecho || '').slice(0, 7))) return;
        const g = dar(chave); vistos.add(op.id + '|' + chave); if (novo) g.ganhoN++; g.ganho += valor;
        return;
      }
      if (!(valor > 0) || !op.data_prevista_fecho || op.data_prevista_fecho < ctx.hojeISO || !nos.has(op.data_prevista_fecho.slice(0, 7))) return;
      const g = dar(chave); vistos.add(op.id + '|' + chave);
      if (novo) g.n++;
      g.bruto += valor; g.ponderado += valor * Math.min(100, Math.max(0, Number(ctx.probabilidade(op)) || 0)) / 100;
    });
    return [...grupos.values()].sort((a, b) => (a.sem - b.sem) || b.ponderado - a.ponderado || b.ganho - a.ganho || a.nome.localeCompare(b.nome, 'pt'));
  },

  // Funil de vendas de UM tipo de oportunidade: quantas estão agora em cada etapa em curso (na ordem do funil), o que se fechou
  // no período e porquê se perdeu. Só entra o que o âmbito e os filtros de direção, área e «só as que giro» deixam ver
  // (o filtro de tipo é aqui o próprio `tipoId`; o horizonte só serve para o que se fechou).
  // etapas: as etapas EM CURSO desse tipo, por ordem do funil ({ id, nome, probabilidade }).
  // ctx leva ainda resultadoDe(op) → 'aberta'|'ganha'|'perdida'|'abandonada' e motivoNome(id).
  // Não há histórico de etapas: «alcançaram» conta o que está agora nesta etapa ou numa seguinte, mais as ganhas. As perdidas não
  // entram (não se sabe em que etapa caíram), pelo que as taxas de passagem tendem a ficar otimistas.
  funil(ops, ctx, tipoId, etapas) {
    const ctx2 = Object.assign({}, ctx, { filtros: Object.assign({}, ctx.filtros, { tipoId: '' }) });
    const de = ctx.meses[0] + '-01', ate = ctx.meses[ctx.meses.length - 1] + '-31';
    const idx = new Map(etapas.map((e, i) => [e.id, i]));
    const linhas = etapas.map(e => ({ etapa: e, n: 0, bruto: 0, ponderado: 0, alcancaram: 0, passagem: null }));
    const fech = { ganhas: { n: 0, valor: 0 }, perdidas: { n: 0, valor: 0 }, abandonadas: { n: 0, valor: 0 }, conversao: null, conversaoValor: null };
    const motivos = new Map();
    let ganhasTotal = 0;
    this.partes((ops || []).filter(op => op.tipo_id === tipoId), ctx2).forEach(op => {
      const res = ctx.resultadoDe(op), um = op._primeira ? 1 : 0;
      const valor = (Number(ctx.valorDe(op)) || 0) * op._fracao;
      if (res === 'aberta') {
        const i = idx.get(op.etapa_id);
        if (i === undefined) return;
        const l = linhas[i];
        l.n += um; l.bruto += valor; l.ponderado += valor * Math.min(100, Math.max(0, Number(ctx.probabilidade(op)) || 0)) / 100;
        return;
      }
      if (res === 'ganha') ganhasTotal += um;
      const d = op.data_fecho || '';
      if (d < de || d > ate) return;
      const alvo = fech[res + 's'];
      if (!alvo) return;
      alvo.n += um; alvo.valor += valor;
      if (res === 'perdida') {
        const k = op.motivo_perda_id || '';
        if (!motivos.has(k)) motivos.set(k, { id: k, nome: ctx.motivoNome(k) || 'Sem motivo registado', n: 0, valor: 0 });
        motivos.get(k).n += um; motivos.get(k).valor += valor;
      }
    });
    // Alcançaram a etapa i: em curso nela ou nas seguintes, mais as ganhas.
    let depois = ganhasTotal;
    for (let i = linhas.length - 1; i >= 0; i--) { depois += linhas[i].n; linhas[i].alcancaram = depois; }
    linhas.forEach((l, i) => { l.passagem = i > 0 && linhas[i - 1].alcancaram > 0 ? l.alcancaram / linhas[i - 1].alcancaram : null; });
    const f = fech.ganhas.n + fech.perdidas.n + fech.abandonadas.n, fv = fech.ganhas.valor + fech.perdidas.valor + fech.abandonadas.valor;
    fech.conversao = f ? fech.ganhas.n / f : null;
    fech.conversaoValor = fv > 0 ? fech.ganhas.valor / fv : null;
    const total = linhas.reduce((t, l) => ({ n: t.n + l.n, bruto: t.bruto + l.bruto, ponderado: t.ponderado + l.ponderado }), { n: 0, bruto: 0, ponderado: 0 });
    return { etapas: linhas, total, fechadas: fech, ganhasTotal, motivos: [...motivos.values()].sort((a, b) => b.n - a.n || b.valor - a.valor).slice(0, 5) };
  }
};
if (typeof module !== 'undefined') module.exports = ForecastComercialLogica;
