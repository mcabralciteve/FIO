// Tipos de trabalho com projeto no registo de horas: "Projetos I&D" e "Serviços de Consultoria".
// Não são linhas de tipos_trabalho nem se gravam no registo (tipoTrabalhoId fica null): o tipo vem sempre do campo "Tipo de projeto"
// do projeto. Por isso, reclassificar um projeto reclassifica também as horas que ele já tinha.
// Regras puras (sem DOM nem rede), testadas em tests/registo-tipos-logica.test.js.
const RegistoTiposLogica = {
  TIPOS_PROJETO: [
    { id: null, chave: 'proj:id', codigo: 'id', nome: 'Projetos I&D', cor: '#0d9488', requerProjeto: true, ativo: true, criaAusencia: false, comercial: false },
    { id: null, chave: 'proj:servicos', codigo: 'servicos', nome: 'Serviços de Consultoria', cor: '#2563eb', requerProjeto: true, ativo: true, criaAusencia: false, comercial: false }
  ],
  // O tipo das horas de um projeto, ou null se o projeto não existir ou não estiver classificado.
  doProjeto(projeto) { return this.TIPOS_PROJETO.find(t => projeto && t.codigo === projeto.tipoProjeto) || null; },
  // Valor de um tipo num <select> ou num filtro.
  chave(tipo) { return (tipo && (tipo.id || tipo.chave)) || ''; },
  porChave(chave) { return this.TIPOS_PROJETO.find(t => t.chave === chave) || null; },
  // Projetos a oferecer num tipo. O tipo genérico (sem codigo, só em registos antigos cujo projeto não se encontra) oferece todos.
  projetosDoTipo(projetos, tipo) { return (projetos || []).filter(p => !tipo || !tipo.codigo || p.tipoProjeto === tipo.codigo); },
  // Tipo com que abre um registo novo: o do projeto pedido; senão o primeiro em que a pessoa tem projetos; senão o primeiro.
  tipoInicial(projetos, projetoPedido) {
    return this.doProjeto(projetoPedido) || this.TIPOS_PROJETO.find(t => this.projetosDoTipo(projetos, t).length) || this.TIPOS_PROJETO[0];
  },
  // Um projeto tem de ter tipo: devolve o código, ou '' se não for válido.
  tipoValido(codigo) { return this.TIPOS_PROJETO.some(t => t.codigo === codigo) ? codigo : ''; }
};
if (typeof module !== 'undefined') module.exports = RegistoTiposLogica;
