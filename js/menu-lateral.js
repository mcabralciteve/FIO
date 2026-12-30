// Menu lateral (grupos de navegação): recolher/expandir no ecrã largo, gaveta no ecrã estreito.
// Só mexe em classes do <body> e no localStorage — a navegação em si (qual grupo/separador está
// ativo) continua a ser do App (irParaAba / irParaGrupo).
const MenuLateral = {
  CHAVE: 'fio-menu-recolhido',
  CHAVE_LARGURA: 'fio-menu-largura',
  MOBILE: '(max-width:900px)',
  LARG_MIN: 180,
  LARG_MAX: 420,
  LARG_PADRAO: 248,

  lerRecolhido() {
    try { return localStorage.getItem(this.CHAVE) === '1'; } catch (e) { return false; }
  },
  gravarRecolhido(v) {
    try { localStorage.setItem(this.CHAVE, v ? '1' : '0'); } catch (e) { /* sem armazenamento: só não persiste */ }
  },
  ehMobile() { return window.matchMedia(this.MOBILE).matches; },

  aplicarRecolhido(v) {
    document.body.classList.toggle('menu-recolhido', v);
    const b = document.getElementById('btnRecolherMenu');
    if (b) {
      b.setAttribute('aria-label', v ? 'Expandir menu lateral' : 'Recolher menu lateral');
      b.title = v ? 'Expandir menu lateral' : 'Recolher menu lateral';
      b.setAttribute('aria-expanded', v ? 'false' : 'true');
    }
  },
  abrirGaveta(v) {
    document.body.classList.toggle('menu-aberto', v);
    const b = document.getElementById('btnMenuLateral');
    if (b) b.setAttribute('aria-expanded', v ? 'true' : 'false');
  },

  limitarLargura(px) { return Math.max(this.LARG_MIN, Math.min(this.LARG_MAX, Math.round(px))); },
  lerLargura() {
    try { const n = parseInt(localStorage.getItem(this.CHAVE_LARGURA), 10); return isFinite(n) ? this.limitarLargura(n) : this.LARG_PADRAO; } catch (e) { return this.LARG_PADRAO; }
  },
  aplicarLargura(px, gravar) {
    const v = this.limitarLargura(px);
    document.documentElement.style.setProperty('--menu-w', v + 'px');
    const r = document.getElementById('menuResizer');
    if (r) r.setAttribute('aria-valuenow', String(v));
    if (gravar) { try { localStorage.setItem(this.CHAVE_LARGURA, String(v)); } catch (e) { /* só não persiste */ } }
    return v;
  },
  iniciarRedimensionar() {
    const r = document.getElementById('menuResizer');
    if (!r) return;
    r.setAttribute('aria-valuemin', String(this.LARG_MIN));
    r.setAttribute('aria-valuemax', String(this.LARG_MAX));
    this.aplicarLargura(this.lerLargura(), false);
    r.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      r.setPointerCapture(ev.pointerId);
      document.body.classList.add('menu-redimensionar');
      const mover = (e) => this.aplicarLargura(e.clientX, false);
      const largar = (e) => {
        r.removeEventListener('pointermove', mover);
        r.removeEventListener('pointerup', largar);
        r.removeEventListener('pointercancel', largar);
        document.body.classList.remove('menu-redimensionar');
        this.aplicarLargura(e.clientX, true);
      };
      r.addEventListener('pointermove', mover);
      r.addEventListener('pointerup', largar);
      r.addEventListener('pointercancel', largar);
    });
    r.addEventListener('dblclick', () => this.aplicarLargura(this.LARG_PADRAO, true));
    r.addEventListener('keydown', (ev) => {
      const atual = parseInt(r.getAttribute('aria-valuenow'), 10) || this.LARG_PADRAO;
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); this.aplicarLargura(atual - 16, true); }
      else if (ev.key === 'ArrowRight') { ev.preventDefault(); this.aplicarLargura(atual + 16, true); }
    });
  },

  // ---------- Sub-itens: os separadores do grupo ativo aparecem dentro do menu ----------
  // Cada sub-item é um espelho de um .tab-btn de #tabsNav: o clique passa para o original (o App
  // continua a tratar a navegação), e o estado ativo/visível é copiado dele sempre que muda.
  montarSubmenus() {
    const itens = document.getElementById('menuItens');
    const tabs = document.getElementById('tabsNav');
    if (!itens || !tabs) return;
    tabs.querySelectorAll('.tabs-grupo').forEach(g => {
      const gb = itens.querySelector(`.grupo-btn[data-grupo="${g.dataset.grupo}"]`);
      if (!gb) return;
      const sub = document.createElement('div');
      sub.className = 'grupo-sub';
      sub.dataset.grupo = g.dataset.grupo;
      sub.setAttribute('role', 'group');
      sub.setAttribute('aria-label', gb.title || g.dataset.grupo);
      g.querySelectorAll('.tab-btn').forEach(t => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sub-btn';
        b._orig = t;
        const sl = document.createElement('span');
        sl.className = 'sl';
        sl.textContent = t.textContent.trim();
        b.appendChild(sl);
        if (t.title) b.title = t.title;
        b.addEventListener('click', () => t.click());
        sub.appendChild(b);
      });
      gb.after(sub);
    });
    this.sincronizar();
    this.desenharContadores();
    // Só interessam mudanças nos originais (e nos botões de grupo); as escritas do próprio
    // sincronizar() nos sub-itens são ignoradas para não entrar em ciclo.
    const proprio = (n) => n.classList && (n.classList.contains('sub-btn') || n.classList.contains('grupo-sub') || n.classList.contains('menu-contador'));
    const obs = new MutationObserver((regs) => {
      if (regs.some(r => !proprio(r.target))) { this.sincronizar(); this.desenharContadores(); }
    });
    obs.observe(tabs, { subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
    obs.observe(itens, { subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
  },
  sincronizar() {
    document.querySelectorAll('#menuItens .sub-btn').forEach(b => {
      const t = b._orig;
      if (!t) return;
      const visivel = !t.hidden && getComputedStyle(t).display !== 'none';
      if (b.hidden === visivel) b.hidden = !visivel;
      const ativo = t.classList.contains('active');
      if (b.classList.contains('active') !== ativo) b.classList.toggle('active', ativo);
      if (ativo) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  },

  // ---------- Contadores (vêm das mesmas contas do sino, ver App.itensNotificacoes) ----------
  // chave da notificação → [separador onde se resolve, urgente (atraso) ou só pendente]
  MAPA_CONTADORES: {
    crmFollowups: ['crmFollowups', true],
    minhasAcoes: ['reunioes', true],
    meusDiasIncompletos: ['dia', true],
    interessesRever: ['obsInteresses', false],
    licencasAprovar: ['licencas', false],
    faturacaoAVencer: ['faturacao', false],
    ausenciasParaAprovar: ['ausencias', false],
    feriasPorMarcar: ['ausencias', false],
    reportesNovos: ['cfgReportes', false],
  },
  // O balão ao passar o rato no número: a que se refere. [singular, plural], a seguir ao número.
  TEXTOS_CONTADORES: {
    crmFollowups: ['follow-up teu em atraso', 'follow-ups teus em atraso'],
    minhasAcoes: ['ação de reuniões tua em atraso', 'ações de reuniões tuas em atraso'],
    meusDiasIncompletos: ['dia teu por preencher, nos últimos 10 dias úteis', 'dias teus por preencher, nos últimos 10 dias úteis'],
    interessesRever: ['interesse de I&D teu para rever', 'interesses de I&D teus para rever'],
    licencasAprovar: ['licença para aprovares', 'licenças para aprovares'],
    faturacaoAVencer: ['fatura por emitir, prevista para este mês', 'faturas por emitir, previstas para este mês'],
    ausenciasParaAprovar: ['pedido de ausência para aprovares', 'pedidos de ausência para aprovares'],
    reportesNovos: ['reporte por ver', 'reportes por ver'],
    feriasPorMarcar: ['registo de férias por submeteres', 'registos de férias por submeteres'],
  },
  textoContador(chave, n) {
    const t = this.TEXTOS_CONTADORES[chave];
    return t ? `${n} ${n === 1 ? t[0] : t[1]}` : '';
  },
  contadoresPorAba(itens) {
    const porAba = {};
    (itens || []).forEach(it => {
      const m = this.MAPA_CONTADORES[it.key];
      if (!m || !(it.n > 0)) return;
      const c = porAba[m[0]] || (porAba[m[0]] = { n: 0, urgente: false, motivos: [] });
      c.n += it.n;
      c.urgente = c.urgente || m[1];
      c.motivos.push(this.textoContador(it.key, it.n));
    });
    return porAba;
  },
  // O número de um grupo do menu: a soma dos seus separadores, com os motivos de todos.
  somarContadores(lista) {
    const total = { n: 0, urgente: false, motivos: [] };
    lista.forEach(x => {
      total.n += x.n;
      total.urgente = total.urgente || x.urgente;
      total.motivos.push(...x.motivos);
    });
    return total;
  },
  marcarContadores(itens) {
    this._contadores = this.contadoresPorAba(itens);
    this.desenharContadores();
  },
  desenharContadores() {
    const c = this._contadores || {};
    const pilula = (x) => {
      const s = document.createElement('span');
      s.className = 'menu-contador' + (x.urgente ? ' urgente' : '');
      s.textContent = x.n > 99 ? '99+' : String(x.n);
      s.title = x.motivos.join('\n');
      return s;
    };
    document.querySelectorAll('#menuItens .sub-btn').forEach(b => {
      const antigo = b.querySelector('.menu-contador');
      if (antigo) antigo.remove();
      const x = b._orig && c[b._orig.dataset.tab];
      if (x) b.appendChild(pilula(x));
    });
    document.querySelectorAll('#menuItens .grupo-btn').forEach(g => {
      const antigo = g.querySelector('.menu-contador');
      if (antigo) antigo.remove();
      const visiveis = [];
      document.querySelectorAll(`#tabsNav .tabs-grupo[data-grupo="${g.dataset.grupo}"] .tab-btn`).forEach(t => {
        const x = c[t.dataset.tab];
        if (!x || t.hidden || getComputedStyle(t).display === 'none') return;
        visiveis.push(x);
      });
      const total = this.somarContadores(visiveis);
      if (total.n) g.appendChild(pilula(total));
    });
  },

  init() {
    this.montarSubmenus();
    this.iniciarRedimensionar();
    this.aplicarRecolhido(this.lerRecolhido());
    const rec = document.getElementById('btnRecolherMenu');
    if (rec) rec.addEventListener('click', () => {
      const novo = !document.body.classList.contains('menu-recolhido');
      this.aplicarRecolhido(novo);
      this.gravarRecolhido(novo);
    });
    const abrir = document.getElementById('btnMenuLateral');
    if (abrir) abrir.addEventListener('click', () => this.abrirGaveta(!document.body.classList.contains('menu-aberto')));
    const fundo = document.getElementById('menuFundo');
    if (fundo) fundo.addEventListener('click', () => this.abrirGaveta(false));
    // Escolher um grupo fecha a gaveta (no ecrã estreito).
    const nav = document.getElementById('gruposNav');
    if (nav) nav.addEventListener('click', (ev) => { if (ev.target.closest('.grupo-btn, .sub-btn')) this.abrirGaveta(false); });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && document.body.classList.contains('menu-aberto')) this.abrirGaveta(false);
    });
    // Ao alargar a janela, a gaveta deixa de fazer sentido.
    window.matchMedia(this.MOBILE).addEventListener('change', (m) => { if (!m.matches) this.abrirGaveta(false); });
  },
};
if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', () => MenuLateral.init());
if (typeof module !== 'undefined') module.exports = MenuLateral;
