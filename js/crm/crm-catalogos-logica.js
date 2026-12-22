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

  // Rótulo curto "Departamento · Serviços · Mercado" para listas e fichas (partes vazias saem). servicoIds: os da oportunidade.
  rotulo(op, departamentos, servicos, mercados, equipas, servicoIds) {
    const dep = (departamentos || []).find(d => d.id === this.departamentoDaOp(op, equipas));
    const ids = servicoIds || (op && op.servico_id ? [op.servico_id] : []);
    const nomes = ids.map(id => (servicos || []).find(x => x.id === id)).filter(Boolean).map(s => s.nome);
    const m = (mercados || []).find(x => x.id === (op && op.mercado_id));
    return [dep && dep.nome, nomes.join(', '), m && m.nome].filter(Boolean).join(' · ');
  }
};
if (typeof module !== 'undefined') module.exports = CrmCatalogosLogica;
