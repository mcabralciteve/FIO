// Departamento, serviço e mercado/setor das oportunidades — regras puras (sem ecrã nem rede), para se poderem testar.
// As listas de serviços (por departamento) e de mercados são configuráveis pelo Administrador (supabase/crm/crm_servicos_mercados.sql).
// Os registos têm o formato da base de dados: servicos { id, departamento_id, nome, ordem, ativo }, mercados { id, nome, ordem, ativo }.
const CrmCatalogosLogica = {
  porOrdem(a, b) { return (a.ordem || 0) - (b.ordem || 0) || String(a.nome || '').localeCompare(String(b.nome || ''), 'pt'); },

  // Mercados que se podem escolher: os ativos, mais o que a oportunidade já tem (mesmo desativado, para não o perder).
  mercadosEscolhiveis(mercados, manterId) {
    return (mercados || []).filter(m => m.ativo !== false || m.id === manterId).sort(this.porOrdem);
  },
  // Serviços do departamento dado (nenhum se não houver departamento), com a mesma regra do que já está escolhido.
  servicosEscolhiveis(servicos, departamentoId, manterId) {
    if (!departamentoId) return [];
    return (servicos || []).filter(s => s.departamento_id === departamentoId && (s.ativo !== false || s.id === manterId)).sort(this.porOrdem);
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
  // c: { departamentoId, servicoId, mercadoId }. Devolve '' se está bem, ou a mensagem de erro.
  validar(c, servicos, mercados, ehNova) {
    const dep = c.departamentoId || '', serv = c.servicoId || '', merc = c.mercadoId || '';
    if (serv) {
      const s = (servicos || []).find(x => x.id === serv);
      if (!s) return 'O serviço escolhido já não existe.';
      if (s.departamento_id !== dep) return 'O serviço tem de ser do departamento escolhido.';
    }
    if (merc && !(mercados || []).some(m => m.id === merc)) return 'O mercado escolhido já não existe.';
    if (!ehNova) return '';
    if (!dep) return 'Escolhe o departamento.';
    if (!serv && this.servicosEscolhiveis(servicos, dep).length) return 'Escolhe o serviço.';
    if (!merc && this.mercadosEscolhiveis(mercados).length) return 'Escolhe o mercado / setor.';
    return '';
  },

  // Quantas oportunidades usam cada valor (para o editor mostrar os usos e impedir apagar o que está em uso).
  usos(oportunidades, campo, id) { return (oportunidades || []).filter(o => o[campo] === id).length; },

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

  // Rótulo curto "Departamento · Serviço · Mercado" para listas e fichas (partes vazias saem).
  rotulo(op, departamentos, servicos, mercados, equipas) {
    const dep = (departamentos || []).find(d => d.id === this.departamentoDaOp(op, equipas));
    const s = (servicos || []).find(x => x.id === (op && op.servico_id));
    const m = (mercados || []).find(x => x.id === (op && op.mercado_id));
    return [dep && dep.nome, s && s.nome, m && m.nome].filter(Boolean).join(' · ');
  }
};
if (typeof module !== 'undefined') module.exports = CrmCatalogosLogica;
