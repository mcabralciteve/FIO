// Perfis de orçamento (ex.: Consultor Sénior): regras puras, testadas em tests/orc-perfis-logica.test.js.
// Um perfil: { id, nome, senioridade, precoVenda, precoCusto, custoOculto, ordem, ativo }, com UM custo e UMA venda de referência (€/h).
// Vêm de crm_orc_perfis e, o custo, da tabela protegida crm_orc_perfis_custos (supabase/crm/crm_orc_perfis.sql).
const OrcPerfisLogica = {
  C() { return typeof CustosLogica !== 'undefined' ? CustosLogica : require('./custos-logica.js'); },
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
  // ---- O perfil manda nos valores das pessoas que o têm ----
  // Cada pessoa guarda uma CÓPIA do custo e da venda do seu perfil (recurso.precoCusto / precoVenda): é essa cópia que a Previsão,
  // os projetos, a Capacidade e os orçamentos leem. Um valor por preencher no perfil (0), ou a que não se tem acesso, não se copia:
  // a pessoa mantém o que tinha. Quem não tem perfil também.
  valoresPara(p, pessoa) {
    const x = pessoa || {}, ref = (v, seu) => (v > 0 ? v : this.n(seu));
    return { precoCusto: p && !p.custoOculto ? ref(p.precoCusto, x.precoCusto) : this.n(x.precoCusto), precoVenda: p ? ref(p.precoVenda, x.precoVenda) : this.n(x.precoVenda) };
  },
  pessoasDe(perfil, recursos) { return (recursos || []).filter(r => r.perfilOrcamentoId === perfil.id); },
  // Pessoas cuja cópia não é igual ao perfil (ex.: receberam-no antes desta regra, ou uma gravação falhou a meio).
  desalinhadas(perfis, recursos) {
    return (recursos || []).filter(r => {
      const p = r.perfilOrcamentoId && !r.custoOculto && (perfis || []).find(x => x.id === r.perfilOrcamentoId);
      if (!p) return false;
      const v = this.valoresPara(p, r);
      return v.precoCusto !== this.n(r.precoCusto) || v.precoVenda !== this.n(r.precoVenda);
    });
  },
  // Põe a cópia em dia. Altera os recursos dados e devolve quantos mudaram. "desde" ({ mes, sempreSeZero }): a partir de quando vale
  // o custo novo (ver CustosLogica.mudar); a venda não tem histórico, porque não entra em resultados passados.
  alinhar(perfis, recursos, desde) {
    const l = this.desalinhadas(perfis, recursos);
    l.forEach(r => this._copiar(perfis.find(p => p.id === r.perfilOrcamentoId), r, desde));
    return l.length;
  },
  _copiar(perfil, recurso, desde) {
    const v = this.valoresPara(perfil, recurso);
    this.C().mudar(recurso, v.precoCusto, desde);
    recurso.precoVenda = v.precoVenda;
  },
  // Dá (ou tira, com perfil null) o perfil a uma pessoa. Ao tirar, ficam os últimos valores.
  atribuir(recurso, perfil, desde) {
    recurso.perfilOrcamentoId = perfil ? perfil.id : null;
    if (perfil) this._copiar(perfil, recurso, desde);
  },
  linhaPerfil(p) { return { id: p.id, nome: p.nome, senioridade: p.senioridade, preco_venda: p.precoVenda, ordem: p.ordem, ativo: p.ativo }; },
  linhaCusto(p) { return { perfil_id: p.id, preco_custo: p.precoCusto }; }
};
if (typeof module !== 'undefined') module.exports = OrcPerfisLogica;
