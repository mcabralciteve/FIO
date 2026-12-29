// Perfis de orçamento (ex.: Consultor Sénior): regras puras, testadas em tests/orc-perfis-logica.test.js.
// Um perfil: { id, nome, senioridade, precoVenda, precoCusto, custoOculto, ordem, ativo }, com UM custo e UMA venda de referência (€/h).
// Vêm de crm_orc_perfis e, o custo, da tabela protegida crm_orc_perfis_custos (supabase/crm/crm_orc_perfis.sql).
const OrcPerfisLogica = {
  n(v) { const x = Number(v); return Number.isFinite(x) ? x : 0; },
  _norm(s) { return String(s || '').replace(/\s+/g, ' ').trim(); },

  // Perfil sem linha de custo visível = não tens acesso ao custo (nunca «0»).
  normalizar(perfis, custos) {
    const c = new Map((custos || []).map(x => [x.perfil_id, this.n(x.preco_custo)]));
    return this.ordenar((perfis || []).map(p => ({
      id: p.id, nome: p.nome || '', senioridade: p.senioridade || '', precoVenda: this.n(p.preco_venda),
      precoCusto: c.has(p.id) ? c.get(p.id) : 0, custoOculto: !c.has(p.id), ordem: this.n(p.ordem), ativo: p.ativo !== false
    })));
  },
  rotulo(p) { return [this._norm(p.nome), this._norm(p.senioridade)].filter(Boolean).join(' '); },
  // As senioridades do mesmo perfil ficam juntas, mesmo que uma tenha sido criada muito depois.
  ordenar(perfis) {
    const chave = p => this._norm(p.nome).toLowerCase(), grupo = new Map();
    perfis.forEach(p => { const k = chave(p); grupo.set(k, Math.min(p.ordem, grupo.has(k) ? grupo.get(k) : Infinity)); });
    return perfis.slice().sort((a, b) => grupo.get(chave(a)) - grupo.get(chave(b)) || chave(a).localeCompare(chave(b), 'pt') || a.ordem - b.ordem || this.rotulo(a).localeCompare(this.rotulo(b), 'pt'));
  },
  // Os que se podem escolher numa linha: os ativos, mais o que a linha já tem (mesmo desativado).
  escolhiveis(perfis, atualId) { return (perfis || []).filter(p => p.ativo || p.id === atualId); },
  margemPct(p) { return p.custoOculto || !(p.precoVenda > 0) ? null : (p.precoVenda - p.precoCusto) / p.precoVenda; },
  novo(perfis, id) {
    const nomes = new Set((perfis || []).map(p => this.rotulo(p).toLowerCase()));
    let nome = 'Novo perfil';
    for (let i = 2; nomes.has(nome.toLowerCase()); i++) nome = `Novo perfil ${i}`;
    return { id, nome, senioridade: '', precoVenda: 0, precoCusto: 0, custoOculto: false, ordem: (perfis || []).reduce((m, p) => Math.max(m, p.ordem), 0) + 1, ativo: true };
  },
  // Aplica uma alteração de um campo. Devolve { perfil } (cópia) ou { erro }.
  alterar(perfis, id, campo, valor) {
    const atual = (perfis || []).find(p => p.id === id);
    if (!atual) return { erro: 'Este perfil já não existe.' };
    const p = Object.assign({}, atual);
    if (campo === 'nome' || campo === 'senioridade') {
      p[campo] = this._norm(valor);
      if (!p.nome) return { erro: 'O perfil precisa de um nome.' };
      const igual = x => this._norm(x.nome).toLowerCase() === p.nome.toLowerCase() && this._norm(x.senioridade).toLowerCase() === this._norm(p.senioridade).toLowerCase();
      if (perfis.some(x => x.id !== id && igual(x))) return { erro: `Já existe o perfil "${this.rotulo(p)}".` };
    } else if (campo === 'precoVenda' || campo === 'precoCusto') {
      const v = String(valor).trim() === '' ? 0 : Number(String(valor).replace(',', '.'));
      if (!Number.isFinite(v) || v < 0) return { erro: 'O valor por hora tem de ser um número igual ou superior a zero.' };
      p[campo] = v;
    } else if (campo === 'ativo') p.ativo = !!valor;
    else return { erro: 'Campo desconhecido.' };
    return { perfil: p };
  },
  // Uma pessoa com este perfil: os valores de referência só preenchem o que ela ainda não tem (0 ou vazio), nunca o que já
  // tem. Devolve { precoCusto, precoVenda }, cada um com o valor a pôr ou null. Sem acesso ao custo do perfil, não o sugere.
  sugerirPessoa(p, pessoa) {
    const d = this.diferencas(p, pessoa), x = pessoa || {};
    return { precoCusto: this.n(x.precoCusto) > 0 ? null : d.precoCusto, precoVenda: this.n(x.precoVenda) > 0 ? null : d.precoVenda };
  },
  // Os valores de referência diferentes dos da pessoa (null = igual, por preencher no perfil ou sem acesso).
  diferencas(p, pessoa) {
    const x = pessoa || {}, dif = (ref, seu) => (ref > 0 && ref !== this.n(seu) ? ref : null);
    return { precoCusto: p && !p.custoOculto ? dif(p.precoCusto, x.precoCusto) : null, precoVenda: p ? dif(p.precoVenda, x.precoVenda) : null };
  },
  linhaPerfil(p) { return { id: p.id, nome: p.nome, senioridade: p.senioridade, preco_venda: p.precoVenda, ordem: p.ordem, ativo: p.ativo }; },
  linhaCusto(p) { return { perfil_id: p.id, preco_custo: p.precoCusto }; }
};
if (typeof module !== 'undefined') module.exports = OrcPerfisLogica;
