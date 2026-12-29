// Agregações puras (sem DOM, sem estado da app) do separador Financeiro: reconhecimento de
// proveito pelo método da percentagem de acabamento (POC), a partir de horas reais. Testado em
// tests/analise-financeira.test.js. Ver a conversa de desenho no histórico da app para o porquê do
// modelo (horas, não % de execução manual — dá histórico completo e automático; três curvas, não
// duas, porque "faturas" já distinguem planeado de emitido).
//
// Vocabulário (todos acumulados desde o início do projeto até ao FIM de cada mês):
//   Planeado    = soma das faturas com dataPrevista até esse mês (emitidas ou não)
//   Reconhecido = valorVendido × min(1, horas reais acumuladas ÷ horas vendidas)   — o proveito
//                 A partir do mês da data real de conclusão do projeto, o valorVendido inteiro (o que as horas não
//                 cobriram reconhece-se no fecho). Um projeto cancelado fica só com o reconhecido pelas horas.
//   Faturado    = soma das faturas emitida=true com dataEmissao até esse mês
//
// A repartição por equipa usa sempre a MESMA chave nas três curvas — a quota de horas de cada
// equipa no total de horas reais do projeto até esse mês — para os desvios continuarem a fazer
// sentido também ao nível da equipa/departamento, não só do projeto inteiro (ver a nota grande em
// App.dadosFinanceiros). Antes de haver qualquer hora lançada (horasTotal = 0), atribui-se tudo à
// equipa própria do projeto (equipaIdProjeto) — é a única pista que existe nessa fase.
const AnaliseFinanceira = {
  SEM_EQUIPA: '__sem_equipa__',

  _utc(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); },
  _iso(dt) { return dt.toISOString().slice(0, 10); },

  // Todos os "AAAA-MM" de "de" a "ate" (strings ISO), inclusive, por ordem cronológica.
  mesesEntre(de, ate) {
    const out = [];
    const cursor = this._utc(de.slice(0, 7) + '-01');
    const fim = this._utc(ate);
    for (let guarda = 0; cursor <= fim && guarda < 1200; guarda++) {
      out.push(this._iso(cursor).slice(0, 7));
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
    return out;
  },
  // Último dia (ISO) do mês "AAAA-MM".
  fimDoMes(mesChave) {
    const [ano, mes] = mesChave.split('-').map(Number);
    return this._iso(new Date(Date.UTC(ano, mes, 0)));
  },

  // O que as horas ainda não reconheceram do valor vendido (0 se o projeto não tem valor e horas vendidas).
  porReconhecerPelasHoras(valorVendido, horasVendidas, horasReais) {
    if (!(valorVendido > 0) || !(horasVendidas > 0)) return 0;
    return valorVendido - valorVendido * Math.min(1, (horasReais || 0) / horasVendidas);
  },
  // A data de conclusão é a real: obrigatória e nunca no futuro. Devolve a razão da recusa, ou '' se serve.
  erroDataConclusao(data, hojeISO) {
    if (!data) return 'Indica a data em que o projeto foi concluído.';
    if (!/^20\d\d-\d\d-\d\d$/.test(data) || this._iso(this._utc(data)) !== data) return 'A data de conclusão não é válida.';
    if (data > hojeISO) return 'A data de conclusão é a data real: não pode ser no futuro.';
    return '';
  },

  // Curva mensal de UM projeto. Devolve null se não tiver orçamento de horas definido (mesmo
  // critério já usado em Portefólio/avaliarOrcamentoProjeto — "Sem orçamento de horas definido").
  //   valorVendido, horasVendidas: number
  //   equipaIdProjeto: id da equipa "dona" do projeto (fallback antes de haver horas lançadas)
  //   horas: [{ data: 'AAAA-MM-DD', equipaId, valor: horas, peso? }] — com "peso" (I&D: horas × custo/hora, ver
  //   PrevisaoLogica.pesoDaHora) a quota de cada equipa é a do peso; quanto se reconhece continua a vir das horas
  //   faturas: [{ dataPrevista, valor, emitida, dataEmissao }]
  //   meses: ['AAAA-MM', ...] por ordem cronológica (ver mesesEntre)
  //   dataConclusao: data real de conclusão — só para projetos concluídos ('' nos outros, cancelados incluídos)
  //   ocupacao: ocupação prevista de um I&D (0 a 1): cada hora registada conta como 1/ocupacao horas do orçamento
  // Devolve: { porMes: { 'AAAA-MM': { horasTotal, reconhecido, planeado, faturado, porEquipa: { equipaId: { horas, share, reconhecido, planeado, faturado } } } } }
  //   quotas: { equipaId: fração } do orçamento de horas por área (I&D), ou uma função do mês que as devolve; substitui a equipa do projeto enquanto não há horas
  curvaProjeto({ valorVendido, horasVendidas, equipaIdProjeto, horas, faturas, meses, dataConclusao, quotas, ocupacao }) {
    if (!horasVendidas) return null;
    valorVendido = valorVendido || 0;
    horas = horas || [];
    faturas = faturas || [];
    const porMes = {};
    meses.forEach(mesChave => {
      const fimM = this.fimDoMes(mesChave);
      const horasAteM = horas.filter(h => h.data <= fimM);
      const horasTotal = horasAteM.reduce((s, h) => s + (h.valor || 0), 0);
      const fechado = !!dataConclusao && dataConclusao <= fimM;
      const reconhecido = fechado ? valorVendido : valorVendido * Math.min(1, horasTotal / (ocupacao > 0 ? ocupacao : 1) / horasVendidas);
      const planeado = faturas.filter(f => f.dataPrevista && f.dataPrevista <= fimM).reduce((s, f) => s + (f.valor || 0), 0);
      const faturado = faturas.filter(f => f.emitida && f.dataEmissao && f.dataEmissao <= fimM).reduce((s, f) => s + (f.valor || 0), 0);
      const porEquipa = {};
      if (horasTotal > 0) {
        const horasPorEquipa = new Map(), pesoPorEquipa = new Map();
        let pesoTotal = 0;
        horasAteM.forEach(h => {
          const chave = h.equipaId || this.SEM_EQUIPA, peso = h.peso !== undefined ? h.peso : (h.valor || 0);
          horasPorEquipa.set(chave, (horasPorEquipa.get(chave) || 0) + (h.valor || 0));
          pesoPorEquipa.set(chave, (pesoPorEquipa.get(chave) || 0) + peso);
          pesoTotal += peso;
        });
        horasPorEquipa.forEach((horasEq, equipaId) => {
          const share = pesoTotal > 0 ? pesoPorEquipa.get(equipaId) / pesoTotal : horasEq / horasTotal;
          porEquipa[equipaId] = { horas: horasEq, share, reconhecido: reconhecido * share, planeado: planeado * share, faturado: faturado * share };
        });
      } else if (planeado || faturado || reconhecido) {
        // Ainda sem nenhuma hora lançada, mas já há faturas planeadas/emitidas (ex.: adiantamento
        // no arranque) ou o projeto foi concluído sem horas — atribui-se à equipa própria do projeto,
        // a única pista que existe nesse caso.
        Object.entries((typeof quotas === 'function' ? quotas(mesChave) : quotas) || { [equipaIdProjeto || '']: 1 }).forEach(([eq, share]) => {
          porEquipa[eq || this.SEM_EQUIPA] = { horas: 0, share, reconhecido: reconhecido * share, planeado: planeado * share, faturado: faturado * share };
        });
      }
      porMes[mesChave] = { horasTotal, reconhecido, planeado, faturado, porEquipa };
    });
    return { porMes };
  }
};
if (typeof module !== 'undefined') module.exports = AnaliseFinanceira;
