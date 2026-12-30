// Horas reais de TODAS as tarefas de um projeto, calculadas de uma só vez (uma passagem pelos registos). A conta é a mesma de
// App.horasReaisTarefa (que, chamada tarefa a tarefa, percorria todos os registos de horas da empresa por cada tarefa — num projeto
// longo, com centenas de tarefas e dezenas de milhares de registos, isso custava segundos a cada alteração). Testada contra a versão
// lenta em tests/horas-reais-logica.test.js.
//
// Regras (as mesmas de sempre):
//  - um registo ligado por id a uma tarefa do projeto conta para ela;
//  - sem ligação por id, conta pelo NOME da tarefa, mas só se o nome for único no projeto;
//  - uma tarefa-resumo soma as suas próprias horas diretas e as das filhas;
//  - registos sem correspondência a nenhuma tarefa (em branco, ou texto livre) só se atribuem a uma tarefa-folha se for a ÚNICA
//    tarefa-folha dessa pessoa no projeto; havendo mais que uma, ficam por atribuir.
const HorasReaisLogica = {
  normalizar(s) { return String(s || '').trim().toLowerCase(); },

  // p: { id, idInterno, tarefas: [{ id, nome, parentId, recursoIds }] }; registos: [{ projetoId, projetoIdInterno, tarefaId, tarefaNome, pessoa, horas }];
  // recursos: [{ id, nome }]. Devolve Map: id da tarefa → horas reais.
  porTarefa(p, registos, recursos) {
    const n = s => this.normalizar(s);
    const horasDe = r => parseFloat(r.horas) || 0;
    const pertence = r => r.projetoId ? r.projetoId === p.id : (!!p.idInterno && r.projetoIdInterno === p.idInterno);
    const tarefas = p.tarefas || [];
    const idsTarefas = new Set(tarefas.map(x => x.id));
    const nomesTodas = new Set(), contagemNome = new Map(), filhos = new Map();
    tarefas.forEach(x => {
      const k = n(x.nome);
      nomesTodas.add(k); contagemNome.set(k, (contagemNome.get(k) || 0) + 1);
      if (x.parentId !== null && x.parentId !== undefined) { if (!filhos.has(x.parentId)) filhos.set(x.parentId, []); filhos.get(x.parentId).push(x); }
    });
    const recursoPorNome = new Map();
    (recursos || []).forEach(x => { const k = n(x.nome); if (!recursoPorNome.has(k)) recursoPorNome.set(k, x.id); });

    // Uma passagem pelos registos do projeto: por id, por nome (sem ligação) e "sem correspondência" por pessoa.
    const porId = new Map(), porNome = new Map(), semCorrespondencia = new Map();
    const somar = (m, k, h) => m.set(k, (m.get(k) || 0) + h);
    (registos || []).forEach(r => {
      if (!pertence(r)) return;
      const h = horasDe(r);
      if (r.tarefaId && idsTarefas.has(r.tarefaId)) { somar(porId, r.tarefaId, h); return; }
      const nr = n(r.tarefaNome);
      if (nr) somar(porNome, nr, h);
      if (nr && nomesTodas.has(nr)) return;
      const rid = recursoPorNome.get(n(r.pessoa));
      if (rid !== undefined) somar(semCorrespondencia, rid, h);
    });

    // Quantas tarefas-folha tem cada pessoa neste projeto.
    const folhasDaPessoa = new Map();
    tarefas.forEach(x => { if (!filhos.has(x.id)) new Set(x.recursoIds || []).forEach(rid => somar(folhasDaPessoa, rid, 1)); });

    const diretas = t => (porId.get(t.id) || 0) + (contagemNome.get(n(t.nome)) === 1 ? (porNome.get(n(t.nome)) || 0) : 0);
    const resultado = new Map();
    const calcular = t => {
      if (resultado.has(t.id)) return resultado.get(t.id);
      let total = diretas(t);
      if (filhos.has(t.id)) filhos.get(t.id).forEach(f => { total += calcular(f); });
      else new Set(t.recursoIds || []).forEach(rid => { if (folhasDaPessoa.get(rid) === 1) total += semCorrespondencia.get(rid) || 0; });
      resultado.set(t.id, total);
      return total;
    };
    tarefas.forEach(calcular);
    return resultado;
  },

  // Os registos que fazem as horas reais de UMA tarefa (numa tarefa-resumo, também os das suas descendentes), pelas mesmas regras
  // de porTarefa: a soma dá sempre o valor da coluna "Horas Reais". Devolve [{ registo, horas, tarefaId, tarefaNome, deduzida }];
  // "deduzida" = o registo não indica uma tarefa do projeto e só está aqui por esta ser a única tarefa da pessoa.
  registosDaTarefa(p, tarefaId, registos, recursos) {
    const n = s => this.normalizar(s);
    const tarefas = p.tarefas || [], porId = new Map(tarefas.map(t => [t.id, t]));
    const comFilhos = new Set(tarefas.map(t => t.parentId).filter(x => x !== null && x !== undefined));
    const porNome = new Map(), folhasDaPessoa = new Map(), recursoPorNome = new Map();
    const juntar = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
    tarefas.forEach(t => {
      juntar(porNome, n(t.nome), t);
      if (!comFilhos.has(t.id)) new Set(t.recursoIds || []).forEach(rid => juntar(folhasDaPessoa, rid, t));
    });
    (recursos || []).forEach(x => { const k = n(x.nome); if (!recursoPorNome.has(k)) recursoPorNome.set(k, x.id); });
    const dentro = t => { for (let x = t; x; x = porId.get(x.parentId)) if (x.id === tarefaId) return true; return false; };
    const unica = l => l && l.length === 1 ? l[0] : null;

    const itens = [];
    (registos || []).forEach(r => {
      if (!(r.projetoId ? r.projetoId === p.id : (!!p.idInterno && r.projetoIdInterno === p.idInterno))) return;
      const horas = parseFloat(r.horas) || 0;
      if (!horas) return;
      const nome = n(r.tarefaNome);
      let t = r.tarefaId ? porId.get(r.tarefaId) : null, deduzida = false;
      if (!t && nome && porNome.has(nome)) t = unica(porNome.get(nome));
      else if (!t) { t = unica(folhasDaPessoa.get(recursoPorNome.get(n(r.pessoa)))); deduzida = true; }
      if (t && dentro(t)) itens.push({ registo: r, horas, tarefaId: t.id, tarefaNome: t.nome, deduzida });
    });
    return itens;
  },

  // Arruma esses registos por pessoa (mais horas primeiro) e por dia (do mais antigo para o mais recente). Os que não se podem ver
  // (podeVer(registo) falso) entram só como um total em "outras", sem nomes, dias nem número de pessoas.
  agruparDetalhe(itens, podeVer) {
    const pessoas = new Map(), dias = new Map();
    let total = 0, outras = 0;
    const visiveis = itens.filter(i => { total += i.horas; if (podeVer(i.registo)) return true; outras += i.horas; return false; })
      .sort((a, b) => String(a.registo.data).localeCompare(String(b.registo.data)) || String(a.registo.pessoa).localeCompare(String(b.registo.pessoa), 'pt'));
    visiveis.forEach(i => {
      const k = this.normalizar(i.registo.pessoa), d = i.registo.data;
      if (!pessoas.has(k)) pessoas.set(k, { chave: k, nome: i.registo.pessoa, horas: 0, itens: [] });
      if (!dias.has(d)) dias.set(d, { data: d, horas: 0, itens: [] });
      [pessoas.get(k), dias.get(d)].forEach(g => { g.horas += i.horas; g.itens.push(i); });
    });
    const lista = [...pessoas.values()].sort((a, b) => b.horas - a.horas || a.nome.localeCompare(b.nome, 'pt'));
    lista.forEach(g => { g.dias = new Set(g.itens.map(i => i.registo.data)).size; g.ultimo = g.itens[g.itens.length - 1].registo.data; });
    const l = [...dias.values()];
    return { total, outras, pessoas: lista, dias: l, de: l.length ? l[0].data : '', ate: l.length ? l[l.length - 1].data : '' };
  }
};
if (typeof module !== 'undefined') module.exports = HorasReaisLogica;
