// Atualização automática em tempo real — regras puras (sem DOM, sem Supabase).
// O js/tempo-real.js recebe os avisos do Supabase Realtime ("a tabela X mudou") e usa isto para decidir
// o que recarregar, se o aviso é só o eco de uma gravação feita por este mesmo browser, e se é seguro
// recarregar já ou se tem de esperar (formulário aberto, a escrever num campo, gravação a decorrer…).
const TempoRealLogica = {
  // Tabelas que o Sync.carregarDeSupabase() lê para o estado principal (App.state). As tabelas-filhas de
  // um projeto (tarefas, tarefa_recursos, faturas, pontos de situação, next steps) não precisam de estar
  // aqui: cada gravação de um projeto escreve sempre também a linha em "projetos" (com atualizado_em).
  TABELAS_ESTADO: [
    'projetos', 'recursos', 'equipas', 'departamentos', 'tipos_trabalho', 'feriados', 'ausencias',
    'registos', 'reservas_viatura', 'historico_equipas', 'pessoas_substituicoes', 'configuracoes', 'tarefa_comentarios',
    'ausencias_pedidos', 'ferias_processos'
  ],
  // Tabelas que o Crm.carregar() lê (Crm.TABELAS, faturas das oportunidades e resumos dos orçamentos).
  TABELAS_CRM: [
    'crm_tipos_oportunidade', 'crm_etapas', 'crm_motivos_perda', 'crm_contas', 'crm_contactos', 'crm_oportunidades',
    'crm_propostas', 'crm_interacoes', 'crm_tarefas', 'crm_oportunidade_faturas', 'crm_orcamentos'
  ],
  // Espera depois do último aviso antes de recarregar: junta numa só leitura uma rajada de mudanças
  // (gravar um projeto mexe em várias linhas de uma vez).
  ESPERA_MS: 1500,
  // Depois de uma gravação feita aqui terminar, os avisos que chegam durante este tempo são tratados como eco dela.
  JANELA_ECO_MS: 4000,
  // Entre duas atualizações automáticas, pelo menos este intervalo (registos de horas de muita gente ao mesmo tempo).
  INTERVALO_MINIMO_MS: 10000,
  // Quando não é seguro atualizar já, volta a tentar ao fim de…
  NOVA_TENTATIVA_MS: 2000,

  grupoDaTabela(tabela) {
    if (this.TABELAS_ESTADO.includes(tabela)) return 'estado';
    if (this.TABELAS_CRM.includes(tabela)) return 'crm';
    return null;
  },
  // marca = { pendentes: nº de gravações deste browser ainda a decorrer, fimEm: ms da última que terminou }
  ehEco(marca, agora, janelaMs) {
    if (!marca) return false;
    if (marca.pendentes > 0) return true;
    const janela = janelaMs === undefined ? this.JANELA_ECO_MS : janelaMs;
    return !!marca.fimEm && agora - marca.fimEm < janela;
  },
  // ctx: { visivel, modalAberto, aEscrever, ponteiroEmBaixo, pendentesSincronizacao, aAtualizar, porGuardar }
  // Devolve null se pode atualizar já, ou o motivo pelo qual tem de esperar.
  motivoParaEsperar(ctx) {
    if (!ctx.visivel) return 'escondido';
    if (ctx.aAtualizar) return 'a-atualizar';
    if (ctx.pendentesSincronizacao > 0) return 'a-gravar';
    if (ctx.modalAberto) return 'janela-aberta';
    if (ctx.aEscrever) return 'a-escrever';
    if (ctx.ponteiroEmBaixo) return 'a-arrastar';
    if (ctx.porGuardar) return 'por-guardar';
    return null;
  },
  // Quanto falta esperar (ms) para respeitar o intervalo mínimo desde a última atualização automática.
  esperaPeloIntervalo(agora, ultimaEm, intervaloMs) {
    const intervalo = intervaloMs === undefined ? this.INTERVALO_MINIMO_MS : intervaloMs;
    if (!ultimaEm) return 0;
    return Math.max(0, ultimaEm + intervalo - agora);
  }
};

if (typeof module !== 'undefined') module.exports = TempoRealLogica;
