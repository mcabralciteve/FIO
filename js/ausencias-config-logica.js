// Configurações → Ausências: regras puras dos feriados de cada ano e dos tipos de ausência (testes em
// tests/ausencias-config-logica.test.js).
//
// Tipos de ausência: Férias é fixo (tem o registo anual e o mapa para os RH). Os outros são as linhas de tipos_trabalho com
// "Cria ausência", as mesmas do Registo do Dia. Baixa, Formação e Outro existem sempre: enquanto não houver uma linha com esse
// nome usam-se os valores de origem, e a primeira alteração cria a linha. Uma ausência guarda o NOME do tipo, por isso um
// tipo em uso não muda de nome nem se elimina: desliga-se ("Disponível") e cria-se outro.
const AusConfigLogica = {
  PADRAO: [{ nome: 'Baixa', cor: '#7c3aed' }, { nome: 'Formação', cor: '#c2410c' }, { nome: 'Outro', cor: '#64748b' }],
  _n(s) { return String(s || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); },
  ehFerias(nome) { return this._n(nome).includes('feria'); },
  ehPadrao(nome) { return this.PADRAO.some(p => this._n(p.nome) === this._n(nome)); },

  // [{ id (null = ainda sem linha própria), nome, cor, ativo, fixo, padrao }], com Férias primeiro.
  tipos(tiposTrabalho) {
    const vistos = new Set(), linhas = (tiposTrabalho || []).filter(t => t.criaAusencia && this._n(t.nome) && !this.ehFerias(t.nome))
      .sort((a, b) => (a.ordem || 0) - (b.ordem || 0)).filter(t => !vistos.has(this._n(t.nome)) && vistos.add(this._n(t.nome)));
    const item = (t, padrao) => ({ id: t.id || null, nome: t.nome, cor: t.cor || '#64748b', ativo: t.ativo !== false, fixo: false, padrao });
    return [{ id: null, nome: 'Férias', cor: '', ativo: true, fixo: true, padrao: true },
      ...this.PADRAO.map(p => item(linhas.find(t => this._n(t.nome) === this._n(p.nome)) || p, true)),
      ...linhas.filter(t => !this.ehPadrao(t.nome)).map(t => item(t, false))];
  },
  // O tipo da lista a que pertence uma ausência: pelo nome; se já não existir (nomes antigos), pela palavra que contém.
  tipoDe(nome, lista) {
    const n = this._n(nome), acha = x => lista.find(t => this._n(t.nome) === this._n(x));
    return acha(nome) || (this.ehFerias(nome) ? lista[0] : acha(n.includes('baixa') ? 'Baixa' : n.includes('forma') ? 'Formação' : 'Outro'));
  },
  // Usado numa ausência (mesmo recusada) ou em horas registadas com este tipo.
  emUso(tipo, ausencias, registos) {
    return (ausencias || []).some(a => this._n(a.tipo) === this._n(tipo.nome)) || (!!tipo.id && (registos || []).some(r => r.tipoTrabalhoId === tipo.id));
  },
  // '' se o nome serve; senão, o aviso. "todos" = os tipos da lista e os restantes tipos de trabalho.
  erroNome(nome, todos, idAtual) {
    const n = this._n(nome);
    if (!n) return 'Indica o nome do tipo de ausência.';
    if (this.ehFerias(nome)) return 'As Férias já existem e são fixas. Escolhe outro nome.';
    if ((todos || []).some(t => this._n(t.nome) === n && !(idAtual && t.id === idAtual))) return 'Já existe um tipo com esse nome.';
    return '';
  },
  // Cor do texto por cima da cor do tipo: branco, ou escuro se a cor for clara.
  corTexto(cor) {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(cor || '');
    if (!m) return '#ffffff';
    const [r, g, b] = m.slice(1).map(x => { const v = parseInt(x, 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? '#1b2733' : '#ffffff';
  },

  // ---------- Feriados ----------
  NACIONAIS: [['01-01', 'Ano Novo'], ['04-25', 'Dia da Liberdade'], ['05-01', 'Dia do Trabalhador'], ['06-10', 'Dia de Portugal'], ['08-15', 'Assunção de Nossa Senhora'],
    ['10-05', 'Implantação da República'], ['11-01', 'Dia de Todos os Santos'], ['12-01', 'Restauração da Independência'], ['12-08', 'Imaculada Conceição'], ['12-25', 'Natal']],
  // Dias que andam com a Páscoa. O Domingo de Páscoa não entra (já não é dia útil).
  MOVEIS: [[-2, 'Sexta-feira Santa'], [60, 'Corpo de Deus']],
  // Domingo de Páscoa (calendário gregoriano, algoritmo de Meeus/Jones/Butcher).
  pascoa(ano) {
    const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4, g = Math.floor((8 * b + 13) / 25);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
    return new Date(Date.UTC(ano, Math.floor(n / 31) - 1, n % 31 + 1)).toISOString().slice(0, 10);
  },
  _mais(iso, n) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); },
  doAno(feriados, ano) { return (feriados || []).filter(f => String(f.data).startsWith(ano + '-')).sort((a, b) => a.data.localeCompare(b.data)); },
  // Os anos com feriados, mais o atual e o seguinte.
  anos(feriados, anoAtual) {
    return [...new Set([...(feriados || []).map(f => Number(String(f.data).slice(0, 4))).filter(a => a > 1900), anoAtual, anoAtual + 1])].sort((a, b) => a - b);
  },
  // O que falta num ano: os nacionais e as datas próprias do ano anterior (as que andam com a Páscoa mudam com ela, ex.: Carnaval).
  // Devolve [{ data, descricao, origem: 'nacional' | 'calculada' | 'anterior' }], por data.
  proposta(ano, feriados) {
    const p = this.pascoa(ano), pAntes = this.pascoa(ano - 1), out = new Map();
    const por = (data, descricao, origem) => { if (!out.has(data)) out.set(data, { data, descricao, origem }); };
    this.NACIONAIS.forEach(([md, d]) => por(`${ano}-${md}`, d, 'nacional'));
    this.MOVEIS.forEach(([n, d]) => por(this._mais(p, n), d, 'calculada'));
    const moveisAntes = new Map([[this._mais(pAntes, -47), -47], [pAntes, null], [this._mais(pAntes, 1), 1], ...this.MOVEIS.map(([n]) => [this._mais(pAntes, n), null])]);
    this.doAno(feriados, ano - 1).forEach(f => {
      const md = f.data.slice(5);
      if (this.NACIONAIS.some(x => x[0] === md) || md === '02-29') return;
      if (moveisAntes.has(f.data)) { const n = moveisAntes.get(f.data); if (n !== null) por(this._mais(p, n), f.descricao, 'calculada'); return; }
      por(`${ano}-${md}`, f.descricao, 'anterior');
    });
    const ja = new Set(this.doAno(feriados, ano).map(f => f.data));
    return [...out.values()].filter(x => !ja.has(x.data)).sort((a, b) => a.data.localeCompare(b.data));
  }
};
if (typeof module !== 'undefined') module.exports = AusConfigLogica;
