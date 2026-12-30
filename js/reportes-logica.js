// Reportar (erros, sugestões e dúvidas) — regras puras, sem DOM nem Supabase. A interface está em js/reportes.js.
const ReportesLogica = {
  TIPOS: [
    { id: 'erro', nome: 'Erro', nota: 'Algo não funciona', pergunta: 'O que estavas a fazer e o que aconteceu?' },
    { id: 'sugestao', nome: 'Sugestão', nota: 'Uma ideia ou melhoria', pergunta: 'O que gostavas de poder fazer, e para quê?' },
    { id: 'duvida', nome: 'Dúvida', nota: 'Não sei como se faz', pergunta: 'O que estás a tentar fazer?' }
  ],
  GRAVIDADES: [['incomodo', 'Sim, é só incómodo'], ['dificuldade', 'Sim, mas com dificuldade'], ['parado', 'Não, estou parado']],
  ESTADOS: [['novo', 'Novo'], ['aceite', 'Aceite'], ['em_curso', 'Em curso'], ['fechado', 'Fechado']],
  MAX_ERROS: 5,
  FECHADOS_A_VISTA: 15,

  tipo(id) { return this.TIPOS.find(t => t.id === id) || this.TIPOS[0]; },
  nomeEstado(id) { return (this.ESTADOS.find(e => e[0] === id) || ['', id])[1]; },
  nomeGravidade(id) { return (this.GRAVIDADES.find(g => g[0] === id) || ['', ''])[1]; },

  // ---------- Erros técnicos ----------
  // Uma mensagem de erro pode trazer dados: tira emails, chaves de sessão, ids e o que a base cita entre parênteses ou aspas.
  limparErro(texto) {
    return String(texto === undefined || texto === null ? '' : texto)
      .replace(/eyJ[\w-]+(\.[\w-]+)*/g, '[chave]')
      .replace(/[^\s@"'()<>=,;:]+@[^\s@"'()<>=,;:]+\.[a-z]{2,}/gi, '[email]')
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '[id]')
      .replace(/=\([^)]*\)/g, '=(…)')
      .replace(/"[^"]{25,}"/g, '"…"')
      .replace(/(https?:\/\/[^\s?#]+)[?#][^\s:)]*/g, '$1')
      .replace(/\s+/g, ' ').trim().slice(0, 300);
  },
  // Junta um erro à lista (só os últimos). O mesmo erro repetido fica uma vez, com a hora mais recente.
  juntarErro(lista, texto, quando) {
    const t = this.limparErro(texto);
    if (!t) return lista;
    return [...lista.filter(e => e.texto !== t), { quando, texto: t }].slice(-this.MAX_ERROS);
  },
  // Avisos da app (os "toasts") que dizem que algo correu mal; os outros não interessam.
  avisoDeErro(msg) { return /\berros?\b|falh(ou|a)\b|não consegui|não foi possível/i.test(String(msg || '')); },

  browser(ua) {
    const s = String(ua || '');
    const m = [['Edge', /Edg\/(\d+)/], ['Opera', /OPR\/(\d+)/], ['Firefox', /Firefox\/(\d+)/], ['Chrome', /Chrome\/(\d+)/], ['Safari', /Version\/(\d+).*Safari/]]
      .map(([n, r]) => [n, s.match(r)]).find(x => x[1]);
    const so = /Windows/.test(s) ? 'Windows' : /Android/.test(s) ? 'Android' : /iPhone|iPad/.test(s) ? 'iOS' : /Mac OS/.test(s) ? 'macOS' : /Linux/.test(s) ? 'Linux' : '';
    return [m ? `${m[0]} ${m[1][1]}` : 'Browser desconhecido', so].filter(Boolean).join(', ');
  },

  // ---------- Enviar ----------
  // Devolve o que falta, ou '' se se pode enviar.
  falta(r) {
    const t = String(r.texto || '').trim();
    if (!t) return 'Escreve uma frase a explicar.';
    if (t.length > 4000) return 'O texto é demasiado longo (máximo 4000 caracteres).';
    return '';
  },

  // ---------- Listas ----------
  recentes(lista) { return lista.slice().sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em))); },
  meus(lista, eu) { return eu ? this.recentes(lista.filter(r => r.autor_id === eu)) : []; },
  novidade(r) { return !!r.tratado_em && (!r.visto_em || new Date(r.visto_em) < new Date(r.tratado_em)); },
  novidades(lista, eu) { return this.meus(lista, eu).filter(r => this.novidade(r)).length; },
  porTratar(lista) { return lista.filter(r => r.estado === 'novo').length; },
  // O que o botão Reportar avisa: respostas para quem reportou e novos para quem trata.
  aviso(respostas, novos) {
    const partes = [];
    if (respostas) partes.push(respostas === 1 ? '1 reporte teu com novidades' : `${respostas} reportes teus com novidades`);
    if (novos) partes.push(novos === 1 ? '1 reporte por ver no quadro' : `${novos} reportes por ver no quadro`);
    return { n: respostas + novos, texto: partes.join(', ') };
  },
  // Quadro: quem está parado primeiro, depois os mais antigos (os que esperam há mais tempo). Nos fechados, os últimos a fechar.
  colunas(lista, { tipo, todosFechados } = {}) {
    const l = lista.filter(r => !tipo || r.tipo === tipo);
    const peso = r => (r.gravidade === 'parado' ? 0 : 1);
    return this.ESTADOS.map(([id, nome]) => {
      let itens = l.filter(r => r.estado === id);
      const n = itens.length;
      if (id === 'fechado') {
        itens.sort((a, b) => String(b.tratado_em || '').localeCompare(String(a.tratado_em || '')));
        if (!todosFechados) itens = itens.slice(0, this.FECHADOS_A_VISTA);
      } else itens.sort((a, b) => peso(a) - peso(b) || String(a.criado_em).localeCompare(String(b.criado_em)));
      return { id, nome, n, itens, escondidos: n - itens.length };
    });
  },

  podeMover(r, estado) { return r.estado !== estado && this.ESTADOS.some(e => e[0] === estado); },

  // Texto para colar numa conversa com o Claude: nunca leva o nome de quem reportou.
  paraClaude(r) {
    const c = r.contexto || {}, t = this.tipo(r.tipo);
    return [
      `${t.nome} n.º ${r.numero} reportado no FIO.`,
      '', `Descrição: ${r.texto}`,
      `Ecrã: ${r.ecra || 'não indicado'}`,
      r.gravidade ? `Consegue continuar a trabalhar? ${this.nomeGravidade(r.gravidade)}` : null,
      c.versao ? `Versão: ${c.versao}` : null,
      c.browser ? `Browser: ${c.browser}${c.janela ? ` (${c.janela})` : ''}` : null,
      (c.erros || []).length ? 'Últimos erros técnicos:\n' + c.erros.map(e => `- ${e.quando}: ${e.texto}`).join('\n') : null,
      r.tem_imagem ? 'Há uma imagem do ecrã no reporte.' : null
    ].filter(x => x !== null).join('\n');
  }
};

if (typeof module !== 'undefined') module.exports = ReportesLogica;
