// Pesquisa global (Ctrl/⌘ K) e botão "Criar" da barra de topo. A lógica vive em pesquisa-logica.js (testada);
// aqui só há interface. Regra de segurança: nunca carrega o CRM em segundo plano (o carregamento pode
// reconciliar valores de oportunidades) — só pesquisa contas/contactos/oportunidades se já estiver carregado.
const Paleta = {
  el: null, aberta: false, itens: [], ativo: 0, retorno: null,

  ico(n, t) { return (typeof Icones !== 'undefined') ? Icones.svg(n, t || 16) : ''; },

  // ---------- Destinos (separadores visíveis para a pessoa) ----------
  destinos() {
    const vistos = new Set(), lista = [];
    const nomeGrupo = g => { const b = document.querySelector('.grupo-btn[data-grupo="' + g + '"]'); return b ? (b.getAttribute('title') || b.textContent.trim()) : ''; };
    const visivel = el => el && el.style.display !== 'none';
    document.querySelectorAll('.tab-btn[data-tab]').forEach(b => {
      const aba = b.dataset.tab;
      if (vistos.has(aba) || !visivel(b)) return;
      const grupo = App.gruposAbas ? App.gruposAbas[aba] : '';
      const gb = grupo ? document.querySelector('.grupo-btn[data-grupo="' + grupo + '"]') : null;
      if (gb && !visivel(gb)) return;
      vistos.add(aba);
      lista.push({ aba, rotulo: b.textContent.trim(), grupo: nomeGrupo(grupo) });
    });
    return lista;
  },

  crmPronto() { return typeof Crm !== 'undefined' && Crm.carregado && Crm.podeVer(); },
  crmPossivel() { return typeof Crm !== 'undefined' && Crm.podeVer(); },

  grupos(texto) {
    const crm = this.crmPronto() ? Crm.d : {};
    const grupos = PesquisaLogica.pesquisar({ contas: crm.contas, contactos: crm.contactos, oportunidades: crm.oportunidades, destinos: this.destinos() }, texto);
    const t = PesquisaLogica.normalizar(texto);
    // CRM ainda por carregar: oferece o caminho normal (abrir o Comercial) em vez de o carregar às escondidas.
    if (t && !this.crmPronto() && this.crmPossivel()) grupos.unshift({ grupo: 'Comercial', itens: [{ tipo: 'abrir-crm', id: 'crmContas', rotulo: 'Abrir o Comercial para pesquisar contas, contactos e oportunidades', sub: '' }] });
    // Ações rápidas (só com a janela vazia)
    if (!t && this.crmPronto() && Crm.podeEditar()) grupos.unshift({ grupo: 'Criar', itens: [
      { tipo: 'criar', id: 'conta', rotulo: 'Nova conta', sub: '' }, { tipo: 'criar', id: 'contacto', rotulo: 'Novo contacto', sub: '' }, { tipo: 'criar', id: 'oportunidade', rotulo: 'Registo de oportunidade', sub: '' }] });
    return grupos;
  },

  // ---------- Janela ----------
  criarJanela() {
    const d = document.createElement('div');
    d.className = 'paleta-fundo'; d.hidden = true;
    d.innerHTML = '<div class="paleta" role="dialog" aria-modal="true" aria-label="Pesquisa global">' +
      '<div class="paleta-campo">' + this.ico('search', 18) +
      '<input type="text" id="paletaInput" role="combobox" aria-expanded="true" aria-controls="paletaLista" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="Pesquisar contas, contactos, oportunidades ou ir para…">' +
      '<kbd>Esc</kbd></div><div class="paleta-lista" id="paletaLista" role="listbox"></div>' +
      '<div class="paleta-rodape"><span><kbd>↑</kbd><kbd>↓</kbd> navegar</span><span><kbd>↵</kbd> abrir</span><span><kbd>Esc</kbd> fechar</span></div></div>';
    document.body.appendChild(d);
    d.addEventListener('mousedown', e => { if (e.target === d) this.fechar(); });
    const inp = d.querySelector('#paletaInput');
    inp.addEventListener('input', () => this.desenhar(inp.value));
    inp.addEventListener('keydown', e => this.tecla(e));
    d.querySelector('#paletaLista').addEventListener('click', e => { const li = e.target.closest('[data-i]'); if (li) this.executar(this.itens[+li.dataset.i]); });
    d.querySelector('#paletaLista').addEventListener('mousemove', e => { const li = e.target.closest('[data-i]'); if (li && +li.dataset.i !== this.ativo) this.marcar(+li.dataset.i, false); });
    this.el = d;
  },

  abrir() {
    if (typeof App === 'undefined' || !App.sessaoAtiva) return;
    if (!this.el) this.criarJanela();
    this.retorno = document.activeElement;
    this.el.hidden = false; this.aberta = true;
    const inp = this.el.querySelector('#paletaInput');
    inp.value = ''; this.desenhar(''); inp.focus();
  },
  fechar() {
    if (!this.aberta) return;
    this.el.hidden = true; this.aberta = false;
    if (this.retorno && this.retorno.focus) try { this.retorno.focus(); } catch (e) {}
  },

  desenhar(texto) {
    const grupos = this.grupos(texto);
    this.itens = PesquisaLogica.achatar(grupos);
    const lista = this.el.querySelector('#paletaLista');
    if (!this.itens.length) { lista.innerHTML = '<p class="paleta-vazio">Nada encontrado para "' + escapeHtml(texto) + '".</p>'; this.ativo = 0; return; }
    const icone = { conta: 'building', contacto: 'user', oportunidade: 'target', destino: 'chevron-down', criar: 'plus-circle', 'abrir-crm': 'building' };
    let i = 0, html = '';
    grupos.forEach(g => {
      html += '<div class="paleta-grupo" role="presentation">' + escapeHtml(g.grupo) + '</div>';
      g.itens.forEach(it => {
        html += '<div class="paleta-item" role="option" id="paleta-o' + i + '" data-i="' + i + '">' + this.ico(icone[it.tipo] || 'search', 16) +
          '<span class="paleta-txt"><b>' + escapeHtml(it.rotulo) + '</b>' + (it.sub ? '<small>' + escapeHtml(it.sub) + '</small>' : '') + '</span></div>';
        i++;
      });
    });
    lista.innerHTML = html;
    this.marcar(0, true);
  },

  marcar(i, rolar) {
    this.ativo = i;
    const inp = this.el.querySelector('#paletaInput');
    this.el.querySelectorAll('.paleta-item').forEach(li => { const on = +li.dataset.i === i; li.classList.toggle('ativo', on); li.setAttribute('aria-selected', on ? 'true' : 'false'); if (on && rolar) li.scrollIntoView({ block: 'nearest' }); });
    inp.setAttribute('aria-activedescendant', 'paleta-o' + i);
  },

  tecla(e) {
    const n = this.itens.length;
    if (e.key === 'ArrowDown') { e.preventDefault(); if (n) this.marcar((this.ativo + 1) % n, true); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (n) this.marcar((this.ativo - 1 + n) % n, true); }
    else if (e.key === 'Enter') { e.preventDefault(); if (n) this.executar(this.itens[this.ativo]); }
    else if (e.key === 'Escape') { e.preventDefault(); this.fechar(); }
    else if (e.key === 'Tab') { e.preventDefault(); }   // o foco fica preso na janela
  },

  async executar(it) {
    if (!it) return;
    this.fechar();
    try {
      if (it.tipo === 'destino' || it.tipo === 'abrir-crm') { App.limparRetornos(); App.irParaAba(it.id); }
      else if (it.tipo === 'conta') { App.limparRetornos(); App.irParaAba('crmContas'); Crm.abrirConta(it.id); }
      else if (it.tipo === 'contacto') { App.limparRetornos(); App.irParaAba('crmContactos'); Crm.abrirContacto(it.id); }
      else if (it.tipo === 'oportunidade') { App.limparRetornos(); App.irParaAba('crmOportunidades'); Crm.abrirOportunidade(it.id); }
      else if (it.tipo === 'criar') await this.criar(it.id);
    } catch (e) { if (App.toast) App.toast('Não foi possível abrir: ' + (e.message || e)); }
  },

  // ---------- Criar ----------
  async criar(que) {
    if (!this.crmPossivel() || !Crm.podeEditar()) { App.toast('Não tens permissão para criar no Comercial.'); return; }
    const aba = { conta: 'crmContas', contacto: 'crmContactos', oportunidade: 'crmOportunidades' }[que];
    App.limparRetornos(); App.irParaAba(aba);
    if (!Crm.carregado) await Crm.carregar();   // caminho normal do separador (o mesmo que a pessoa faria à mão)
    if (que === 'conta') Crm.abrirConta(null);
    else if (que === 'contacto') Crm.abrirContacto(null, null);
    else Crm.abrirOportunidade(null, null);
  },

  alternarMenuCriar(forcar) {
    const m = document.getElementById('criarMenu'), b = document.getElementById('btnCriar');
    if (!m || !b) return;
    const abrir = forcar === undefined ? m.hidden : forcar;
    m.hidden = !abrir; b.setAttribute('aria-expanded', abrir ? 'true' : 'false');
  },

  // O botão Criar só aparece a quem pode ver o Comercial (o grupo Comercial está visível no menu).
  atualizarCriar() {
    const w = document.getElementById('criarWrap'), g = document.getElementById('grupoBtnComercial');
    if (!w || !g) return;
    w.hidden = (g.style.display === 'none') || !this.crmPossivel() || !Crm.podeEditar();
  },

  iniciar() {
    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        if (typeof App === 'undefined' || !App.sessaoAtiva) return;
        e.preventDefault(); this.aberta ? this.fechar() : this.abrir();
      } else if (e.key === 'Escape') this.alternarMenuCriar(false);
    });
    const campo = document.getElementById('btnPesquisaGlobal');
    if (campo) campo.addEventListener('click', () => this.abrir());
    const bc = document.getElementById('btnCriar');
    if (bc) {
      bc.addEventListener('click', e => { e.stopPropagation(); this.alternarMenuCriar(); });
      document.getElementById('criarMenu').addEventListener('click', e => { const b = e.target.closest('[data-criar]'); if (b) { this.alternarMenuCriar(false); this.criar(b.dataset.criar); } });
      document.addEventListener('click', e => { if (!e.target.closest('#criarWrap')) this.alternarMenuCriar(false); });
    }
    const g = document.getElementById('grupoBtnComercial');
    if (g && typeof MutationObserver !== 'undefined') new MutationObserver(() => this.atualizarCriar()).observe(g, { attributes: true, attributeFilter: ['style'] });
    this.atualizarCriar();
  },
};
if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', () => Paleta.iniciar());
if (typeof module !== 'undefined') module.exports = Paleta;
