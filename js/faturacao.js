// Ecrã Faturação: grupo "Em atraso" no topo e atalhos de cada linha (plano do projeto e oportunidade que lhe deu origem).
// As regras (o que está em atraso, quantos dias) estão em faturacao-logica.js.
const FaturacaoUI = {
  _ops: null,       // [{ id, titulo, projeto_id }] lido só quando o Comercial ainda não está carregado
  _aLer: null,
  _leitura: 0,

  limpar() { this._ops = null; this._aLer = null; this._leitura++; },

  // ---------- Oportunidades ligadas aos projetos ----------
  opsDoProjeto(projetoId) {
    if (!Crm.podeVer()) return [];
    return FaturacaoLogica.oportunidadesDoProjeto(Crm.carregado ? Crm.d.oportunidades : this._ops, projetoId);
  },
  // Leitura leve (só as ligações), para não carregar o Comercial inteiro ao abrir a Faturação.
  async lerOportunidades() {
    if (this._ops || this._aLer || Crm.carregado || !Crm.podeVer() || typeof supabaseClient === 'undefined') return;
    const leitura = this._leitura;
    this._aLer = (async () => {
      const PAGINA = 1000, linhas = [];
      for (let de = 0; ; de += PAGINA) {
        const { data, error } = await supabaseClient.from(Crm.TABELAS.oportunidades).select('id,titulo,projeto_id')
          .not('projeto_id', 'is', null).order('id').range(de, de + PAGINA - 1);
        if (error) throw error;
        linhas.push(...(data || []));
        if (!data || data.length < PAGINA) return linhas;
      }
    })();
    try {
      const linhas = await this._aLer;
      if (leitura !== this._leitura) return;   // a sessão terminou entretanto
      this._ops = linhas;
      this.desenharOportunidades();
    } catch (err) { /* sem Comercial instalado ou sem acesso: os botões não aparecem */ }
    finally { if (leitura === this._leitura) this._aLer = null; }
  },

  // ---------- Atalhos de cada linha ----------
  htmlAtalhos(p, soEsteProjeto) {
    return `<span class="fat-atalhos">${soEsteProjeto ? '' : `<button type="button" class="btn-icon" data-fat-plano="${escapeAttr(p.id)}" title="Ver o plano de faturação deste projeto" aria-label="Ver o plano de faturação deste projeto">${Icones.svg('list', 16)}</button>`}<span data-fat-ops="${escapeAttr(p.id)}">${this.htmlOps(p.id)}</span></span>`;
  },
  htmlOps(projetoId) {
    return this.opsDoProjeto(projetoId).map(o => {
      const t = escapeAttr(`Abrir a oportunidade: ${o.titulo || 'sem título'}`);
      return `<button type="button" class="btn-icon" data-fat-op="${escapeAttr(o.id)}" title="${t}" aria-label="${t}">${Icones.svg('target', 16)}</button>`;
    }).join('');
  },
  // Só preenche os botões: redesenhar a tabela apagava o que a pessoa estivesse a escrever numa linha.
  desenharOportunidades() {
    document.querySelectorAll('#corpoTabelaFaturas [data-fat-ops]').forEach(s => { s.innerHTML = this.htmlOps(s.dataset.fatOps); });
  },
  htmlEtiqueta(fatura, hojeISO) {
    const n = FaturacaoLogica.diasAtraso(fatura, hojeISO);
    return n ? `<span class="fat-atraso">${n} dia${n === 1 ? '' : 's'} em atraso</span>` : '';
  },
  linhaGrupo(html, classe) {
    const tr = document.createElement('tr');
    tr.className = 'fat-grupo' + (classe ? ' ' + classe : '');
    tr.innerHTML = `<td colspan="11">${html}</td>`;
    return tr;
  },

  // ---------- Saltos, sempre com "Voltar a Faturação" ----------
  verPlano(projetoId) {
    const e = App.els, antes = Object.assign({}, App.filtrosFaturacao);
    const datas = [e.fFatDe.value, e.fFatAte.value, e.fFatNumRegisto.value];
    App.empurrarRetorno({ rotulo: 'Faturação', aba: 'faturacao', acao: () => {
      App.filtrosFaturacao = antes;
      [e.fFatDe.value, e.fFatAte.value, e.fFatNumRegisto.value] = datas;
      App.renderFaturacao();
    } });
    App.mostrarFaturasDoProjeto(projetoId);
  },
  abrirOportunidade(id) {
    App.empurrarRetorno({ rotulo: 'Faturação', aba: 'faturacao' });
    Crm.irPara('oportunidade', id);
  },
  ligar() {
    const corpo = document.getElementById('corpoTabelaFaturas');
    if (corpo) corpo.addEventListener('click', ev => {
      const plano = ev.target.closest('[data-fat-plano]'), op = ev.target.closest('[data-fat-op]');
      if (plano) this.verPlano(plano.dataset.fatPlano);
      else if (op) this.abrirOportunidade(op.dataset.fatOp);
    });
  }
};
document.addEventListener('DOMContentLoaded', () => FaturacaoUI.ligar());
