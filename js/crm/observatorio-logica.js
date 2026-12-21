// Observatório I&D (módulo próprio): o que cada nível permite. Lógica pura, sem ecrã nem rede (testada em tests/crm/observatorio-logica.test.js).
//   Sem acesso — o módulo não aparece e a base de dados não devolve interesses nem calls.
//   Ver        — consulta interesses e calls; não cria, não altera, não apaga.
//   Editar     — regista e altera interesses e calls (incluindo os de outras pessoas) e apaga.
//   Gerir      — o que o Editar faz + configura os temas de I&D (Configurações → Observatório I&D).
// O Administrador tem sempre Gerir. As mesmas regras estão na base de dados (supabase/crm/observatorio.sql).
const ObservatorioLogica = {
  NIVEIS: ['nao', 'ver', 'editar', 'gerir'],
  permissoes(nivel) {
    const k = this.NIVEIS.indexOf(nivel);
    return { ver: k >= 1, editar: k >= 2, gerir: k >= 3 };
  }
};
if (typeof module !== 'undefined') module.exports = ObservatorioLogica;
