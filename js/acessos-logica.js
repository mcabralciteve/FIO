// Acessos por módulo — fase 1: o que cada pessoa tem HOJE em cada módulo, calculado a partir das regras que já existem
// (papel de Administrador, líder de equipa, diretor de departamento, gestor de projeto, marca "Acesso ao CRM").
// Nada aqui altera permissões: serve para ver tudo numa só matriz. Os níveis só se escolhem à mão onde já havia uma marca
// (Comercial); nos outros módulos resultam do papel/cargo e passam a escolher-se nas fases seguintes.
// Lógica pura (sem ecrã nem rede) para se poder testar.
const AcessosLogica = {
  // Ordem do menu do FIO.
  MODULOS: [
    { id: 'comercial', nome: 'Comercial' },
    { id: 'observatorio', nome: 'Observatório I&D' },   // Interesses e Calls de I&D; escondido por omissão (só o Administrador)
    { id: 'planeamento', nome: 'Projetos' },   // o id fica 'planeamento' (guardado na base); o nome visível é Projetos
    { id: 'equipa', nome: 'Equipa' },
    { id: 'horas', nome: 'Horas' },
    { id: 'financeiro', nome: 'Financeiro' },
    { id: 'viaturas', nome: 'Viaturas' },
    { id: 'ativos', nome: 'Ativos' },
    { id: 'configuracoes', nome: 'Configurações' }
  ],
  // Do mais baixo para o mais alto.
  NIVEIS: ['nao', 'ver', 'editar', 'gerir'],
  ROTULO_NIVEL: { nao: 'Sem acesso', ver: 'Ver', editar: 'Editar', gerir: 'Gerir' },
  // Módulos cujo nível se pode escolher já: Comercial (marca na ficha da pessoa) e Ativos (exceção guardada em
  // `acessos_modulo`, que a base de dados já respeita — supabase/acessos_modulo.sql + acessos_modulo_ativar.sql).
  EDITAVEIS: ['comercial', 'observatorio', 'planeamento', 'equipa', 'horas', 'financeiro', 'viaturas', 'ativos'],
  // Módulos cuja exceção se guarda em `acessos_modulo`. No Comercial só conta a exceção «Gerir» (ver/editar vêm das marcas da ficha);
  // em Planeamento, Equipa, Horas e Viaturas a exceção serve para dar «Gerir» (configurar o módulo).
  COM_EXCECAO: ['comercial', 'observatorio', 'planeamento', 'equipa', 'horas', 'financeiro', 'viaturas', 'ativos'],

  nomeModulo(id) { return (this.MODULOS.find(m => m.id === id) || {}).nome || id; },
  rotuloNivel(n) { return this.ROTULO_NIVEL[n] || ''; },
  maiorQue(a, b) { return this.NIVEIS.indexOf(a) > this.NIVEIS.indexOf(b); },

  // Mesmo critério de PessoasLogica.acessoCrm: o papel na conta manda; sem conta vale o campo "acesso" da pessoa.
  ehAdmin(r, estado) {
    const perfil = (estado.utilizadores || []).find(u => u.recursoId === r.id);
    return ((perfil && perfil.papel) || r.acesso) === 'admin';
  },
  ehDiretor(r, estado) { return (estado.departamentos || []).some(d => d.diretorId === r.id); },
  ehLider(r, estado) { return (estado.equipas || []).some(e => e.liderId === r.id); },
  ehGestor(r, estado, pessoasLogica) {
    return Object.values(estado.projetos || {}).some(p => pessoasLogica.ehGestorDoProjeto(p, r.id));
  },

  // Exceção guardada para esta pessoa neste módulo (estado.acessosModulo = [{ recursoId, modulo, nivel }]) ou null.
  excecaoDe(modulo, r, estado) {
    const x = (estado.acessosModulo || []).find(a => a.recursoId === r.id && a.modulo === modulo);
    return x && this.NIVEIS.includes(x.nivel) ? x.nivel : null;
  },
  // { nivel, via, editavel } de UMA pessoa num módulo. via = de onde vem ('Administrador', 'cargo', 'gestor de projeto',
  // 'atribuído', 'todos'…); '' quando não tem acesso.
  nivelDe(modulo, r, estado, pessoasLogica) {
    const admin = this.ehAdmin(r, estado);
    const diretor = this.ehDiretor(r, estado), lider = this.ehLider(r, estado), gestor = this.ehGestor(r, estado, pessoasLogica);
    const editavel = this.EDITAVEIS.includes(modulo);
    const res = (nivel, via) => ({ nivel, via: nivel === 'nao' ? '' : via, editavel });
    if (admin) return res('gerir', 'Administrador');
    const exG = this.COM_EXCECAO.includes(modulo) ? this.excecaoDe(modulo, r, estado) : null;
    if (exG && (modulo !== 'comercial' || exG === 'gerir')) return res(exG, 'atribuído');
    switch (modulo) {
      case 'comercial': {
        const via = pessoasLogica.acessoCrm(r, estado);
        if (!via) return res('nao', '');
        return res(pessoasLogica.nivelCrm(r, estado), via === 'cargo' ? (diretor ? 'diretor' : 'líder de equipa') : 'atribuído');
      }
      case 'planeamento':
        return diretor || gestor ? res('editar', diretor ? 'diretor' : 'gestor de projeto') : res('ver', 'todos');
      // Equipa = avaliar a capacidade das equipas que se lidera/dirige/gere (o âmbito segue a organização). As ausências pessoais e os
      // feriados ficam para todos, por isso não dependem deste nível.
      case 'equipa':
        return diretor || lider || gestor ? res('ver', diretor ? 'diretor' : lider ? 'líder de equipa' : 'gestor de projeto') : res('nao', '');
      case 'horas': return res('editar', 'todos');
      case 'viaturas': return res('editar', 'todos');
      // Financeiro = Acompanhamento e Previsão. Por omissão só diretores de departamento (veem a organização toda) e líderes de área
      // (veem o departamento da sua área); quem tem só o Comercial NÃO entra (a Faturação vive em Projetos). O Administrador pode dar
      // ou tirar a cada pessoa. «Gerir» dá sempre a empresa toda.
      case 'financeiro': {
        if (diretor) return res('ver', 'diretor');
        if (lider) return res('ver', 'líder de equipa');
        return res('nao', '');
      }
      case 'ativos': return diretor ? res('editar', 'diretor') : res('nao', '');
      // Observatório I&D: ninguém o tem por cargo — só o Administrador e quem o recebe (exceção guardada acima). Ver / Editar / Gerir.
      case 'observatorio': return res('nao', '');
      case 'configuracoes': return res('nao', '');
      default: return res('nao', '');
    }
  },

  // Matriz: uma linha por pessoa com o nível em cada módulo. Quem já saiu da empresa fica sem acesso a tudo.
  matriz(estado, pessoasLogica, hojeISO) {
    return (estado.recursos || []).map(r => {
      const inativa = pessoasLogica.estaInativo(r, hojeISO);
      const niveis = {};
      this.MODULOS.forEach(m => {
        niveis[m.id] = inativa ? { nivel: 'nao', via: '', editavel: false } : this.nivelDe(m.id, r, estado, pessoasLogica);
      });
      return { recurso: r, inativa, semConta: !r.authUserId, niveis };
    });
  },

  // Quantas pessoas (ainda na empresa e com conta) têm acesso a cada módulo, e quantas em cada nível.
  resumo(linhas) {
    const out = {};
    this.MODULOS.forEach(m => {
      const c = { nao: 0, ver: 0, editar: 0, gerir: 0 };
      linhas.forEach(l => { if (!l.inativa && !l.semConta) c[l.niveis[m.id].nivel] += 1; });
      c.total = c.ver + c.editar + c.gerir;
      out[m.id] = c;
    });
    return out;
  },

  // Filtro da matriz. f = { texto, departamentoId, equipaId, modulo, nivel }: "modulo" + "nivel" (ou só "modulo" = quem tem
  // algum acesso a ele). 'estado' = 'na-empresa' (por omissão) | 'todos'.
  filtrar(linhas, estado, f, pessoasLogica) {
    f = f || {};
    const texto = pessoasLogica._norm(f.texto);
    const equipaDe = id => (estado.equipas || []).find(e => e.id === id) || null;
    return linhas.filter(l => {
      const r = l.recurso;
      if (f.estado !== 'todos' && l.inativa) return false;
      if (texto && !pessoasLogica._norm(r.nome).includes(texto) && !pessoasLogica._norm(r.email).includes(texto)) return false;
      if (f.equipaId && (f.equipaId === '__sem' ? !!r.equipaId : r.equipaId !== f.equipaId)) return false;
      if (f.departamentoId) { const e = equipaDe(r.equipaId); if (!e || e.departamentoId !== f.departamentoId) return false; }
      if (f.modulo) {
        const n = (l.niveis[f.modulo] || {}).nivel || 'nao';
        if (f.nivel ? n !== f.nivel : n === 'nao') return false;
      }
      return true;
    });
  },

  // Para o ecrã: o que gravar na tabela de exceções quando se escolhe um nível de Ativos ou Financeiro. Devolve { nivel } (guardar essa
  // exceção) ou { nivel: null } (apagar a exceção: o nível escolhido é o que a pessoa já teria pelo cargo) ou { erro }.
  excecaoParaGravar(modulo, r, estado, pessoasLogica, nivel) {
    if (!this.COM_EXCECAO.includes(modulo)) return { erro: 'Este módulo ainda não se escolhe aqui.' };
    if (!this.NIVEIS.includes(nivel)) return { erro: 'Nível inválido.' };
    if (this.ehAdmin(r, estado)) return { erro: 'O Administrador tem sempre acesso total.' };
    if (modulo === 'comercial') return { nivel: nivel === 'gerir' ? 'gerir' : null };   // ver/editar/sem acesso vêm das marcas da ficha
    const padrao = this.nivelDe(modulo, r, Object.assign({}, estado, { acessosModulo: [] }), pessoasLogica).nivel;
    return { nivel: nivel === padrao ? null : nivel };
  },

  // Para o ecrã: o que gravar quando se escolhe um nível do Comercial. Devolve { acesso, soVer } (marcas da ficha) ou
  // { erro }. Pelo cargo o acesso já existe: só muda o "Só ver"; o Administrador não se altera.
  marcasComercial(r, estado, pessoasLogica, nivel) {
    const via = pessoasLogica.acessoCrm(r, estado);
    if (via === 'admin') return { erro: 'O Administrador tem sempre acesso total.' };
    if (nivel === 'nao') return via === 'cargo' ? { erro: 'Quem é líder ou diretor tem sempre acesso ao Comercial; escolhe Ver ou Editar.' } : { acesso: false, soVer: false };
    if (nivel !== 'ver' && nivel !== 'editar') return { erro: 'Nível inválido.' };
    return { acesso: via === 'cargo' ? !!r.crmAcesso : true, soVer: nivel === 'ver' };
  }
};
if (typeof module !== 'undefined') module.exports = AcessosLogica;
