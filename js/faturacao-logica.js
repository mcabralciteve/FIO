// Filtros do ecrã Faturação: lógica pura (sem DOM nem Supabase). O departamento e a área de uma fatura são os da equipa do
// PROJETO (a fatura é do projeto, como na Previsão). ctx = { equipas: [{ id, departamentoId }], gestoresDe: p => [recursoId] }.
const FaturacaoLogica = {
  SEM: '-',   // valor das opções "Sem departamento" / "Sem área" / "Sem cliente"
  // Do mais largo para o mais fino: cada filtro só oferece o que sobra depois dos anteriores.
  DE_PROJETO: ['dept', 'area', 'cliente', 'gestor', 'projeto'],

  filtrosVazios() {
    return { dept: '', area: '', cliente: '', gestor: '', projeto: '', estado: '', de: '', ate: '', numRegisto: '' };
  },

  chaveCliente(p) { return String((p && p.cliente) || '').trim().toLowerCase() || this.SEM; },
  areaDe(p, ctx) { return ctx.equipas.some(e => e.id === p.equipaId) ? p.equipaId : this.SEM; },
  departamentoDe(p, ctx) {
    const e = ctx.equipas.find(x => x.id === p.equipaId);
    return (e && e.departamentoId) || this.SEM;
  },

  casa(p, chave, valor, ctx) {
    if (!valor) return true;
    if (chave === 'dept') return this.departamentoDe(p, ctx) === valor;
    if (chave === 'area') return this.areaDe(p, ctx) === valor;
    if (chave === 'cliente') return this.chaveCliente(p) === valor;
    if (chave === 'gestor') return ctx.gestoresDe(p).includes(valor);
    return p.id === valor;
  },

  // Projetos que passam nos filtros anteriores a "ate" (sem "ate": em todos os filtros de projeto).
  projetos(lista, f, ctx, ate) {
    const chaves = ate ? this.DE_PROJETO.slice(0, this.DE_PROJETO.indexOf(ate)) : this.DE_PROJETO;
    return lista.filter(p => chaves.every(k => this.casa(p, k, f[k], ctx)));
  },

  // Larga as escolhas que deixaram de existir depois de mudar um filtro anterior (ex.: área de outro departamento).
  ajustar(lista, f, ctx) {
    const out = Object.assign(this.filtrosVazios(), f);
    this.DE_PROJETO.forEach(k => {
      if (out[k] && !this.projetos(lista, out, ctx, k).some(p => this.casa(p, k, out[k], ctx))) out[k] = '';
    });
    return out;
  },

  // Clientes (sem repetir, por ordem alfabética; "Sem cliente" no fim): [{ valor, nome }].
  clientes(lista) {
    const porChave = new Map();
    lista.forEach(p => {
      const k = this.chaveCliente(p);
      if (!porChave.has(k)) porChave.set(k, k === this.SEM ? 'Sem cliente' : String(p.cliente).trim());
    });
    return [...porChave].map(([valor, nome]) => ({ valor, nome }))
      .sort((a, b) => (a.valor === this.SEM) - (b.valor === this.SEM) || a.nome.localeCompare(b.nome, 'pt'));
  },

  passa(p, fatura, f, ctx, hojeISO) {
    if (!this.DE_PROJETO.every(k => this.casa(p, k, f[k], ctx))) return false;
    if (f.estado === 'porEmitir' && fatura.emitida) return false;
    if (f.estado === 'emitidas' && !fatura.emitida) return false;
    if (f.estado === 'emAtraso' && !this.emAtraso(fatura, hojeISO)) return false;
    if (f.de && fatura.dataPrevista < f.de) return false;
    if (f.ate && fatura.dataPrevista > f.ate) return false;
    if (f.numRegisto && !String(fatura.numeroRegisto || '').toLowerCase().includes(f.numRegisto)) return false;
    return true;
  },

  // Em atraso: por emitir e com a data prevista já passada (a de hoje ainda não conta).
  emAtraso(fatura, hojeISO) { return !fatura.emitida && !!fatura.dataPrevista && fatura.dataPrevista < hojeISO; },
  diasAtraso(fatura, hojeISO) {
    return this.emAtraso(fatura, hojeISO) ? Math.round((Date.parse(hojeISO) - Date.parse(fatura.dataPrevista)) / 86400000) : 0;
  },
  // Separa as linhas { projeto, fatura } em atraso das restantes, sem mexer na ordem em que vêm.
  separarAtrasadas(linhas, hojeISO) {
    const atrasadas = [], restantes = [];
    linhas.forEach(l => (this.emAtraso(l.fatura, hojeISO) ? atrasadas : restantes).push(l));
    return { atrasadas, restantes };
  },
  oportunidadesDoProjeto(oportunidades, projetoId) { return (oportunidades || []).filter(o => projetoId && o.projeto_id === projetoId); },

  // Avisos (menu, sino e cartão do Início): só as faturas por emitir previstas para o mês em que estamos.
  porEmitirNoMes(faturas, hojeISO) {
    const mes = hojeISO.slice(0, 7);
    return (faturas || []).filter(f => !f.emitida && String(f.dataPrevista || '').slice(0, 7) === mes);
  }
};

if (typeof module !== 'undefined') module.exports = FaturacaoLogica;
