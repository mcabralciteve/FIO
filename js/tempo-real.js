// Atualização automática: fica à escuta das mudanças na base de dados (Supabase Realtime) e, quando
// outra pessoa grava alguma coisa, recarrega os dados sozinho — o mesmo que carregar em "Atualizar".
// Só lê; nunca escreve. As regras (que tabelas, ecos, quando é seguro) estão em tempo-real-logica.js.
//
// Precisa de supabase/tempo_real.sql (junta as tabelas à publicação "supabase_realtime"). Sem ele não
// chega aviso nenhum e a app continua como antes: botão "Atualizar" e atualização ao voltar à aba.
const TempoReal = {
  canal: null,
  grupos: new Set(),          // grupos com mudanças por carregar ('estado' | 'crm')
  temporizador: null,
  ultimaEm: 0,                // ms da última atualização automática
  marcas: { estado: { pendentes: 0, fimEm: 0 }, crm: { pendentes: 0, fimEm: 0 } },
  _ponteiroEmBaixo: false,
  _ligadoPonteiro: false,

  iniciar() {
    if (this.canal || typeof supabaseClient === 'undefined' || !supabaseClient.channel) return;
    if (!this._ligadoPonteiro) {
      this._ligadoPonteiro = true;
      // Um arrasto no Gantt ou no quadro do CRM a meio não pode ser interrompido por um redesenho.
      document.addEventListener('pointerdown', () => { this._ponteiroEmBaixo = true; }, true);
      const largar = () => { this._ponteiroEmBaixo = false; };
      document.addEventListener('pointerup', largar, true);
      document.addEventListener('pointercancel', largar, true);
    }
    // Um só filtro para todo o esquema "public": só chegam avisos das tabelas que estão na publicação, e
    // uma tabela que ainda não exista numa instalação não estraga a subscrição. Filtra-se aqui pelo nome.
    this.canal = supabaseClient
      .channel('fio-mudancas')
      .on('postgres_changes', { event: '*', schema: 'public' }, p => this.aoMudar(p && p.table))
      .subscribe(estado => {
        if (estado === 'CHANNEL_ERROR' || estado === 'TIMED_OUT') console.warn('Tempo real indisponível (' + estado + ') — usa o botão Atualizar.');
      });
  },
  parar() {
    if (this.canal) { try { supabaseClient.removeChannel(this.canal); } catch (e) { /* já fechado */ } }
    this.canal = null;
    clearTimeout(this.temporizador);
    this.temporizador = null;
    this.grupos.clear();
    this.ultimaEm = 0;
    this.marcas = { estado: { pendentes: 0, fimEm: 0 }, crm: { pendentes: 0, fimEm: 0 } };
    this.mostrarNovidades(false);
  },

  // Gravações feitas por este browser: os avisos que provocam são ecos e não devem recarregar nada
  // (recarregar apagava o desfazer e a seleção a cada alteração da própria pessoa).
  inicioEscrita(grupo) { const m = this.marcas[grupo]; if (m) m.pendentes++; },
  fimEscrita(grupo) { const m = this.marcas[grupo]; if (m) { m.pendentes = Math.max(0, m.pendentes - 1); m.fimEm = Date.now(); } },

  aoMudar(tabela) {
    if (tabela === 'reportes') { Reportes.aoMudar(); return; }   // lê só a sua lista: não mexe no resto do ecrã
    const grupo = TempoRealLogica.grupoDaTabela(tabela);
    if (!grupo || !App.sessaoAtiva) return;
    if (TempoRealLogica.ehEco(this.marcas[grupo], Date.now())) return;
    // O CRM só se recarrega se já estiver em memória; senão lê-se da base quando se abrir.
    if (grupo === 'crm' && !Crm.carregado) return;
    this.grupos.add(grupo);
    this.agendar(TempoRealLogica.ESPERA_MS);
  },
  agendar(ms) {
    clearTimeout(this.temporizador);
    this.temporizador = setTimeout(() => this.tentar(), ms);
  },

  contexto() {
    const ativo = document.activeElement;
    const aEscrever = !!ativo && (ativo.isContentEditable || (/^(INPUT|TEXTAREA|SELECT)$/.test(ativo.tagName)
      && !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file'].includes((ativo.type || '').toLowerCase())));
    return {
      visivel: document.visibilityState === 'visible',
      modalAberto: !!document.querySelector('.modal-backdrop.aberto, #gestor-orcprev-painel'),
      aEscrever,
      ponteiroEmBaixo: this._ponteiroEmBaixo,
      pendentesSincronizacao: App._pendentesSincronizacao || 0,
      aAtualizar: !!App._atualizandoDaNuvem,
      porGuardar: typeof Reunioes !== 'undefined' && typeof Reunioes.sujo === 'function' && !!Reunioes.sujo()
    };
  },

  async tentar() {
    this.temporizador = null;
    if (!this.grupos.size || !App.sessaoAtiva) return;
    const motivo = TempoRealLogica.motivoParaEsperar(this.contexto());
    if (motivo === 'escondido') {
      // Ao voltar à aba, a app já recarrega tudo sozinha (visibilitychange em app.js).
      this.grupos.clear();
      this.mostrarNovidades(false);
      return;
    }
    if (motivo) { this.mostrarNovidades(true); this.agendar(TempoRealLogica.NOVA_TENTATIVA_MS); return; }
    const espera = TempoRealLogica.esperaPeloIntervalo(Date.now(), this.ultimaEm);
    if (espera > 0) { this.agendar(espera); return; }

    const grupos = new Set(this.grupos);
    this.grupos.clear();
    this.ultimaEm = Date.now();
    this.mostrarNovidades(false);
    this.mostrarAGirar(true);
    try {
      if (grupos.has('estado')) {
        await App.atualizarDaNuvem({ silencioso: true });   // também relê o CRM (se estiveres num separador dele)
      } else if (Crm.carregado) {
        await Crm.carregar(true);
        Crm.renderAtual();
      }
    } catch (err) {
      console.error(err);
    } finally {
      this.mostrarAGirar(false);
    }
  },

  // Indicadores no botão "Atualizar": a rodar enquanto recarrega; um ponto quando há mudanças à espera
  // (ex.: tens um formulário aberto — atualiza assim que o fechares).
  botao() { return document.getElementById('btnAtualizarDados'); },
  mostrarAGirar(sim) { const b = this.botao(); if (b) b.classList.toggle('a-atualizar', !!sim); },
  mostrarNovidades(sim) {
    const b = this.botao();
    if (!b) return;
    b.classList.toggle('tem-novidades', !!sim);
    if (sim) b.dataset.tituloOriginal = b.dataset.tituloOriginal || b.title;
    b.title = sim ? 'Há alterações de outras pessoas. A página atualiza-se sozinha assim que fechares o que tens aberto (ou carrega aqui).'
      : (b.dataset.tituloOriginal || b.title);
  }
};
