// Departamento, serviço(s) e mercado das oportunidades — regras puras (sem ecrã nem rede), para se poderem testar.
// As listas de serviços (por departamento) e de mercados são configuráveis pelo Administrador (supabase/crm/crm_servicos_mercados.sql).
// Os registos têm o formato da base de dados: servicos { id, departamento_id, nome, ordem, ativo }, mercados { id, nome, ordem, ativo }.
const CrmCatalogosLogica = {
  porOrdem(a, b) { return (a.ordem || 0) - (b.ordem || 0) || String(a.nome || '').localeCompare(String(b.nome || ''), 'pt'); },

  // Mercados que se podem escolher: os ativos, mais o que a oportunidade já tem (mesmo desativado, para não o perder).
  mercadosEscolhiveis(mercados, manterId) {
    return (mercados || []).filter(m => m.ativo !== false || m.id === manterId).sort(this.porOrdem);
  },
  // Serviços do departamento dado (nenhum se não houver departamento), com a mesma regra do que já está escolhido
  // (manter: um id ou vários — uma oportunidade pode ter mais de um serviço).
  servicosEscolhiveis(servicos, departamentoId, manter) {
    if (!departamentoId) return [];
    const manterIds = [].concat(manter || []);
    return (servicos || []).filter(s => s.departamento_id === departamentoId && (s.ativo !== false || manterIds.includes(s.id))).sort(this.porOrdem);
  },
  // Serviços de uma oportunidade (ids), a partir das ligações crm_oportunidade_servicos; sem ligações usa o antigo servico_id.
  servicosDaOp(ligacoes, op) {
    const ids = (ligacoes || []).filter(l => l.oportunidade_id === (op && op.id)).map(l => l.servico_id);
    if (!ids.length && op && op.servico_id) ids.push(op.servico_id);
    return Array.from(new Set(ids));
  },
  // O que mudar nas ligações para passar dos serviços atuais aos novos: { adicionar, remover } (listas de ids).
  diferencaServicos(atuais, novos) {
    const a = new Set(atuais || []), n = new Set(novos || []);
    return { adicionar: [...n].filter(x => !a.has(x)), remover: [...a].filter(x => !n.has(x)) };
  },
  // Mercado que a oportunidade herda da conta ('' se a conta não tem ou o mercado já não existe).
  mercadoHerdado(conta, mercados) {
    const id = conta && conta.mercado_id;
    return id && (mercados || []).some(m => m.id === id) ? id : '';
  },
  // Mercado da conta, ao nome (para listas e fichas).
  nomeMercado(conta, mercados) {
    const m = conta && conta.mercado_id ? (mercados || []).find(x => x.id === conta.mercado_id) : null;
    return m ? m.nome : '';
  },
  // Todos os serviços de um departamento (ativos ou não), para o editor.
  servicosDoDepartamento(servicos, departamentoId) {
    return (servicos || []).filter(s => s.departamento_id === departamentoId).sort(this.porOrdem);
  },

  // Departamento de uma oportunidade: o escolhido; as antigas (sem escolha) usam o da equipa/área responsável.
  departamentoDaOp(op, equipas) {
    if (op && op.departamento_id) return op.departamento_id;
    const e = op && op.equipa_id ? (equipas || []).find(x => x.id === op.equipa_id) : null;
    return (e && e.departamentoId) || '';
  },

  // Ao escolher a Área: se o departamento ainda está por escolher, passa a ser o da área (que pertence a um departamento). Se já
  // havia um departamento, mantém-se — quem escolhe a área só vê as áreas desse departamento, e o que já estava não se troca à força.
  departamentoAoEscolherArea(departamentoAtual, equipaId, equipas) {
    if (departamentoAtual) return departamentoAtual;
    return this.departamentoDaOp({ equipa_id: equipaId }, equipas);
  },

  // Ao mudar de departamento, a Área (opcional) só se mantém se pertencer ao novo; sem departamento, mantém-se.
  areaAposMudarDepartamento(equipas, equipaId, departamentoId) {
    if (!equipaId || !departamentoId) return equipaId || '';
    const e = (equipas || []).find(x => x.id === equipaId);
    return e && e.departamentoId === departamentoId ? equipaId : '';
  },

  // Ao mudar de departamento, o serviço só se mantém se pertencer ao novo.
  servicoAposMudarDepartamento(servicos, servicoId, departamentoId) {
    const s = (servicos || []).find(x => x.id === servicoId);
    return s && s.departamento_id === departamentoId ? servicoId : '';
  },
  // Áreas (equipas) que se podem escolher para o departamento; sem departamento, todas. A já escolhida mantém-se sempre.
  areasDoDepartamento(equipas, departamentoId, manterId) {
    return (equipas || []).filter(e => !departamentoId || e.departamentoId === departamentoId || e.id === manterId)
      .slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
  },

  // Validação ao guardar. Só se exige nas oportunidades novas (as antigas ficam como estão até alguém as completar) e só quando
  // há mesmo o que escolher: sem serviços ativos no departamento, ou sem mercados ativos, o campo não é obrigatório.
  // c: { departamentoId, servicoIds (vários) ou servicoId (um), mercadoId }. Devolve '' se está bem, ou a mensagem de erro.
  validar(c, servicos, mercados, ehNova) {
    const dep = c.departamentoId || '', merc = c.mercadoId || '';
    const ids = Array.isArray(c.servicoIds) ? c.servicoIds.filter(Boolean) : (c.servicoId ? [c.servicoId] : []);
    for (const serv of ids) {
      const s = (servicos || []).find(x => x.id === serv);
      if (!s) return 'Um dos serviços escolhidos já não existe.';
      if (s.departamento_id !== dep) return 'Os serviços têm de ser do departamento escolhido.';
    }
    if (merc && !(mercados || []).some(m => m.id === merc)) return 'O mercado escolhido já não existe.';
    if (!ehNova) return '';
    if (!dep) return 'Escolhe o departamento.';
    if (!ids.length && this.servicosEscolhiveis(servicos, dep).length) return 'Escolhe pelo menos um serviço.';
    if (!merc && this.mercadosEscolhiveis(mercados).length) return 'Escolhe o mercado.';
    return '';
  },

  // Quantas oportunidades usam cada valor (para o editor mostrar os usos e impedir apagar o que está em uso).
  usos(oportunidades, campo, id) { return (oportunidades || []).filter(o => o[campo] === id).length; },
  // Quantas oportunidades têm este serviço (ligações; mais as antigas só com servico_id e sem ligações).
  usosServico(oportunidades, ligacoes, id) {
    const ops = new Set((ligacoes || []).filter(l => l.servico_id === id).map(l => l.oportunidade_id));
    (oportunidades || []).forEach(o => { if (o.servico_id === id && !(ligacoes || []).some(l => l.oportunidade_id === o.id)) ops.add(o.id); });
    return ops.size;
  },

  // Nome acabado de escrever no editor: aparado; vazio ou repetido (na mesma lista, sem maiúsculas) não é válido.
  nomeValido(nome, existentes, ignorarId) {
    const n = String(nome || '').trim();
    if (!n) return { ok: false, erro: 'O nome não pode ficar vazio.' };
    const igual = (existentes || []).find(x => x.id !== ignorarId && String(x.nome).trim().toLowerCase() === n.toLowerCase());
    if (igual) return { ok: false, erro: `Já existe "${igual.nome}" nesta lista.` };
    return { ok: true, nome: n };
  },
  proximaOrdem(lista) { return (lista || []).reduce((m, x) => Math.max(m, x.ordem || 0), -1) + 1; },
  // Trocar a posição de um item com o vizinho (dir -1 sobe, 1 desce). Devolve as linhas cuja ordem mudou, já com a ordem nova.
  mover(lista, id, dir) {
    const l = (lista || []).slice().sort(this.porOrdem);
    const i = l.findIndex(x => x.id === id), j = i + dir;
    if (i < 0 || j < 0 || j >= l.length) return [];
    [l[i], l[j]] = [l[j], l[i]];
    return l.map((x, k) => (x.ordem !== k ? Object.assign({}, x, { ordem: k }) : null)).filter(Boolean);
  },

  // ============================ Estimativa: departamentos/áreas afetados e valor por linha ============================
  // Linha: { id, departamento_id, equipa_id (ou null = só o departamento), valor, ordem } — formato de crm_oportunidade_estimativa
  // (supabase/crm/crm_oportunidade_estimativa.sql). Sem esse SQL, a oportunidade continua com um departamento e uma área.

  // As linhas de uma oportunidade, por ordem; sem linhas, uma só vinda do departamento/área/valor que a oportunidade já tinha.
  linhasDaOp(linhas, op, equipas) {
    const doOp = (linhas || []).filter(l => l.oportunidade_id === (op && op.id)).sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
    if (doOp.length) return doOp.map(l => ({ id: l.id, departamento_id: l.departamento_id, equipa_id: l.equipa_id || null, valor: Number(l.valor) || 0, ordem: l.ordem || 0 }));
    const dep = this.departamentoDaOp(op, equipas);
    return dep ? [{ id: null, departamento_id: dep, equipa_id: (op && op.equipa_id) || null, valor: Number(op && op.valor_estimado) || 0, ordem: 0 }] : [];
  },
  // Valor estimado da oportunidade = soma das linhas (em cêntimos, para não acumular erros de vírgula flutuante).
  totalEstimativa(linhas) {
    return Math.round((linhas || []).reduce((s, l) => s + Math.round((Number(l.valor) || 0) * 100), 0)) / 100;
  },
  // Valor escrito à mão na lista de oportunidades: as linhas da estimativa a gravar para a soma bater certo. Só há resposta com uma
  // única linha (fica com o valor); com várias não se sabe como repartir (null: altera-se na ficha) e sem linhas não há nada a acertar.
  linhasComValor(linhas, valor) {
    return (linhas || []).length === 1 ? [Object.assign({}, linhas[0], { valor: Number(valor) || 0 })] : null;
  },
  // Departamento e área «principais» (os gravados em crm_oportunidades.departamento_id / equipa_id): os da linha de maior valor
  // (a primeira, se empatam). Sem linhas: nada.
  principal(linhas) {
    const com = (linhas || []).filter(l => l.departamento_id);
    if (!com.length) return { departamentoId: '', equipaId: '' };
    const p = com.reduce((m, l) => ((Number(l.valor) || 0) > (Number(m.valor) || 0) ? l : m), com[0]);
    return { departamentoId: p.departamento_id, equipaId: p.equipa_id || '' };
  },
  // Departamentos envolvidos, sem repetir, pela ordem das linhas.
  departamentosDe(linhas) {
    return Array.from(new Set((linhas || []).map(l => l.departamento_id).filter(Boolean)));
  },
  // Serviços que se podem escolher para vários departamentos: os de cada um, pela ordem dos departamentos (os já escolhidos mantêm-se).
  servicosEscolhiveisDeps(servicos, departamentoIds, manter) {
    return (departamentoIds || []).reduce((out, d) => out.concat(this.servicosEscolhiveis(servicos, d, manter)), []);
  },
  // Ao mudar os departamentos, os serviços só se mantêm se forem de um deles.
  servicosAposMudarDepartamentos(servicos, servicoIds, departamentoIds) {
    return (servicoIds || []).filter(id => { const s = (servicos || []).find(x => x.id === id); return s && (departamentoIds || []).includes(s.departamento_id); });
  },
  // O que mudar na tabela para passar das linhas atuais às novas: { adicionar, atualizar, remover }. Uma linha nova não tem id (ou
  // tem um que ainda não existe); as que mudam de departamento, área, valor ou ordem vão em atualizar; as que desaparecem, em remover.
  diferencaEstimativa(atuais, novas) {
    const A = new Map((atuais || []).filter(l => l.id).map(l => [l.id, l]));
    const ids = new Set();
    const adicionar = [], atualizar = [];
    (novas || []).forEach((l, i) => {
      const n = { id: l.id, departamento_id: l.departamento_id, equipa_id: l.equipa_id || null, valor: Math.round((Number(l.valor) || 0) * 100) / 100, ordem: i };
      if (!l.id || !A.has(l.id)) { adicionar.push(n); return; }
      ids.add(l.id);
      const a = A.get(l.id);
      if (a.departamento_id !== n.departamento_id || (a.equipa_id || null) !== n.equipa_id || (Number(a.valor) || 0) !== n.valor || (a.ordem || 0) !== n.ordem) atualizar.push(n);
    });
    return { adicionar, atualizar, remover: [...A.keys()].filter(id => !ids.has(id)) };
  },
  // Validação ao guardar a Estimativa. c: { linhas, servicoIds, mercadoId }. Como em validar(): só se exige nas oportunidades novas
  // (e só quando há mesmo o que escolher). Devolve '' se está bem, ou a mensagem de erro.
  validarEstimativa(c, servicos, mercados, equipas, ehNova) {
    const linhas = c.linhas || [], merc = c.mercadoId || '';
    const incompleta = linhas.some(l => !l.departamento_id && (l.equipa_id || Number(l.valor) > 0));
    if (incompleta) return 'Escolhe o departamento em cada linha da estimativa.';
    const cheias = linhas.filter(l => l.departamento_id);
    if (cheias.some(l => !(Number(l.valor) >= 0))) return 'O valor de cada linha tem de ser zero ou mais.';
    const chaves = cheias.map(l => l.departamento_id + '|' + (l.equipa_id || ''));
    if (new Set(chaves).size !== chaves.length) return 'Há linhas repetidas na estimativa (mesmo departamento e mesma área).';
    for (const l of cheias) {
      if (!l.equipa_id) continue;
      const e = (equipas || []).find(x => x.id === l.equipa_id);
      if (!e) return 'Uma das áreas escolhidas já não existe.';
      if (e.departamentoId !== l.departamento_id) return `A área ${e.nome} não pertence ao departamento escolhido.`;
    }
    // A área é obrigatória em cada linha (nas oportunidades novas; as antigas, criadas só com departamento, guardam-se como estão).
    if (ehNova && cheias.some(l => !l.equipa_id)) return 'Escolhe a área em cada linha da estimativa.';
    const deps = this.departamentosDe(cheias);
    const ids = (c.servicoIds || []).filter(Boolean);
    for (const serv of ids) {
      const s = (servicos || []).find(x => x.id === serv);
      if (!s) return 'Um dos serviços escolhidos já não existe.';
      if (!deps.includes(s.departamento_id)) return 'Os serviços têm de ser de um dos departamentos da estimativa.';
    }
    if (merc && !(mercados || []).some(m => m.id === merc)) return 'O mercado escolhido já não existe.';
    if (!ehNova) return '';
    if (!deps.length) return 'Indica pelo menos um departamento na estimativa.';
    if (!ids.length && deps.some(d => this.servicosEscolhiveis(servicos, d).length)) return 'Escolhe pelo menos um serviço.';
    if (!merc && this.mercadosEscolhiveis(mercados).length) return 'Escolhe o mercado.';
    return '';
  },
  // As partes de uma oportunidade, para repartir o seu valor (Previsão, Capacidade, Forecast): uma por área da Estimativa (linhas da
  // mesma área somam-se), cada uma com a fração do valor (soma 1: a proporção dos valores das linhas; em partes iguais se todos forem 0).
  // Uma linha só com departamento (antigas) é uma parte «por atribuir» desse departamento (equipaId ''). Sem Estimativa: uma só parte,
  // a da área/departamento que a oportunidade já tinha. [{ equipaId, deptId, fracao }]
  // Havendo orçamento (areasOrc: [{ equipa_id, valor }] das áreas do orçamento que dá o valor da proposta) com o preço de TODAS as
  // áreas calculado, as partes são as do orçamento (a proporção dos preços das áreas); a Estimativa só vale até haver orçamento.
  partesDaOp(linhas, op, equipas, areasOrc) {
    if (areasOrc && areasOrc.length && areasOrc.every(a => typeof a.valor === 'number' && isFinite(a.valor)) && areasOrc.reduce((s, a) => s + a.valor, 0) > 0) {
      const mapa = new Map();
      areasOrc.forEach(a => {
        const eq = a.equipa_id ? (equipas || []).find(x => x.id === a.equipa_id) : null;
        const p = mapa.get(a.equipa_id || '') || { equipaId: a.equipa_id || '', deptId: (eq && eq.departamentoId) || '', valor: 0 };
        p.valor += a.valor; mapa.set(a.equipa_id || '', p);
      });
      const soma = areasOrc.reduce((s, a) => s + a.valor, 0);
      return [...mapa.values()].map(p => ({ equipaId: p.equipaId, deptId: p.deptId, fracao: p.valor / soma }));
    }
    const ls = this.linhasDaOp(linhas, op, equipas);
    if (!ls.length) return [{ equipaId: (op && op.equipa_id) || '', deptId: this.departamentoDaOp(op, equipas) || '', fracao: 1 }];
    const mapa = new Map();
    ls.forEach(l => {
      const k = l.equipa_id ? 'e:' + l.equipa_id : 'd:' + l.departamento_id;
      const eq = l.equipa_id ? (equipas || []).find(x => x.id === l.equipa_id) : null;
      const p = mapa.get(k) || { equipaId: l.equipa_id || '', deptId: l.departamento_id || (eq && eq.departamentoId) || '', valor: 0 };
      p.valor += Number(l.valor) || 0;
      mapa.set(k, p);
    });
    const partes = [...mapa.values()], soma = partes.reduce((s, p) => s + p.valor, 0);
    return partes.map(p => ({ equipaId: p.equipaId, deptId: p.deptId, fracao: soma > 0 ? p.valor / soma : 1 / partes.length }));
  },
  // Áreas da estimativa, para pré-preencher o orçamento: as áreas (equipas) escolhidas, pela ordem das linhas, sem repetir.
  areasParaOrcamento(linhas) {
    return Array.from(new Set((linhas || []).map(l => l.equipa_id).filter(Boolean)));
  },

  // Rótulo curto "Departamento · Serviços · Mercado" para listas e fichas (partes vazias saem). servicoIds: os da oportunidade.
  // linhas (opcional): as da estimativa — com vários departamentos, mostra-os todos.
  rotulo(op, departamentos, servicos, mercados, equipas, servicoIds, linhas) {
    const depIds = linhas && linhas.length ? this.departamentosDe(linhas) : [this.departamentoDaOp(op, equipas)];
    const deps = depIds.map(id => (departamentos || []).find(d => d.id === id)).filter(Boolean).map(d => d.nome).join(' + ');
    const ids = servicoIds || (op && op.servico_id ? [op.servico_id] : []);
    const nomes = ids.map(id => (servicos || []).find(x => x.id === id)).filter(Boolean).map(s => s.nome);
    const m = (mercados || []).find(x => x.id === (op && op.mercado_id));
    return [deps, nomes.join(', '), m && m.nome].filter(Boolean).join(' · ');
  }
};
if (typeof module !== 'undefined') module.exports = CrmCatalogosLogica;
