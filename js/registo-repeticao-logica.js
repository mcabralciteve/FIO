// Registo de horas com repetição — lógica pura, sem DOM nem rede.
// Dado um período (De/Até) e as horas por dia, planeia um registo por cada dia útil disponível da
// pessoa. Nada é gravado aqui: devolve as linhas para a pré-visualização, onde a pessoa ajusta
// horas, tira dias ou inclui os que ficaram de fora, antes de confirmar. Cada linha vira um registo
// normal e independente (editável e eliminável à parte).
const RegistoRepeticao = {
  MAX_DIAS: 370,        // um ano de calendário, com folga — evita um "Até" escrito com o ano errado
  HORAS_DIA: 8,

  _parse(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(d.getTime()) ? null : d;
  },
  _iso(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  },

  // Períodos de atalho. 'semana': da data indicada até à sexta-feira dessa semana (se a data já for
  // sábado ou domingo, a semana seguinte). 'mes': da data indicada ao último dia do mês.
  atalhoPeriodo(tipo, deISO) {
    const d = this._parse(deISO);
    if (!d) return null;
    if (tipo === 'semana') {
      let dow = d.getDay();                               // 0 = domingo … 6 = sábado
      const ini = new Date(d);
      if (dow === 6) ini.setDate(ini.getDate() + 2);
      else if (dow === 0) ini.setDate(ini.getDate() + 1);
      dow = ini.getDay();
      const fim = new Date(ini);
      fim.setDate(fim.getDate() + (5 - dow));
      return { de: this._iso(ini), ate: this._iso(fim) };
    }
    if (tipo === 'mes') {
      const fim = new Date(d.getFullYear(), d.getMonth() + 1, 0);
      return { de: this._iso(d), ate: this._iso(fim) };
    }
    return null;
  },

  // opts: { de, ate, horas, bloqueio(iso) → '' ou motivo (fim de semana, feriado, ausência),
  //         existentes: Map data → horas já registadas por esta pessoa nesta tarefa/tipo,
  //         horasDia: Map data → total de horas da pessoa nesse dia (todos os registos) }
  // Devolve { linhas, bloqueados } ou { erro }.
  planear({ de, ate, horas, bloqueio, existentes, horasDia }) {
    const ini = this._parse(de), fim = this._parse(ate);
    if (!ini || !fim) return { erro: 'Indica o período (De/Até).' };
    if (ini > fim) return { erro: 'A data "De" não pode ser depois da data "Até".' };
    if (!(horas > 0) || horas > 24) return { erro: 'Indica as horas por dia (entre 0,25 e 24).' };
    const dias = Math.round((fim - ini) / 86400000) + 1;
    if (dias > this.MAX_DIAS) return { erro: 'O período não pode passar de um ano.' };
    const jaTem = existentes || new Map();
    const totais = horasDia || new Map();
    const linhas = [], bloqueados = [];
    for (let d = new Date(ini); d <= fim; d.setDate(d.getDate() + 1)) {
      const iso = this._iso(d);
      const motivo = bloqueio ? bloqueio(iso) : '';
      if (motivo) {
        // Fins de semana não são "dias perdidos" — só se contam os feriados e ausências.
        if (d.getDay() !== 0 && d.getDay() !== 6) bloqueados.push({ data: iso, motivo });
        continue;
      }
      const existente = jaTem.has(iso) ? jaTem.get(iso) : null;
      const totalAntes = totais.get(iso) || 0;
      linhas.push({
        data: iso,
        horas,
        marcado: existente === null,          // dias que já têm registo ficam desmarcados (sem somar às cegas)
        jaTem: existente,
        totalDiaAntes: totalAntes
      });
    }
    if (!linhas.length) return { erro: 'Não há nenhum dia útil disponível neste período (fins de semana, feriados ou ausências cobrem tudo).' };
    return { linhas, bloqueados };
  },

  // Total de horas de um dia depois de gravar esta linha (as já registadas + as novas).
  totalDepois(linha) { return Math.round(((linha.totalDiaAntes || 0) + linha.horas) * 100) / 100; },
  excedeDia(linha) { return this.totalDepois(linha) > this.HORAS_DIA; },

  // Só as linhas marcadas e com horas válidas — é o que a confirmação grava.
  selecionadas(linhas) {
    return (linhas || []).filter(l => l.marcado && l.horas > 0 && l.horas <= 24);
  },
  somaHoras(linhas) {
    return Math.round(this.selecionadas(linhas).reduce((s, l) => s + l.horas, 0) * 100) / 100;
  },

  // Reparte um total de horas pelos dias indicados, em passos de 0,25 h; a diferença de arredondamento fica no
  // último dia, para a soma dar exatamente o total. Dias que ficariam a zero não entram.
  repartir(total, dias) {
    if (!(total > 0) || !(dias || []).length) return [];
    const base = Math.floor((total / dias.length) / 0.25) * 0.25;
    return dias.map((data, i) => ({ data, horas: i < dias.length - 1 ? base : Math.round((total - base * i) * 100) / 100 })).filter(l => l.horas > 0);
  },

  // Map data → soma de horas dos registos de uma pessoa (para avisar de dias já cheios).
  horasPorDia(registos, pessoa) {
    const m = new Map();
    (registos || []).forEach(r => {
      if (r.pessoa !== pessoa || !r.data) return;
      m.set(r.data, Math.round(((m.get(r.data) || 0) + (Number(r.horas) || 0)) * 100) / 100);
    });
    return m;
  },
  // Map data → horas dos registos que correspondem (mesma tarefa, ou mesmo tipo sem projeto).
  // Com oportunidadeId (horas em candidaturas), só contam as da mesma: duas candidaturas no mesmo dia são trabalhos diferentes.
  existentesDoMesmoTrabalho(registos, { pessoa, tarefaId, tipoTrabalhoId, oportunidadeId }) {
    const m = new Map();
    (registos || []).forEach(r => {
      if (r.pessoa !== pessoa || !r.data) return;
      const igual = tarefaId
        ? r.tarefaId === tarefaId
        : (!r.tarefaId && !r.projetoIdInterno && (r.tipoTrabalhoId || null) === (tipoTrabalhoId || null) &&
          (!oportunidadeId || r.crmOportunidadeId === oportunidadeId));
      if (igual) m.set(r.data, Math.round(((m.get(r.data) || 0) + (Number(r.horas) || 0)) * 100) / 100);
    });
    return m;
  }
};

if (typeof module !== 'undefined') module.exports = RegistoRepeticao;
