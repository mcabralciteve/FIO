// Alocações: o que cada dia de uma pessoa mostra (horas, estado, texto, projetos). Regras puras (sem DOM nem rede), testadas em
// tests/alocacoes-logica.test.js. As horas de cada tarefa e a classe do dia vêm do motor da Capacidade (js/capacidade.js).
//  - dias passados: o que foi registado, sem avaliar a ocupação;
//  - de hoje para a frente: o previsto, com a cor da ocupação e as horas livres ou a mais;
//  - o vermelho é a regra da Capacidade (o trabalho não cabe até aos prazos); passar das horas de um dia, só por si, não chega.
const AlocacoesLogica = {
  h(n) {
    if (n > 0 && n < 0.05) return '<0,1';
    return (Math.round(n * 10) / 10).toLocaleString('pt-PT', { maximumFractionDigits: 1 });
  },
  // itens: [{ projetoId, projeto, cliente, tarefa, horas, ... }] → um grupo por projeto, o de mais horas primeiro.
  porProjeto(itens) {
    const grupos = new Map();
    itens.forEach(x => {
      const g = grupos.get(x.projetoId) || { projetoId: x.projetoId, projeto: x.projeto, cliente: x.cliente || '', horas: 0, tarefas: [] };
      g.horas += x.horas; g.tarefas.push(x); grupos.set(x.projetoId, g);
    });
    const lista = [...grupos.values()];
    lista.forEach(g => g.tarefas.sort((a, b) => b.horas - a.horas));
    return lista.sort((a, b) => b.horas - a.horas || a.projeto.localeCompare(b.projeto, 'pt'));
  },
  // motivo: porque é que a pessoa não está disponível nesse dia ('' se estiver); capacidade: horas que tem para projetos;
  // classe: função que dá a classe da Capacidade para estas horas (só se chama de hoje para a frente).
  dia({ iso, hojeISO, motivo, capacidade, itens, classe }) {
    const horas = itens.reduce((s, x) => s + x.horas, 0), projetos = this.porProjeto(itens), base = { iso, horas, projetos, capacidade, motivo: motivo || '', livres: 0, aMais: 0 };
    if (iso < hojeISO) return Object.assign(base, { estado: horas ? 'passado' : motivo ? 'parado' : 'passado', passado: true, texto: [motivo, horas ? 'Registadas' : ''].filter(Boolean).join(' · ') });
    if (!(capacidade > 0)) {
      const porque = motivo || 'Ocupado com outras atividades';
      return Object.assign(base, horas ? { estado: 'conflito', aMais: horas, texto: `${porque}, com trabalho previsto` } : { estado: 'parado', texto: porque });
    }
    const dif = capacidade - horas, estado = classe(horas);
    const livres = dif >= 0.05 ? dif : 0, aMais = dif <= -0.05 ? -dif : 0;
    const texto = !horas ? 'Sem alocação'
      : aMais ? `${this.h(aMais)} h a mais${estado === 'critico' ? '' : ', cabe noutros dias'}`
      : estado === 'critico' ? 'Não cabe até ao prazo'
      : livres ? `${this.h(livres)} h livres` : 'Dia cheio';
    return Object.assign(base, { estado, livres, aMais, texto });
  },
  // Horas livres por dia, somadas às pessoas dadas; null nos dias passados e nos dias em que ninguém trabalha.
  livresPorDia(linhas, isos, hojeISO) {
    return isos.map((iso, i) => {
      const dias = linhas.map(l => l.dias[i]);
      return iso < hojeISO || !dias.some(d => d.capacidade > 0) ? null : dias.reduce((s, d) => s + d.livres, 0);
    });
  },
  // Quem abrir na vista de uma pessoa: a última vista, depois eu, depois a primeira da lista.
  pessoaAAbrir(ids, ultima, eu) { return [ultima, eu].find(id => id && ids.includes(id)) || ids[0] || ''; }
};
if (typeof module !== 'undefined') module.exports = AlocacoesLogica;
