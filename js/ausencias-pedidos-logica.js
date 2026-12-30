// Pedidos de ausência (team leader → diretor → RH) e registo anual de férias: regras puras, sem DOM nem rede, testadas em
// tests/ausencias-pedidos-logica.test.js. O ecrã está em js/ausencias-pedidos.js.
//
// Quem pode dar cada passo é confirmado na base (supabase/ausencias_pedidos.sql); aqui repete-se só para mostrar os botões certos.
// Pedido: { id, recursoId, processoId, estado, linhas: [{ acao: 'marcar'|'retirar', tipo, dataInicio, dataFim }], criadas, retiradas,
//   mensagem, criadoPor, criadoEm, tlPor, tlEm, decididoPor, decididoEm, recusadoEm, motivo, rhEm }
//   estado: 'team_leader' | 'diretor' (à espera desse passo) | 'aprovado' | 'recusado' | 'cancelado' | 'substituido'
// Processo (registo anual): { id, departamentoId, ano, prazo, mensagem, abertoEm, fechadoEm, rhEm }
const AusPedidosLogica = {
  _cal() { return typeof AusenciasCal !== 'undefined' ? AusenciasCal : require('./ausencias-calendario.js'); },
  _pes() { return typeof PessoasLogica !== 'undefined' ? PessoasLogica : require('./pessoas-logica.js'); },

  deLinhaPedido(r) {
    return {
      id: r.id, recursoId: r.recurso_id, processoId: r.processo_id || null, estado: r.estado, linhas: r.linhas || [], criadas: r.criadas || [], retiradas: r.retiradas || [],
      mensagem: r.mensagem || '', criadoPor: r.criado_por || null, criadoEm: r.criado_em, tlPor: r.tl_por || null, tlEm: r.tl_em || null,
      decididoPor: r.decidido_por || null, decididoEm: r.decidido_em || null, recusadoEm: r.recusado_em || '', motivo: r.motivo || '', rhEm: r.rh_em || null
    };
  },
  deLinhaProcesso(r) {
    return { id: r.id, departamentoId: r.departamento_id, ano: r.ano, prazo: r.prazo || null, mensagem: r.mensagem || '', abertoEm: r.aberto_em, fechadoEm: r.fechado_em || null, rhEm: r.rh_em || null };
  },

  // ---------- Quem é quem (as mesmas regras das funções ausencias_lider e ausencias_diretor da base) ----------
  _ativo(estado, id, hojeISO) {
    const r = id ? (estado.recursos || []).find(x => x.id === id) : null;
    return r && !this._pes().estaInativo(r, hojeISO) ? r.id : null;
  },
  lider(estado, recursoId, hojeISO) {
    const r = (estado.recursos || []).find(x => x.id === recursoId);
    const eq = r && r.equipaId ? (estado.equipas || []).find(e => e.id === r.equipaId) : null;
    return this._ativo(estado, eq && eq.liderId, hojeISO);
  },
  departamento(estado, recursoId) {
    return this._pes().departamentoDaPessoa((estado.recursos || []).find(x => x.id === recursoId), estado) || null;
  },
  diretor(estado, recursoId, hojeISO) {
    const d = (estado.departamentos || []).find(x => x.id === this.departamento(estado, recursoId));
    return this._ativo(estado, d && d.diretorId, hojeISO);
  },
  // Este pedido passa por um team leader à parte?
  temPassoLider(estado, recursoId, hojeISO) {
    const l = this.lider(estado, recursoId, hojeISO);
    return !!l && l !== recursoId && l !== this.diretor(estado, recursoId, hojeISO);
  },

  aberto(p) { return p.estado === 'team_leader' || p.estado === 'diretor'; },
  // O passo em que está de facto: sem team leader à parte (a organização pode ter mudado), quem decide é o diretor.
  passo(p, estado, hojeISO) {
    if (!this.aberto(p)) return null;
    return p.estado === 'team_leader' && this.temPassoLider(estado, p.recursoId, hojeISO) ? 'team_leader' : 'diretor';
  },
  // A pessoa a quem cabe decidir agora; null = não há (decide o Administrador).
  decisor(p, estado, hojeISO) {
    const s = this.passo(p, estado, hojeISO);
    return s === 'team_leader' ? this.lider(estado, p.recursoId, hojeISO) : s === 'diretor' ? this.diretor(estado, p.recursoId, hojeISO) : null;
  },
  // eu = { recursoId, admin }
  possoDecidir(p, estado, eu, hojeISO) {
    if (!this.aberto(p)) return false;
    return !!eu.admin || (!!eu.recursoId && this.decisor(p, estado, hojeISO) === eu.recursoId);
  },
  // Está à MINHA espera? O Administrador pode decidir todos, mas só lhe cabem os que não têm mais ninguém.
  esperaPorMim(p, estado, eu, hojeISO) {
    if (!this.aberto(p)) return false;
    const d = this.decisor(p, estado, hojeISO);
    return d ? d === eu.recursoId : !!eu.admin;
  },
  possoComunicarRH(p, estado, eu, hojeISO) {
    return p.estado === 'aprovado' && (!!eu.admin || (!!eu.recursoId && this.diretor(estado, p.recursoId, hojeISO) === eu.recursoId));
  },
  // Aprovados cujo e-mail para os RH falta: os avulsos, e os de um registo anual que foi fechado sem os levar.
  faltaRH(p, processos) {
    if (p.estado !== 'aprovado' || p.rhEm) return false;
    const pr = p.processoId ? (processos || []).find(x => x.id === p.processoId) : null;
    return !pr || !!pr.fechadoEm;
  },
  rhCabeMe(p, processos, estado, eu, hojeISO) {
    if (!this.faltaRH(p, processos)) return false;
    const d = this.diretor(estado, p.recursoId, hojeISO);
    return d ? d === eu.recursoId : !!eu.admin;
  },

  // Dias aprovados que alguém já pediu para retirar: no calendário já não contam como marcados.
  idsARetirar(pedidos) {
    const s = new Set();
    (pedidos || []).filter(p => this.aberto(p)).forEach(p => p.retiradas.forEach(id => s.add(id)));
    return s;
  },
  pedidoDaAusencia(pedidos, ausenciaId) {
    return (pedidos || []).find(p => p.criadas.includes(ausenciaId) && p.estado !== 'substituido' && p.estado !== 'cancelado') || null;
  },

  // As linhas de um pedido, reduzidas ao que muda de facto: encurtar 15–17 para 16–17 é "retirar 15", não "retirar 15–17 e marcar 16–17".
  liquidas(linhas, bloqueado) {
    const C = this._cal(), sai = new Map(), entra = new Map();
    (linhas || []).forEach(l => C.diasDe(l).forEach(d => (l.acao === 'retirar' ? sai : entra).set(d, l.tipo)));
    [...sai.keys()].forEach(d => { if (entra.get(d) === sai.get(d)) { sai.delete(d); entra.delete(d); } });
    // Os dias que não mudam não podem ficar "colados": cada período é calculado só com os dias que mudam.
    const de = (m, acao) => C.intervalos(m, bloqueado).map(x => Object.assign({ acao }, x));
    const r = [...de(sai, 'retirar'), ...de(entra, 'marcar')];
    return r.length ? r : (linhas || []);
  },
  diasUteis(l, bloqueado) { return this._cal().diasDe(l).filter(d => !bloqueado(d)).length; },

  ROTULOS: { team_leader: 'Aguarda team leader', diretor: 'Aguarda diretor', aprovado: 'Aprovado', recusado: 'Recusado', cancelado: 'Cancelado', substituido: 'Substituído' },
  // { texto, tom: 'espera'|'ok'|'mau'|'' }
  rotulo(p, estado, processos, hojeISO) {
    const s = this.passo(p, estado, hojeISO);
    if (s === 'diretor' && !this.diretor(estado, p.recursoId, hojeISO)) return { texto: 'Aguarda Administrador', tom: 'espera' };
    if (s) return { texto: this.ROTULOS[s], tom: 'espera' };
    if (p.estado === 'aprovado') {
      return p.rhEm ? { texto: 'Aprovado e comunicado aos RH', tom: 'ok' } : this.faltaRH(p, processos) ? { texto: 'Aprovado, por comunicar aos RH', tom: 'ok' } : { texto: 'Aprovado', tom: 'ok' };
    }
    return { texto: this.ROTULOS[p.estado] || p.estado, tom: p.estado === 'recusado' ? 'mau' : '' };
  },
  // Os quatro passos, para a barra de acompanhamento: [{ nome, estado: 'feito'|'agora'|'recusado'|'saltado'|'' }]
  passos(p, estado, processos, hojeISO) {
    const comLider = !!p.tlPor || p.recusadoEm === 'team_leader' || this.temPassoLider(estado, p.recursoId, hojeISO) && (this.aberto(p) ? p.estado === 'team_leader' : false);
    const s = this.passo(p, estado, hojeISO), rec = p.estado === 'recusado', ap = p.estado === 'aprovado';
    const tl = !comLider ? 'saltado' : p.tlPor ? 'feito' : rec ? 'recusado' : s === 'team_leader' ? 'agora' : 'feito';
    const dir = ap ? 'feito' : rec && p.recusadoEm !== 'team_leader' ? 'recusado' : s === 'diretor' ? 'agora' : '';
    return [
      { nome: 'Submetido', estado: 'feito' }, { nome: 'Team leader', estado: tl }, { nome: 'Diretor', estado: dir },
      { nome: p.processoId ? 'RH (no mapa de férias)' : 'RH', estado: p.rhEm ? 'feito' : ap ? 'agora' : '' }
    ];
  },

  // Colegas da mesma equipa ausentes em algum dos dias pedidos (por aprovar ou aprovados): [recursoId]
  tambemAusentes(p, estado, bloqueado) {
    const r = estado.recursos.find(x => x.id === p.recursoId);
    if (!r || !r.equipaId) return [];
    const dias = new Set(p.linhas.filter(l => l.acao === 'marcar').flatMap(l => this._cal().diasDe(l)).filter(d => !bloqueado(d)));
    const colegas = new Set(estado.recursos.filter(x => x.equipaId === r.equipaId && x.id !== r.id).map(x => x.id));
    return [...new Set((estado.ausencias || []).filter(a => a.estado !== 'rejeitada' && colegas.has(a.recursoId) && this._cal().diasDe(a).some(d => dias.has(d))).map(a => a.recursoId))];
  },

  // ---------- Registo anual de férias ----------
  processoAberto(processos, departamentoId) {
    return this.processosAbertos(processos, departamentoId)[0] || null;
  },
  processosAbertos(processos, departamentoId) {
    return (processos || []).filter(p => p.departamentoId === departamentoId && !p.fechadoEm).sort((a, b) => a.ano - b.ano);
  },
  // Férias só em anos abertos (a base confirma: supabase/ferias_anos_abertos.sql). Devolve os anos por abrir que
  // estes períodos precisavam; vazio = pode marcar. O diretor do departamento e o Administrador podem sempre, os dias
  // que já eram férias da pessoa podem ficar, e fins de semana e feriados não contam.
  anosPorAbrir(periodos, recursoId, processos, estado, eu, bloq) {
    const depId = this.departamento(estado, recursoId), dep = (estado.departamentos || []).find(d => d.id === depId);
    if (eu.admin || (dep && dep.diretorId && dep.diretorId === eu.recursoId)) return [];
    const ferias = a => this._cal().categoria(a.tipo) === 'Férias';
    const abertos = new Set(this.processosAbertos(processos, depId).map(p => String(p.ano)));
    const ja = (estado.ausencias || []).filter(a => a.recursoId === recursoId && a.estado !== 'rejeitada' && ferias(a));
    const anos = new Set();
    (periodos || []).filter(ferias).forEach(p => this._cal().diasDe(p).forEach(d => {
      if (!abertos.has(d.slice(0, 4)) && !bloq(d) && !ja.some(a => a.dataInicio <= d && d <= a.dataFim)) anos.add(Number(d.slice(0, 4)));
    }));
    return [...anos].sort();
  },
  textoPorAbrir(anos) {
    return !anos.length ? '' : `O registo de férias de ${anos.join(' e ')} não está aberto. Fala com o diretor do departamento.`;
  },
  feriasDoAno(ausencias, recursoId, ano) {
    return (ausencias || []).filter(a => a.recursoId === recursoId && a.estado !== 'rejeitada' && this._cal().categoria(a.tipo) === 'Férias'
      && String(a.dataInicio) <= `${ano}-12-31` && String(a.dataFim) >= `${ano}-01-01`).sort((a, b) => a.dataInicio.localeCompare(b.dataInicio));
  },
  SITUACOES: [['por_submeter', 'Por submeter'], ['team_leader', 'Aguarda team leader'], ['diretor', 'Aguarda diretor'], ['aprovado', 'Aprovado'], ['recusado', 'Recusado']],
  // Um pedido por decidir manda sobre os já decididos; sem nenhum, vale o último; e quem já tinha férias aprovadas conta como aprovado.
  situacao(recursoId, processo, pedidos, estado, hojeISO) {
    const meus = (pedidos || []).filter(p => p.recursoId === recursoId && p.processoId === processo.id && !['cancelado', 'substituido'].includes(p.estado))
      .sort((a, b) => String(a.criadoEm).localeCompare(String(b.criadoEm)));
    const passos = meus.filter(p => this.aberto(p)).map(p => this.passo(p, estado, hojeISO));
    if (passos.length) return passos.includes('team_leader') ? 'team_leader' : 'diretor';
    if (meus.length && meus[meus.length - 1].estado === 'recusado') return 'recusado';
    return this.feriasDoAno(estado.ausencias, recursoId, processo.ano).some(a => a.estado === 'aprovada') ? 'aprovado' : 'por_submeter';
  },
  pessoasDoProcesso(processo, estado, hojeISO) {
    return (estado.recursos || []).filter(r => !this._pes().estaInativo(r, hojeISO) && this.departamento(estado, r.id) === processo.departamentoId)
      .sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt'));
  },
  // [{ recurso, equipa, situacao, periodos: [ausências do ano], dias }]
  quadro(processo, pedidos, estado, bloqueado, hojeISO) {
    const fora = this.idsARetirar(pedidos);
    return this.pessoasDoProcesso(processo, estado, hojeISO).map(r => {
      const periodos = this.feriasDoAno(estado.ausencias, r.id, processo.ano).filter(a => !fora.has(a.id)), eq = (estado.equipas || []).find(e => e.id === r.equipaId);
      const dias = new Set(periodos.flatMap(a => this._cal().diasDe(a)).filter(d => d.startsWith(processo.ano + '-') && !bloqueado(d)));
      return { recurso: r, equipa: eq ? eq.nome : '', situacao: this.situacao(r.id, processo, pedidos, estado, hojeISO), periodos, dias: dias.size };
    });
  },
  // Pedidos aprovados que vão neste mapa e ainda não foram dados como comunicados.
  pedidosParaRH(processo, pedidos) { return (pedidos || []).filter(p => p.processoId === processo.id && p.estado === 'aprovado' && !p.rhEm); },
  // Só o que está aprovado, cortado ao ano: [{ nome, equipa, dataInicio, dataFim, dias }]
  linhasMapa(processo, estado, bloqueado, hojeISO) {
    const ini = `${processo.ano}-01-01`, fim = `${processo.ano}-12-31`;
    return this.pessoasDoProcesso(processo, estado, hojeISO).flatMap(r => {
      const eq = (estado.equipas || []).find(e => e.id === r.equipaId);
      return this.feriasDoAno(estado.ausencias, r.id, processo.ano).filter(a => a.estado === 'aprovada').map(a => {
        const l = { dataInicio: a.dataInicio < ini ? ini : a.dataInicio, dataFim: a.dataFim > fim ? fim : a.dataFim };
        return Object.assign(l, { nome: r.nome, equipa: eq ? eq.nome : '', dias: this.diasUteis(l, bloqueado) });
      });
    });
  },
  // Modelo provisório do Excel, até chegar o dos RH (ver XlsxEstilo). Uma linha por período, com o total por pessoa na última linha dela.
  folhaExcel({ ano, departamento, linhas, geradoEm }) {
    const AZ = '12365D', cab = t => ({ v: t, e: { negrito: true, cor: 'FFFFFF', fundo: AZ, borda: 'fina', quebra: true } });
    const data = iso => iso.split('-').reverse().join('/');
    const c = (v, e) => ({ v, e: Object.assign({ borda: 'fina' }, e) });
    const total = {};
    linhas.forEach(l => { total[l.nome] = (total[l.nome] || 0) + l.dias; });
    return {
      nome: `Férias ${ano}`, larguras: [34, 24, 14, 14, 12, 14], congelar: { linhas: 4, colunas: 1 },
      autofiltro: { linha: 4, de: 0, ate: 5, ultimaLinha: 4 + Math.max(linhas.length, 1) },
      linhas: [
        { altura: 26, celulas: [{ v: `Mapa de férias ${ano}`, e: { negrito: true, tam: 16, cor: AZ }, colspan: 6 }] },
        { celulas: [{ v: `${departamento} · gerado em ${data(geradoEm)} · só férias aprovadas`, e: { italico: true, cor: '6B7280' }, colspan: 6 }] },
        { altura: 8, celulas: [] },
        { altura: 22, celulas: ['Colaborador', 'Equipa', 'Início', 'Fim', 'Dias úteis', 'Total da pessoa'].map(cab) },
        ...linhas.map((l, i) => ({ celulas: [c(l.nome), c(l.equipa), c(data(l.dataInicio), { alinha: 'center' }), c(data(l.dataFim), { alinha: 'center' }), c(l.dias, { alinha: 'center' }),
          c(i === linhas.length - 1 || linhas[i + 1].nome !== l.nome ? total[l.nome] : '', { alinha: 'center', negrito: true })] }))
      ]
    };
  },

  // ---------- E-mail para os RH ----------
  // { para, cc, assunto, corpo } em texto simples. Sem e-mail de RH configurado, "para" vem vazio.
  emailPedido(p, estado, bloqueado, mensagem, hojeISO) {
    const rec = id => estado.recursos.find(r => r.id === id) || null, nome = id => (rec(id) || {}).nome || '';
    const data = iso => iso.split('-').reverse().join('/');
    const lider = this.lider(estado, p.recursoId, hojeISO), dir = this.diretor(estado, p.recursoId, hojeISO);
    const cc = [...new Set([lider, dir].map(id => ((rec(id) || {}).email || '').trim()).filter(Boolean))];
    const linhas = this.liquidas(p.linhas, bloqueado).map(l => {
      const n = this.diasUteis(l, bloqueado);
      return `- ${l.acao === 'retirar' ? 'Retirar ' : ''}${l.tipo}: ${data(l.dataInicio)}${l.dataFim !== l.dataInicio ? ' a ' + data(l.dataFim) : ''} (${n} ${n === 1 ? 'dia útil' : 'dias úteis'})`;
    });
    const ap = [p.tlPor ? `${nome(p.tlPor)} (team leader)` : '', p.decididoPor ? `${nome(p.decididoPor)}${p.decididoPor === dir ? ' (direção)' : ''}` : ''].filter(Boolean);
    const corpo = ['Bom dia,', '', ...(mensagem ? [mensagem, ''] : []), `Foi aprovada a seguinte alteração às ausências de ${nome(p.recursoId)}:`, '', ...linhas, '', ...(ap.length ? [`Aprovado por ${ap.join(' e ')}.`] : [])];
    return { para: ((estado.configuracoes || {}).emailRH || '').trim(), cc, assunto: `Ausência aprovada: ${nome(p.recursoId)}`, corpo: corpo.join('\n').trim() };
  },
  // O nome do anexo e o assunto são refeitos no servidor pelas mesmas regras (supabase/functions/ausencias-rh).
  ficheiroMapa(departamento, ano) { return `Ferias_${departamento.normalize('NFD').replace(/[^A-Za-z0-9]+/g, '')}_${ano}.xlsx`; },
  emailMapa(pr, estado, mensagem, hojeISO) {
    const dep = (estado.departamentos || []).find(d => d.id === pr.departamentoId), para = ((estado.configuracoes || {}).emailRH || '').trim();
    const ids = [dep.diretorId, ...(estado.equipas || []).filter(e => e.departamentoId === dep.id).map(e => e.liderId)].map(id => this._ativo(estado, id, hojeISO)).filter(Boolean);
    const cc = [...new Set(ids.map(id => (estado.recursos.find(r => r.id === id).email || '').trim()).filter(Boolean))];
    return { para, cc, assunto: `Mapa de férias ${pr.ano}: ${dep.nome}`, corpo: ['Bom dia,', '', ...(mensagem ? [mensagem, ''] : []), `Segue em anexo o mapa de férias de ${pr.ano} de ${dep.nome}, com as férias aprovadas.`].join('\n') };
  },
  mailto(m) {
    const q = [m.cc && m.cc.length ? 'cc=' + m.cc.map(encodeURIComponent).join(',') : '', m.bcc && m.bcc.length ? 'bcc=' + m.bcc.map(encodeURIComponent).join(',') : '',
      'subject=' + encodeURIComponent(m.assunto), 'body=' + encodeURIComponent(m.corpo.replace(/\n/g, '\r\n'))].filter(Boolean).join('&');
    return `mailto:${encodeURIComponent(m.para || '')}?${q}`;
  }
};

if (typeof module !== 'undefined') module.exports = AusPedidosLogica;
