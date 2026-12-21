const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../../js/crm/crm-lead-logica.js');

const etapas = [
  { id: 'e0', tipo_id: 't1', nome: 'Lead', categoria: 'aberta', ordem: 0, ativo: true, probabilidade: 5 },
  { id: 'e1', tipo_id: 't1', nome: 'Qualificada', categoria: 'aberta', ordem: 1, ativo: true, probabilidade: 10 },
  { id: 'e9', tipo_id: 't1', nome: 'Ganha', categoria: 'ganha', ordem: 2, ativo: true, probabilidade: 100 },
  { id: 'x0', tipo_id: 't2', nome: 'Perdida', categoria: 'perdida', ordem: 0, ativo: true, probabilidade: 0 }
];
const contas = [{ id: 'c1', nome: 'Têxtil do Ave, Lda.', numero_giaf: '' }, { id: 'c2', nome: 'Outra SA', numero_giaf: '123' }];
const contactos = [{ id: 'k1', conta_id: 'c1', nome: 'Ana Silva' }];
const servicos = [{ id: 's1', departamento_id: 'd1', nome: 'Ensaios', ordem: 0, ativo: true }];
const mercados = [{ id: 'm1', nome: 'Calçado', ordem: 0, ativo: true }];
const ctx = { servicos, mercados, catalogos: true };
const base = () => ({ empresa: 'Têxtil do Ave', giaf: '', contactoNome: '', contactoInfo: '', tipoId: 't1', titulo: 'Ensaio de abrasão', necessidade: 'Precisa de ensaios',
  origem: 'Evento / feira', departamentoId: 'd1', servicoId: 's1', mercadoId: 'm1', responsavelId: 'r1', meuId: 'r0', data: '2026-12-21', tipoInteracao: 'reuniao', proximoPasso: '', dataProximo: '' });
const gerador = () => { let n = 0; return () => 'id' + (++n); };

test('conta por nome: ignora maiúsculas, pontuação e "Lda"', () => {
  assert.equal(L.contaPorNome(contas, 'têxtil do ave').id, 'c1');
  assert.equal(L.contaPorNome(contas, 'TEXTIL DO AVE LDA').id, 'c1');
  assert.equal(L.contaPorNome(contas, 'Nova Empresa'), null);
  assert.equal(L.contaPorNome(contas, '  '), null);
});

test('contacto por nome só dentro da conta', () => {
  assert.equal(L.contactoPorNome(contactos, 'c1', 'ana silva').id, 'k1');
  assert.equal(L.contactoPorNome(contactos, 'c2', 'Ana Silva'), null);
});

test('separar contacto: email e telefone no mesmo campo', () => {
  assert.deepEqual(L.separarContacto('ana@x.pt'), { email: 'ana@x.pt', telefone: '' });
  assert.deepEqual(L.separarContacto('912 345 678'), { email: '', telefone: '912 345 678' });
  assert.deepEqual(L.separarContacto('ana@x.pt / +351 912345678'), { email: 'ana@x.pt', telefone: '+351 912345678' });
  assert.deepEqual(L.separarContacto('sem nada útil'), { email: '', telefone: '' });
  assert.deepEqual(L.separarContacto(''), { email: '', telefone: '' });
});

test('validar: obrigatórios, coerência e listas', () => {
  assert.equal(L.validar(base(), ctx), '');
  assert.match(L.validar({ ...base(), empresa: ' ' }, ctx), /empresa/);
  assert.match(L.validar({ ...base(), titulo: '' }, ctx), /assunto/);
  assert.match(L.validar({ ...base(), tipoId: '' }, ctx), /tipo de oportunidade/);
  assert.match(L.validar({ ...base(), contactoInfo: 'a@b.pt' }, ctx), /nome da pessoa/);
  assert.match(L.validar({ ...base(), data: '21/12/2026' }, ctx), /data do contacto/);
  assert.match(L.validar({ ...base(), dataProximo: '2026-12-30' }, ctx), /próximo passo/);
  assert.match(L.validar({ ...base(), departamentoId: '' }, ctx), /departamento/);
  assert.match(L.validar({ ...base(), servicoId: '' }, ctx), /serviço/);
  assert.match(L.validar({ ...base(), mercadoId: '' }, ctx), /mercado/);
  // sem o SQL das listas, não se pede nada disso
  assert.equal(L.validar({ ...base(), departamentoId: '', servicoId: '', mercadoId: '' }, { catalogos: false }), '');
});

test('planear: empresa já existente — reutiliza a conta e cria só o que falta, na primeira etapa do tipo', () => {
  const p = L.planear(base(), { contas, contactos, etapas }, { novoId: gerador(), catalogos: true });
  assert.equal(p.conta.existente.id, 'c1');
  assert.equal(p.conta.nova, undefined);
  assert.equal(p.contacto, null);
  assert.equal(p.oportunidade.etapa_id, 'e0');           // a etapa "Lead"
  assert.equal(p.oportunidade.conta_id, 'c1');
  assert.equal(p.oportunidade.responsavel_id, 'r1');
  assert.deepEqual([p.oportunidade.departamento_id, p.oportunidade.servico_id, p.oportunidade.mercado_id], ['d1', 's1', 'm1']);
  assert.equal(p.interacao.oportunidade_id, p.oportunidade.id);
  assert.deepEqual([p.interacao.tipo, p.interacao.data, p.interacao.resumo, p.interacao.criado_por], ['reuniao', '2026-12-21', 'Precisa de ensaios', 'r0']);
  assert.equal(p.tarefa, null);
});

test('planear: empresa nova — conta como prospeto, com o Nº GIAF; contacto novo com email', () => {
  const f = { ...base(), empresa: 'Empresa Nova', giaf: '999', contactoNome: 'Rui Costa', contactoInfo: 'rui@nova.pt 910000000' };
  const p = L.planear(f, { contas, contactos, etapas }, { novoId: gerador(), catalogos: true });
  assert.equal(p.conta.nova.estado, 'prospeto');
  assert.equal(p.conta.nova.numero_giaf, '999');
  assert.equal(p.conta.nova.responsavel_id, 'r1');
  assert.deepEqual([p.contacto.novo.email, p.contacto.novo.telefone, p.contacto.novo.conta_id], ['rui@nova.pt', '910000000', p.conta.nova.id]);
  assert.equal(p.oportunidade.conta_id, p.conta.nova.id);
  assert.equal(p.oportunidade.contacto_id, p.contacto.novo.id);
});

test('planear: contacto com o mesmo nome na conta existente é reutilizado; Nº GIAF só entra se a conta não o tinha', () => {
  const p1 = L.planear({ ...base(), contactoNome: 'Ana Silva', giaf: '555' }, { contas, contactos, etapas }, { novoId: gerador(), catalogos: true });
  assert.equal(p1.contacto.existente.id, 'k1');
  assert.deepEqual(p1.contaPatch, { numero_giaf: '555' });
  const p2 = L.planear({ ...base(), empresa: 'Outra SA', giaf: '777' }, { contas, contactos, etapas }, { novoId: gerador(), catalogos: true });
  assert.equal(p2.contaPatch, null);                      // já tinha o 123
});

test('planear: próximo passo cria o follow-up para o responsável, com a data sugerida', () => {
  const p = L.planear({ ...base(), proximoPasso: 'Agendar reunião', dataProximo: '2027-01-10' }, { contas, contactos, etapas }, { novoId: gerador(), catalogos: true });
  assert.deepEqual([p.tarefa.descricao, p.tarefa.data_limite, p.tarefa.responsavel_id, p.tarefa.oportunidade_id, p.tarefa.concluida], ['Agendar reunião', '2027-01-10', 'r1', p.oportunidade.id, false]);
});

test('planear: sem o SQL das listas a oportunidade não leva as colunas novas; sem responsável usa quem regista', () => {
  const p = L.planear({ ...base(), responsavelId: '' }, { contas, contactos, etapas }, { novoId: gerador(), catalogos: false });
  assert.equal('servico_id' in p.oportunidade, false);
  assert.equal(p.oportunidade.responsavel_id, 'r0');
});

test('planear: tipo sem etapa em curso dá erro claro', () => {
  const p = L.planear({ ...base(), tipoId: 't2' }, { contas, contactos, etapas }, { novoId: gerador(), catalogos: true });
  assert.match(p.erro, /etapa em curso/);
});
