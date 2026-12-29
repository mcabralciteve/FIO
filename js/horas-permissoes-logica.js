// Horas: quem pode ver e registar horas de quem. Regras puras (sem DOM nem rede), testadas em
// tests/horas-permissoes-logica.test.js. Os papéis somam-se:
//   • o próprio: todas as suas horas;
//   • team leader: todas as horas da sua equipa;
//   • diretor: todas as horas do seu departamento (também de quem está no departamento sem equipa);
//   • gestor de projeto: só as horas DOS PROJETOS QUE GERE (nunca férias, formação ou projetos alheios);
//   • administrador: tudo.
// Governa o que a app mostra e deixa gravar; não substitui regras na base de dados.
const HorasPermissoesLogica = {
  // "tutela": pessoas de quem se vê e regista tudo. "liderados": o mesmo, sem contar com o próprio (a não ser que
  // pertença à equipa que lidera). "geridos": projetos que se gere. "elementos": projeto gerido → pessoas nas suas tarefas.
  ambito(estado, { meuRecursoId, admin }, pessoasLogica) {
    const liderados = new Set(), tutela = new Set(), geridos = new Set(), elementos = new Map();
    if (meuRecursoId) {
      const equipas = new Set((estado.equipas || []).filter(e => e.liderId === meuRecursoId).map(e => e.id));
      const deps = new Set((estado.departamentos || []).filter(d => d.diretorId === meuRecursoId).map(d => d.id));
      (estado.recursos || []).forEach(r => {
        if (equipas.has(r.equipaId) || pessoasLogica.departamentosDaPessoa(r, estado).some(d => deps.has(d))) liderados.add(r.id);
      });
      liderados.forEach(id => tutela.add(id));
      tutela.add(meuRecursoId);
      Object.values(estado.projetos || {}).forEach(p => {
        if (!pessoasLogica.ehGestorDoProjeto(p, meuRecursoId)) return;
        geridos.add(p.id);
        elementos.set(p.id, new Set((p.tarefas || []).flatMap(t => t.recursoIds || [])));
      });
    }
    return { admin: !!admin, liderados, tutela, geridos, elementos };
  },
  // Pessoas que se podem escolher: as da tutela e os elementos dos projetos geridos.
  pessoas(ambito, recursos) {
    if (ambito.admin) return recursos;
    const ids = new Set(ambito.tutela);
    ambito.elementos.forEach(s => s.forEach(id => ids.add(id)));
    return recursos.filter(r => ids.has(r.id));
  },
  // Vê (e regista) tudo desta pessoa, incluindo horas sem projeto?
  tudoDe(ambito, recursoId) { return ambito.admin || (!!recursoId && ambito.tutela.has(recursoId)); },
  // Pode ver um registo desta pessoa neste projeto (projetoId vazio = horas sem projeto)?
  podeVer(ambito, recursoId, projetoId) {
    return this.tudoDe(ambito, recursoId) || (!!projetoId && ambito.geridos.has(projetoId));
  },
  // Pode registar horas desta pessoa neste projeto? O gestor só para quem está nas tarefas do projeto.
  podeRegistar(ambito, recursoId, projetoId) {
    if (this.tudoDe(ambito, recursoId)) return true;
    return !!projetoId && !!recursoId && ambito.elementos.has(projetoId) && ambito.elementos.get(projetoId).has(recursoId);
  }
};
if (typeof module !== 'undefined') module.exports = HorasPermissoesLogica;
