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
      else if (b.dataset.perfilAcao === 'alinhar') {
        const l = OrcPerfisLogica.desalinhadas(this.lista, App.state.recursos);
        if (l.length) this.pedirMes({ titulo: 'Usar os valores do perfil', texto: `Passam a ter os valores do seu perfil: ${l.map(x => x.nome).join(', ')}.`, pessoas: l, aoConfirmar: desde => this.alinhar(this.lista, desde) });
      } else if (p && b.dataset.perfilAcao === 'ativo') this.alterar(p.id, 'ativo', !p.ativo);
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
    const fora = Sync.temPerfilPessoa === true && this.carregado ? OrcPerfisLogica.desalinhadas(this.lista, App.state.recursos).length : 0;
    const av = raiz.querySelector('#perfisAviso');
    av.hidden = !fora;
    av.querySelector('span').textContent = fora === 1 ? '1 pessoa tem valores diferentes dos do seu perfil.' : `${fora} pessoas têm valores diferentes dos do seu perfil.`;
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
    const p = r.perfil, antes = this.lista.find(x => x.id === id), preco = campo === 'precoCusto' || campo === 'precoVenda';
    const afetadas = preco && p[campo] > 0 && Sync.temPerfilPessoa === true ? OrcPerfisLogica.pessoasDe(p, App.state.recursos).filter(x => !(campo === 'precoCusto' && x.custoOculto) && OrcPerfisLogica.n(x[campo]) !== p[campo]) : [];
    if (!afetadas.length) return this.aplicar(p, campo);
    const quem = afetadas.length === 1 ? 'a pessoa que tem' : `as ${afetadas.length} pessoas que têm`;
    const texto = `${campo === 'precoCusto' ? 'O custo' : 'A venda'} de "${OrcPerfisLogica.rotulo(p)}" passa de ${antes[campo]} para ${p[campo]} €/h, também para ${quem} este perfil. Os orçamentos já feitos não mudam.`;
    this.render();   // o campo volta ao valor anterior até se confirmar
    if (campo === 'precoCusto') this.pedirMes({ titulo: 'Mudar o custo do perfil', texto, pessoas: afetadas, aoConfirmar: desde => this.aplicar(p, campo, desde) });
    else if (confirm(texto + ' Continuar?')) await this.aplicar(p, campo);
  },
  // Guarda o perfil alterado e, se foi um valor, copia-o para as pessoas que o têm.
  async aplicar(p, campo, desde) {
    this.lista = this.lista.map(x => (x.id === p.id ? p : x));
    // Só a margem e a barra mudam: não se refaz a tabela, para não se perder o campo em que já se está a escrever.
    const tr = this.painel().querySelector(`tr[data-id="${CSS.escape(p.id)}"]`);
    if (tr) {
      tr.children[4].textContent = OrcLogica.pct(OrcPerfisLogica.margemPct(p)); tr.querySelector('[data-perfil-campo="ativo"]').checked = p.ativo;
      const c = tr.querySelector(`[data-perfil-campo="${campo}"]`);
      if (c && c.type === 'number') c.value = p[campo] || '';
    }
    this.atualizarBarra();
    if (await this.guardar(p, campo === 'precoCusto') && (campo === 'precoCusto' || campo === 'precoVenda')) this.alinhar([p], desde);
  },
  // Copia os valores dos perfis dados para as pessoas que os têm (só grava as que mudam).
  alinhar(perfis, desde) {
    const n = OrcPerfisLogica.alinhar(perfis, App.state.recursos, desde);
    if (n) { App.persist(); App.renderTabelaRecursosCentral(); App.toast(`Valores atualizados em ${n} pessoa${n === 1 ? '' : 's'}.`); }
    this.atualizarBarra();
  },
  // Pergunta a partir de que mês vale um custo novo; os meses anteriores ficam com o que tinham. Fechar a janela = não mudar nada.
  // pessoas: as que mudam de custo. aoConfirmar recebe { mes, sempreSeZero } (vazio sem a tabela do histórico: aí o passado também muda).
  pedirMes({ titulo, texto, pessoas, aoConfirmar }) {
    if (Sync.temCustosHistorico !== true) {
      if (confirm(texto + ' Os resultados dos meses passados também mudam (falta correr supabase/custos_historico.sql). Continuar?')) aoConfirmar({});
      return;
    }
    App.abrirModal(titulo, `<p style="margin-top:0;">${escapeHtml(texto)}</p>${this.htmlMes(pessoas.filter(x => !(x.precoCusto > 0)).length)}
      <div class="barra-guardar"><span class="hint barra-msg" id="mesMsg"></span><button type="button" class="btn btn-primary" id="btnMesOk">Mudar o custo</button><button type="button" class="btn" id="btnMesCancelar">Cancelar</button></div>`);
    const q = s => App.els.modalCorpo.querySelector(s);
    q('#btnMesCancelar').addEventListener('click', () => App.fecharModal());
    q('#btnMesOk').addEventListener('click', () => {
      const desde = this.lerMes(App.els.modalCorpo);
      if (desde.erro) { q('#mesMsg').style.color = 'var(--vermelho)'; q('#mesMsg').textContent = desde.erro; return; }
      App.fecharModal();
      aoConfirmar(desde);
    });
  },
  htmlMes(aZero) {
    const mes = DateUtil.todayISO().slice(0, 7);
    return `<label>Custo novo a partir de <input type="month" data-mes-custo value="${mes}" max="${mes}" style="max-width:200px;"></label>
      <p class="hint" style="margin:4px 0 0;">Os meses anteriores ficam com o custo que tinham, na Previsão e nos projetos.</p>
      ${aZero ? `<label style="flex-direction:row;align-items:center;gap:8px;margin-top:8px;"><input type="checkbox" data-mes-zero> <span>${aZero === 1 ? 'A pessoa que está' : `As ${aZero} pessoas que estão`} a 0 €/h ${aZero === 1 ? 'passa' : 'passam'} a ter este custo também nos meses anteriores</span></label>` : ''}`;
  },
  lerMes(raiz) {
    const mes = raiz.querySelector('[data-mes-custo]').value, zero = raiz.querySelector('[data-mes-zero]');
    if (!CustosLogica.mesValido(mes)) return { erro: 'Indica o mês (AAAA-MM).' };
    if (mes > DateUtil.todayISO().slice(0, 7)) return { erro: 'O mês não pode ser no futuro.' };
    return { mes, sempreSeZero: !!(zero && zero.checked) };
  },
  async criar() {
    const p = OrcPerfisLogica.novo(this.lista, crypto.randomUUID());
    this.lista = this.lista.concat(p); this.sel = p.id;
    this.render(); this.focar(p.id);
    await this.guardar(p, true);
  }
};
