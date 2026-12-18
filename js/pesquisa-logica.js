// Pesquisa global (Ctrl K): regras puras, sem DOM nem Supabase. Recebe listas já carregadas e devolve
// grupos de resultados; quem desenha a janela é js/pesquisa.js.
const PesquisaLogica = {
  LIMITES: { contas: 5, contactos: 5, oportunidades: 5, destinos: 8 },

  // Sem acentos, em minúsculas e com espaços normalizados: "Têxtil " e "textil" são o mesmo.
  normalizar(s) {
    return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  },

  // Todas as palavras da pesquisa têm de aparecer no texto (por qualquer ordem).
  corresponde(texto, palavras) {
    const t = this.normalizar(texto);
    return palavras.every(p => t.includes(p));
  },

  // Quem começa pela pesquisa vem primeiro; depois a ordem alfabética (estável e previsível).
  _ordenar(itens, textoNorm) {
    const prim = itens.map(it => ({ it, n: this.normalizar(it.rotulo), i: itens.indexOf(it) }));
    prim.sort((a, b) => (b.n.startsWith(textoNorm) - a.n.startsWith(textoNorm)) || a.n.localeCompare(b.n, 'pt') || a.i - b.i);
    return prim.map(x => x.it);
  },

  // dados: { contas, contactos, oportunidades, destinos }. destinos = [{ aba, rotulo, grupo }].
  // Texto vazio: só os destinos (para a janela mostrar "Ir para" ao abrir).
  // Devolve [{ grupo: 'Contas', itens: [{ tipo, id, rotulo, sub }] }] sem grupos vazios.
  pesquisar(dados, texto, limites) {
    const lim = Object.assign({}, this.LIMITES, limites || {});
    const d = dados || {};
    const contas = d.contas || [], contactos = d.contactos || [], ops = d.oportunidades || [], destinos = d.destinos || [];
    const t = this.normalizar(texto);
    const palavras = t ? t.split(' ') : [];
    const nomeConta = new Map(contas.map(c => [c.id, c.nome || '']));
    const grupos = [];
    const juntar = (grupo, itens, max) => { if (itens.length) grupos.push({ grupo, itens: itens.slice(0, max) }); };

    if (palavras.length) {
      juntar('Contas', this._ordenar(contas
        .filter(c => this.corresponde([c.nome, c.numero_giaf, c.nif, c.setor, c.website].join(' '), palavras))
        .map(c => ({ tipo: 'conta', id: c.id, rotulo: c.nome || '—', sub: [c.setor, c.nif ? 'NIF ' + c.nif : ''].filter(Boolean).join(' · ') })), t), lim.contas);
      juntar('Contactos', this._ordenar(contactos
        .filter(c => this.corresponde([c.nome, c.email, c.cargo, c.telefone, nomeConta.get(c.conta_id)].join(' '), palavras))
        .map(c => ({ tipo: 'contacto', id: c.id, rotulo: c.nome || '—', sub: [nomeConta.get(c.conta_id), c.cargo].filter(Boolean).join(' · ') })), t), lim.contactos);
      juntar('Oportunidades', this._ordenar(ops
        .filter(o => this.corresponde([o.titulo, o.referencia, nomeConta.get(o.conta_id)].join(' '), palavras))
        .map(o => ({ tipo: 'oportunidade', id: o.id, rotulo: o.titulo || '—', sub: nomeConta.get(o.conta_id) || '' })), t), lim.oportunidades);
    }
    const dest = destinos
      .filter(x => !palavras.length || this.corresponde([x.rotulo, x.grupo].join(' '), palavras))
      .map(x => ({ tipo: 'destino', id: x.aba, rotulo: x.rotulo, sub: x.grupo || '' }));
    juntar('Ir para', palavras.length ? this._ordenar(dest, t) : dest, lim.destinos);
    return grupos;
  },

  // Lista plana (para navegar com as setas): [{...item, grupo}]
  achatar(grupos) { return grupos.flatMap(g => g.itens.map(it => Object.assign({ grupo: g.grupo }, it))); },
};
if (typeof module !== 'undefined') module.exports = PesquisaLogica;
