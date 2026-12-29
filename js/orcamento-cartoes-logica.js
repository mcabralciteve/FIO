// Orçamento novo, em cartões: que cartões tem cada tipo, por que ordem, e o que falta para guardar — regras puras (sem ecrã nem rede).
const OrcCartoesLogica = {
  TIPOS: [
    { id: 'servicos', nome: 'Serviços', texto: 'Horas de consultoria e formação, deslocações, consumíveis e produtos, por departamento.' },
    { id: 'academia', nome: 'Academia', texto: 'Ações de formação, com o preço calculado a partir do custo.' },
    { id: 'id', nome: 'I&D', texto: 'Candidaturas: horas ao custo e taxa de financiamento.' }
  ],
  // Uma oportunidade de I&D só tem orçamentos de I&D; as outras, de Serviços ou da Academia.
  tiposDaOp(ehCandidatura) { return ehCandidatura ? ['id'] : ['servicos', 'academia']; },
  serve(tipo, ehCandidatura) { return !tipo || this.tiposDaOp(ehCandidatura).includes(tipo); },
  // seccao: a secção do orçamento que o cartão preenche.
  cartoes(tipo) {
    const inicio = [{ id: 'tipo', nome: 'Tipo', obrigatorio: true }, { id: 'proposta', nome: 'Proposta', obrigatorio: true }], fim = { id: 'outros', nome: 'Outros' };
    if (tipo === 'academia') return inicio.concat({ id: 'acao', nome: 'Ações de formação', obrigatorio: true, seccao: 'acao' }, fim);
    return inicio.concat({ id: 'areas', nome: 'Departamentos', obrigatorio: true },
      { id: 'consultoria', nome: 'Consultoria', seccao: 'consultoria' }, { id: 'formacao', nome: 'Formação', seccao: 'formacao' }, { id: 'deslocacao', nome: 'Deslocações', seccao: 'deslocacao' },
      { id: 'consumivel', nome: 'Consumíveis', seccao: 'consumivel' }, { id: 'produto', nome: 'Produtos', seccao: 'produto' }, fim);
  },
  vizinho(tipo, id, dir) {
    const l = this.cartoes(tipo), c = l[l.findIndex(x => x.id === id) + dir];
    return c ? c.id : '';
  },
  // O primeiro cartão por preencher, quando já se sabe o tipo e a proposta.
  primeiroDoConteudo(tipo) { return tipo === 'academia' ? 'acao' : 'areas'; },
  linhasDe(orc, seccao) { return ((orc && orc.areas) || []).reduce((s, a) => s + (a.linhas || []).filter(l => l.seccao === seccao).length, 0); },
  // As áreas (equipas) que ainda não estão no orçamento, por departamento: [{ id, nome, areas }], por ordem alfabética. Só saem
  // departamentos com áreas livres; as áreas sem departamento (ou de um que já não existe) ficam no fim, com o id '__sem'.
  areasPorDepartamento(equipas, departamentos, usadas) {
    const fora = new Set(usadas || []), porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt'), deps = departamentos || [];
    const livres = (equipas || []).filter(e => !fora.has(e.id)).sort(porNome);
    return deps.slice().sort(porNome).map(d => ({ id: d.id, nome: d.nome, areas: livres.filter(e => e.departamentoId === d.id) }))
      .concat({ id: '__sem', nome: 'Sem departamento', areas: livres.filter(e => !deps.some(d => d.id === e.departamentoId)) })
      .filter(g => g.areas.length);
  },
  // O que falta para se poder guardar: [{ cartao, texto }]. d: { tipo, contaId, opId, propostaId, orc }.
  faltas(d) {
    const f = [], junta = (cartao, texto) => f.push({ cartao, texto });
    if (!d.tipo) junta('tipo', 'Tipo de orçamento');
    if (!d.contaId) junta('proposta', 'Cliente');
    if (!d.opId) junta('proposta', 'Oportunidade');
    if (!d.propostaId) junta('proposta', 'Proposta');
    if (!d.propostaId || !d.tipo) return f;   // o conteúdo só existe depois de se saber de que proposta é
    if (d.tipo === 'academia') { if (!this.linhasDe(d.orc, 'acao')) junta('acao', 'Uma ação de formação'); }
    else if (!((d.orc && d.orc.areas) || []).length) junta('areas', 'Uma área');
    return f;
  }
};
if (typeof module !== 'undefined') module.exports = OrcCartoesLogica;
