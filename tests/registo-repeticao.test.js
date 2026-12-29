const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../js/registo-repeticao-logica.js');

// Semana de 2026-12-21 (segunda) a 2026-12-27 (domingo)
const bloqueioFds = (iso) => { const d = new Date(iso + 'T00:00:00'); return d.getDay() === 0 || d.getDay() === 6 ? 'Fim de semana' : ''; };

test('uma semana inteira dá 5 linhas, sem fim de semana', () => {
  const p = R.planear({ de: '2026-12-21', ate: '2026-12-27', horas: 1, bloqueio: bloqueioFds });
  assert.deepEqual(p.linhas.map(l => l.data), ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25']);
  assert.ok(p.linhas.every(l => l.horas === 1 && l.marcado));
  assert.equal(p.bloqueados.length, 0);
});

test('feriados e ausências saem das linhas e ficam listados', () => {
  const bloqueio = (iso) => iso === '2026-12-25' ? 'Natal' : iso === '2026-12-23' ? 'Férias' : bloqueioFds(iso);
  const p = R.planear({ de: '2026-12-21', ate: '2026-12-27', horas: 2, bloqueio });
  assert.deepEqual(p.linhas.map(l => l.data), ['2026-12-21', '2026-12-22', '2026-12-24']);
  assert.deepEqual(p.bloqueados, [{ data: '2026-12-23', motivo: 'Férias' }, { data: '2026-12-25', motivo: 'Natal' }]);
});

test('dia que já tem registo fica na lista mas desmarcado', () => {
  const p = R.planear({ de: '2026-12-21', ate: '2026-12-22', horas: 1, bloqueio: bloqueioFds, existentes: new Map([['2026-12-22', 3]]) });
  assert.equal(p.linhas[0].marcado, true);
  assert.equal(p.linhas[1].marcado, false);
  assert.equal(p.linhas[1].jaTem, 3);
  assert.equal(R.selecionadas(p.linhas).length, 1);
});

test('avisa quando o dia fica com mais de 8 horas', () => {
  const p = R.planear({ de: '2026-12-21', ate: '2026-12-21', horas: 2, bloqueio: bloqueioFds, horasDia: new Map([['2026-12-21', 7]]) });
  assert.equal(R.totalDepois(p.linhas[0]), 9);
  assert.equal(R.excedeDia(p.linhas[0]), true);
});

test('erros: datas, período invertido, horas, mais de um ano, tudo bloqueado', () => {
  assert.ok(R.planear({ de: '', ate: '2026-12-22', horas: 1 }).erro);
  assert.match(R.planear({ de: '2026-12-22', ate: '2026-12-21', horas: 1 }).erro, /depois/);
  assert.ok(R.planear({ de: '2026-12-21', ate: '2026-12-22', horas: 0 }).erro);
  assert.ok(R.planear({ de: '2026-12-21', ate: '2026-12-22', horas: 25 }).erro);
  assert.match(R.planear({ de: '2026-01-01', ate: '2027-12-31', horas: 1 }).erro, /ano/);
  assert.match(R.planear({ de: '2026-12-26', ate: '2026-12-27', horas: 1, bloqueio: bloqueioFds }).erro, /nenhum dia/);
});

test('selecionadas e somaHoras ignoram desmarcadas e horas inválidas', () => {
  const linhas = [
    { data: 'a', horas: 1, marcado: true }, { data: 'b', horas: 2.5, marcado: true },
    { data: 'c', horas: 4, marcado: false }, { data: 'd', horas: 0, marcado: true }, { data: 'e', horas: 30, marcado: true }
  ];
  assert.equal(R.selecionadas(linhas).length, 2);
  assert.equal(R.somaHoras(linhas), 3.5);
});

test('atalhos: semana vai até sexta; fim de semana passa à semana seguinte; mês até ao último dia', () => {
  assert.deepEqual(R.atalhoPeriodo('semana', '2026-12-22'), { de: '2026-12-22', ate: '2026-12-25' });   // terça
  assert.deepEqual(R.atalhoPeriodo('semana', '2026-12-26'), { de: '2026-12-28', ate: '2027-01-01' });   // sábado
  assert.deepEqual(R.atalhoPeriodo('semana', '2026-12-25'), { de: '2026-12-25', ate: '2026-12-25' });   // sexta
  assert.deepEqual(R.atalhoPeriodo('mes', '2026-12-22'), { de: '2026-12-22', ate: '2026-12-31' });
  assert.deepEqual(R.atalhoPeriodo('mes', '2028-02-10'), { de: '2028-02-10', ate: '2028-02-29' });
  assert.equal(R.atalhoPeriodo('semana', 'x'), null);
});

test('existentes do mesmo trabalho: por tarefa, ou por tipo quando não há projeto', () => {
  const regs = [
    { pessoa: 'Ana', data: '2026-12-21', horas: 1, tarefaId: 't1', projetoIdInterno: 'P1' },
    { pessoa: 'Ana', data: '2026-12-21', horas: 2, tarefaId: 't2', projetoIdInterno: 'P1' },
    { pessoa: 'Rui', data: '2026-12-21', horas: 5, tarefaId: 't1', projetoIdInterno: 'P1' },
    { pessoa: 'Ana', data: '2026-12-22', horas: 1, tarefaId: null, projetoIdInterno: '', tipoTrabalhoId: 'x' },
    { pessoa: 'Ana', data: '2026-12-23', horas: 1, tarefaId: null, projetoIdInterno: '', tipoTrabalhoId: 'y' }
  ];
  assert.deepEqual([...R.existentesDoMesmoTrabalho(regs, { pessoa: 'Ana', tarefaId: 't1' })], [['2026-12-21', 1]]);
  assert.deepEqual([...R.existentesDoMesmoTrabalho(regs, { pessoa: 'Ana', tarefaId: null, tipoTrabalhoId: 'x' })], [['2026-12-22', 1]]);
  assert.equal(R.horasPorDia(regs, 'Ana').get('2026-12-21'), 3);
});

test('repartir: a soma dá sempre o total e não cria dias a zero', () => {
  const L = require('../js/registo-repeticao-logica.js');
  const dias = ['2026-12-01', '2026-12-02', '2026-12-03'];
  assert.deepEqual(L.repartir(10, dias).map(l => l.horas), [3.25, 3.25, 3.5]);
  assert.deepEqual(L.repartir(0.5, dias), [{ data: '2026-12-03', horas: 0.5 }]);
  assert.deepEqual(L.repartir(4, []), []);
});

test('existentesDoMesmoTrabalho: duas candidaturas no mesmo dia são trabalhos diferentes', () => {
  const L = require('../js/registo-repeticao-logica.js');
  const regs = [{ pessoa: 'A', data: '2026-12-14', horas: 3, tipoTrabalhoId: 'c', crmOportunidadeId: 'o1' }];
  const conta = oportunidadeId => L.existentesDoMesmoTrabalho(regs, { pessoa: 'A', tarefaId: null, tipoTrabalhoId: 'c', oportunidadeId }).size;
  assert.deepEqual([conta('o1'), conta('o2'), conta(null)], [1, 0, 1]);
});
