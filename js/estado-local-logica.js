// Cópia dos dados da app no browser (localStorage, chave "gp_state_v2"). Vem do tempo em que a app trabalhava sem login.
// Com sessão, os dados vêm sempre do Supabase (Sync.carregarDeSupabase): guardar aqui uma cópia só deixava custos, horas e
// clientes no computador depois de sair — mau em computadores partilhados. Por isso:
//   • com sessão não se guarda nada;
//   • ao sair apaga-se a cópia;
//   • ao entrar apagam-se cópias antigas, exceto no caso da migração (dados locais por subir e nuvem vazia — botão
//     "Carregar dados locais para a nuvem", ver App.atualizarBotaoMigracao).
// Sem DOM: recebe o armazenamento (localStorage) por parâmetro. Testado em tests/estado-local-logica.test.js.
const EstadoLocal = {
  CHAVE: 'gp_state_v2',

  // Devolve true se guardou.
  guardar(armazenamento, texto, comSessao) {
    if (comSessao || !armazenamento) return false;
    armazenamento.setItem(this.CHAVE, texto);
    return true;
  },

  limpar(armazenamento) {
    if (armazenamento) armazenamento.removeItem(this.CHAVE);
  },

  // estadoLocal: o que estava no browser antes do login (App._estadoLocalPreLogin); estadoNuvem: o que veio do Supabase.
  deveLimparAoEntrar(estadoLocal, estadoNuvem) {
    const temDados = e => !!e && ((e.recursos || []).length > 0 || Object.keys(e.projetos || {}).length > 0);
    const migracaoPendente = temDados(estadoLocal) && !temDados(estadoNuvem);
    return !migracaoPendente;
  },
};

if (typeof module !== 'undefined') module.exports = EstadoLocal;
