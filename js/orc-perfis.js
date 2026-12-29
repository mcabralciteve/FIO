// Perfis de orçamento: leitura para o editor do orçamento e separador «Perfis de orçamento» em Pessoas (só o Administrador).
// Regras em js/orc-perfis-logica.js. Um perfil não se apaga: desativa-se (há orçamentos que o usam).
const OrcPerfis = {
  lista: [],
  carregado: false,
  indisponivel: null,
  sel: null,

  async carregar() {
    try {
      const [p, c] = await Promise.all([supabaseClient.from('crm_orc_perfis').select('*'), supabaseClient.from('crm_orc_perfis_custos').select('*')]);
      if (p.error) throw p.error;
      if (c.error) throw c.error;
      this.lista = OrcPerfisLogica.normalizar(p.data, c.data);
      this.carregado = true; this.indisponivel = null;
    } catch (err) {
      this.lista = []; this.carregado = false;
      const falta = /does not exist|Could not find the table|schema cache/i.test(String((err && err.message) || '')) || ['42P01', 'PGRST205'].includes(err && err.code);
      this.indisponivel = falta ? 'Os perfis ainda não estão instalados na base de dados (falta correr supabase/crm/crm_orc_perfis.sql no Supabase).' : 'Não consegui carregar os perfis. Volta a abrir este separador daqui a pouco.';
    }
    return this.lista;
  },
  // Para os outros separadores de Pessoas (filtro e ficha): carrega uma vez; se falhar, só o separador dos perfis volta a tentar.
  _pedido: null,
  garantir() { return this.carregado ? Promise.resolve(this.lista) : (this._pedido = this._pedido || this.carregar()); },
  limpar() { this._pedido = null; this.lista = []; this.carregado = false; this.indisponivel = null; this.sel = null; },
  // No formato de OrcLogica.aplicarPerfil; null se não for um perfil desta lista.
  paraLinha(id) {
    const p = this.lista.find(x => x.id === id);
    return p ? { nome: OrcPerfisLogica.rotulo(p), precoVenda: p.precoVenda, precoCusto: p.precoCusto, custoOculto: p.custoOculto } : null;
  },

  // ============================ Separador em Pessoas ============================
  painel() { return document.querySelector('[data-pes-painel="perfis"]'); },
  async abrir() {
    if (!App.souAdmin()) return;
    this.ligar();
    if (!this.carregado) { this.painel().querySelector('#corpoTabelaPerfis').innerHTML = '<tr><td colspan="7" class="hint">A carregar…</td></tr>'; }
    await this.carregar();
    this.render();
  },
  ligar() {
    const raiz = this.painel();
    if (raiz._ligado) return;
    raiz._ligado = true;
    const selecionar = ev => {
      const tr = ev.target.closest('tr[data-id]');
      if (tr && this.sel !== tr.dataset.id) { this.sel = tr.dataset.id; this.atualizarBarra(); }
    };
    raiz.addEventListener('focusin', selecionar);
    raiz.addEventListener('click', ev => {
      const b = ev.target.closest('[data-perfil-acao]');
      if (!b) { selecionar(ev); return; }
      const p = this.lista.find(x => x.id === this.sel);
      if (b.dataset.perfilAcao === 'novo') this.criar();
      else if (p && b.dataset.perfilAcao === 'editar') this.focar(p.id);
      else if (p && b.dataset.perfilAcao === 'pessoas') { App.filtroOrg.pessoas = { perfilId: p.id }; App.abaOrg = 'pessoas'; App.renderTabelaRecursosCentral(); }
      else if (p && b.dataset.perfilAcao === 'ativo') this.alterar(p.id, 'ativo', !p.ativo);
    });
    raiz.addEventListener('change', ev => {
      const c = ev.target.closest('[data-perfil-campo]');
      if (c) this.alterar(c.closest('tr').dataset.id, c.dataset.perfilCampo, c.type === 'checkbox' ? c.checked : c.value);
    });
  },
  focar(id) {
    const c = this.painel().querySelector(`tr[data-id="${CSS.escape(id)}"] [data-perfil-campo="nome"]`);
    if (c) { c.focus(); c.select(); }
  },
  atualizarBarra() {
    const raiz = this.painel(), p = this.lista.find(x => x.id === this.sel);
    raiz.querySelectorAll('tr[data-id]').forEach(tr => tr.classList.toggle('linha-selecionada', tr.dataset.id === this.sel));
    raiz.querySelector('#perfilSel').innerHTML = p ? `Selecionado: <b>${escapeHtml(OrcPerfisLogica.rotulo(p))}</b>` : '<span class="hint">Clica numa linha para a selecionar e usar as ações.</span>';
    raiz.querySelector('[data-perfil-acao="novo"]').disabled = !this.carregado;
    raiz.querySelector('[data-perfil-acao="editar"]').disabled = !p;
    const ps = raiz.querySelector('[data-perfil-acao="pessoas"]');
    ps.disabled = !p; ps.hidden = Sync.temPerfilPessoa !== true;
    const at = raiz.querySelector('[data-perfil-acao="ativo"]');
    at.disabled = !p; at.textContent = p && !p.ativo ? 'Reativar' : 'Desativar';
    document.getElementById('perfisN').textContent = this.lista.filter(x => x.ativo).length;
  },
  render() {
    const L = OrcPerfisLogica, corpo = document.getElementById('corpoTabelaPerfis');
    const num = (p, campo) => `<input type="number" min="0" step="0.5" style="width:110px;" data-perfil-campo="${campo}" value="${escapeAttr(String(p[campo] || ''))}" placeholder="0" aria-label="${campo === 'precoCusto' ? 'Custo' : 'Venda'} de referência">`;
    corpo.innerHTML = this.lista.map(p => `<tr data-id="${escapeAttr(p.id)}">
      <td><input type="text" data-perfil-campo="nome" value="${escapeAttr(p.nome)}" aria-label="Perfil"></td>
      <td><input type="text" data-perfil-campo="senioridade" value="${escapeAttr(p.senioridade)}" placeholder="—" aria-label="Senioridade"></td>
      <td>${p.custoOculto ? '—' : num(p, 'precoCusto')}</td><td>${num(p, 'precoVenda')}</td>
      <td>${OrcLogica.pct(L.margemPct(p))}</td>
      <td data-cont="porPerfil" data-cid="${escapeAttr(p.id)}">0</td>
      <td><input type="checkbox" data-perfil-campo="ativo"${p.ativo ? ' checked' : ''} aria-label="Ativo"></td></tr>`).join('')
      || `<tr><td colspan="7" class="hint">${escapeHtml(this.indisponivel || 'Ainda não há perfis. Cria o primeiro em «+ Perfil».')}</td></tr>`;
    this.atualizarBarra();
    App.atualizarOrganizacao();   // nº de pessoas de cada perfil
  },
  // As gravações vão uma de cada vez, pela ordem em que se escreveu.
  _fila: Promise.resolve(),
  gravar(p, custo) {
    const f = this._fila.then(async () => {
      const r = await supabaseClient.from('crm_orc_perfis').upsert(OrcPerfisLogica.linhaPerfil(p));
      if (r.error) throw r.error;
      if (!custo) return;
      const c = await supabaseClient.from('crm_orc_perfis_custos').upsert(OrcPerfisLogica.linhaCusto(p), { onConflict: 'perfil_id' });
      if (c.error) throw c.error;
    });
    this._fila = f.catch(() => {});
    return f;
  },
  async guardar(p, custo) {
    try { await this.gravar(p, custo); return true; } catch (err) {
      console.error('Perfis de orçamento: não gravou.', err);
      App.toast(err && err.code === '23505' ? 'Já existe um perfil com esse nome e senioridade.' : (err && err.code === '42501' ? 'Só o Administrador pode alterar os perfis.' : 'Não consegui gravar o perfil. Tenta outra vez.'));
      await this.carregar(); this.render();
      return false;
    }
  },
  async alterar(id, campo, valor) {
    const r = OrcPerfisLogica.alterar(this.lista, id, campo, valor);
    if (r.erro) { App.toast(r.erro); this.render(); return; }
    this.lista = this.lista.map(p => (p.id === id ? r.perfil : p));
    // Só a margem e a barra mudam: não se refaz a tabela, para não se perder o campo em que já se está a escrever.
    const tr = this.painel().querySelector(`tr[data-id="${CSS.escape(id)}"]`);
    if (tr) { tr.children[4].textContent = OrcLogica.pct(OrcPerfisLogica.margemPct(r.perfil)); tr.querySelector('[data-perfil-campo="ativo"]').checked = r.perfil.ativo; }
    this.atualizarBarra();
    await this.guardar(r.perfil, campo === 'precoCusto');
  },
  async criar() {
    const p = OrcPerfisLogica.novo(this.lista, crypto.randomUUID());
    this.lista = this.lista.concat(p); this.sel = p.id;
    this.render(); this.focar(p.id);
    await this.guardar(p, true);
  }
};
