// Seleção de pessoas: regras puras, sem DOM nem rede — testadas em tests/selecao-pessoas-logica.test.js.
//
// Parte da organização: departamentos → áreas (equipas) → pessoas. Nunca devolve a lista completa: antes de se escolher a
// área (ou de se escrever parte do nome) mostram-se os níveis com o nº de pessoas, e as pessoas vêm no máximo MAXIMO de cada vez.
const SelecaoPessoasLogica = {
  MAXIMO: 20,       // pessoas à vista de cada vez; quando ao todo não há mais do que isto, mostram-se logo
  MIN_LETRAS: 2,    // a partir de quantas letras se procura pelo nome
  SEM: '__sem',     // "sem departamento" / "sem área" é uma escolha, não é o mesmo que "todos"

  norm(t) { return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); },

  // Junta a cada pessoa ({ id, nome, … }) a área e os departamentos dela. "departamentosDe(recurso)" → ids (PessoasLogica.departamentosDaPessoa).
  preparar(pessoas, estado, departamentosDe) {
    const recurso = new Map((estado.recursos || []).map(r => [r.id, r])), area = new Map((estado.equipas || []).map(e => [e.id, e])),
      dep = new Map((estado.departamentos || []).map(d => [d.id, d]));
    const vistos = new Set();
    return (pessoas || []).filter(p => p && p.id && !vistos.has(p.id) && vistos.add(p.id)).map(p => {
      const r = recurso.get(p.id), a = r && area.get(r.equipaId);
      const deps = (r ? departamentosDe(r) : []).filter(id => dep.has(id));
      return Object.assign({}, p, {
        areaId: a ? a.id : '', areaNome: a ? a.nome : '', areaDep: a && dep.has(a.departamentoId) ? a.departamentoId : '',
        deps, onde: [a ? a.nome : '', ...deps.map(id => dep.get(id).nome)].filter(Boolean).join(' · ')
      });
    }).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt'));
  },
  noDepartamento(p, depId) { return !depId || (depId === this.SEM ? !p.deps.length : p.deps.includes(depId)); },
  // A área da pessoa vista de um departamento: quem o dirige mas é de uma área de outro fica em "Sem área" neste.
  areaEm(p, depId) { return p.areaId && (!depId || p.areaDep === (depId === this.SEM ? '' : depId)) ? p.areaId : this.SEM; },

  // Só entram departamentos e áreas com alguém para escolher, por nome, e "Sem …" no fim. [{ id, nome, n }]
  departamentos(pessoas, estado) {
    const l = (estado.departamentos || []).map(d => ({ id: d.id, nome: d.nome, n: pessoas.filter(p => p.deps.includes(d.id)).length }));
    return this._fechar(l, pessoas.filter(p => !p.deps.length).length, 'Sem departamento');
  },
  areas(pessoas, estado, depId) {
    if (!depId) return [];
    const n = new Map();
    pessoas.filter(p => this.noDepartamento(p, depId)).forEach(p => { const a = this.areaEm(p, depId); n.set(a, (n.get(a) || 0) + 1); });
    return this._fechar((estado.equipas || []).map(e => ({ id: e.id, nome: e.nome, n: n.get(e.id) || 0 })), n.get(this.SEM) || 0, 'Sem área');
  },
  _fechar(lista, nSem, rotuloSem) {
    const l = lista.filter(x => x.n).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt'));
    if (nSem) l.push({ id: this.SEM, nome: rotuloSem, n: nSem });
    return l;
  },

  // O que a lista mostra com este filtro { texto, departamentoId, areaId }:
  // { tipo: 'departamentos' | 'areas' | 'pessoas', itens, mais } ("mais" = pessoas que ficaram por mostrar).
  mostrar(pessoas, estado, filtro) {
    const f = filtro || {}, texto = this.norm(f.texto), procura = texto.length >= this.MIN_LETRAS;
    const poucas = pessoas.length <= this.MAXIMO;
    if (!procura && !poucas) {
      if (!f.departamentoId) return { tipo: 'departamentos', itens: this.departamentos(pessoas, estado), mais: 0 };
      if (!f.areaId) return { tipo: 'areas', itens: this.areas(pessoas, estado, f.departamentoId), mais: 0 };
    }
    let l = pessoas.filter(p => this.noDepartamento(p, f.departamentoId) && (!f.areaId || this.areaEm(p, f.departamentoId) === f.areaId));
    if (procura) {
      const palavras = texto.split(/\s+/), tem = t => palavras.every(w => t.includes(w));
      // Procura no nome, na área e no departamento; quem tem tudo no nome vem primeiro.
      l = l.filter(p => tem(this.norm(p.nome + ' ' + p.onde)));
      l = [...l.filter(p => tem(this.norm(p.nome))), ...l.filter(p => !tem(this.norm(p.nome)))];
    }
    return { tipo: 'pessoas', itens: l.slice(0, this.MAXIMO), mais: Math.max(0, l.length - this.MAXIMO) };
  },

  // Por onde se começa: se toda a gente é do mesmo departamento (um filtro do ecrã já o escolheu), a escolha abre nele; e o mesmo
  // para a área. Com poucas pessoas não faz falta, porque se mostram logo.
  inicio(pessoas, estado) {
    if (pessoas.length <= this.MAXIMO) return { departamentoId: '', areaId: '' };
    const dep = this.departamentos(pessoas, estado).find(d => d.n === pessoas.length), depId = dep ? dep.id : '';
    const area = this.areas(pessoas, estado, depId).find(a => a.n === pessoas.length);
    return { departamentoId: depId, areaId: area ? area.id : '' };
  },

  // Junta ou retira um id da lista de escolhidos (sem alterar a original).
  alternar(ids, id) { return ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]; }
};
if (typeof module !== 'undefined') module.exports = SelecaoPessoasLogica;
