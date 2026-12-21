// Observatório I&D: módulo próprio (menu "Observatório I&D") com os Interesses de I&D e as Calls de financiamento.
// Escondido por omissão: só o Administrador o vê; os restantes recebem o nível (Só ver / Editar / Gerir) em Configurações → Pessoas →
// Acessos por módulo. A base de dados aplica o mesmo (supabase/crm/observatorio.sql); aqui só se decide o que aparece no ecrã.
// Quem tem o Observatório mas não o Comercial trabalha normalmente com interesses e calls: só não vê as contas nem as oportunidades do
// CRM (a empresa de um interesse aparece pelo nome, e criar uma oportunidade a partir de uma call fica para quem edita o CRM).
const Observatorio = {
  L: ObservatorioLogica,
  nivel() { return App.souAdmin() ? 'gerir' : App.meuNivelModulo('observatorio'); },
  perm() { return this.L.permissoes(this.nivel()); },
  podeVer() { return this.perm().ver; },
  podeEditar() { return this.perm().editar; },
  podeGerir() { return this.perm().gerir; },
  ABAS: { obsInteresses: 'obsInteressesCorpo', obsCalls: 'obsCallsCorpo' },

  // Chamado por App.irParaAba para os dois separadores. Quem tem o CRM carrega-o primeiro (nomes das contas, oportunidades das calls).
  async aoAbrirAba(aba) {
    const el = document.getElementById(this.ABAS[aba]);
    if (!el) return;
    if (Crm.podeVer() && !Crm.carregado) {
      el.innerHTML = '<p class="hint" style="padding:12px 0;">A carregar…</p>';
      try { await Crm.carregar(); } catch (e) { console.error(e); /* sem CRM: os interesses e as calls funcionam na mesma */ }
    }
    this.render(aba);
  },
  render(aba) { if (aba === 'obsCalls') Calls.renderAba(); else if (aba === 'obsInteresses') Interesses.renderAba(); },
  // "Atualizar dados": relê o que o separador aberto mostra.
  async recarregar() {
    if (!this.ABAS[App.abaAtiva]) return;
    try {
      if (Interesses.carregado) await Interesses.carregar(true);
      if (Calls.carregado) await Calls.carregar(true);
    } catch (e) { console.error(e); }
    this.render(App.abaAtiva);
  },
  // Configurações → Observatório I&D (só quem tem Gerir): os temas de I&D.
  aoAbrirConfig() { Interesses.renderTemas(document.getElementById('obsTemas')); }
};
if (typeof module !== 'undefined') module.exports = Observatorio;
