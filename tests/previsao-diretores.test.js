// Previsão: quem não tem equipa (os diretores) conta no custo do seu departamento, e só nele. Dados inventados.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function montar() {
  const S = {
    departamentos: [{ id: 'd1', nome: 'Um', diretorId: 'dir1' }, { id: 'd2', nome: 'Dois', diretorId: 'dir2' }],
    equipas: [{ id: 'A', nome: 'A', departamentoId: 'd1' }, { id: 'B', nome: 'B', departamentoId: 'd1' }, { id: 'C', nome: 'C', departamentoId: 'd2' }],
    recursos: [
      { id: 'a', equipaId: 'A', precoCusto: 10 }, { id: 'b', equipaId: 'B', precoCusto: 10 }, { id: 'c', equipaId: 'C', precoCusto: 10 },
      { id: 'dir1', equipaId: null, departamentoId: null, precoCusto: 40 },          // só pela função de diretor
      { id: 'dir2', equipaId: null, departamentoId: 'd2', precoCusto: 30 },          // departamento também na ficha
      { id: 'solto', equipaId: null, departamentoId: null, precoCusto: 5 }           // sem departamento nenhum
    ],
    projetos: {}, registos: [], feriados: []
  };
  const App = { state: S, ambitoFinanceiro: () => null, podeVerFinanceiro: () => true };
  const ctx = { App, Crm: { carregado: false }, Capacidade: { HORAS_DIA: 8 }, console, escapeHtml: String, escapeAttr: String, localStorage: { getItem: () => null, setItem() {} }, module: undefined };
  vm.createContext(ctx);
  ['custos-logica', 'pessoas-logica', 'previsao-logica', 'previsao', 'comparar-logica', 'comparar'].forEach(f =>
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8').replace(/if \(typeof module[^\n]*\n?/g, ''), ctx));
  const Previsao = vm.runInContext('Previsao', ctx), Comparar = vm.runInContext('Comparar', ctx);
  Previsao.oportunidades = () => ({ linhas: [], estado: 'ok' });
  // 20 dias úteis em fevereiro de 2026 × 8 h = 160 h
  const custo = (filtros, ambito) => {
    Previsao.filtros = Object.assign({ tipo: '', dept: '', equipa: '' }, filtros);
    App.ambitoFinanceiro = () => ambito || null;
    const R = Previsao.rentabilidade('2026-10-01', ['2026-02'], [], {}, {}, {});
    return R.equipa.porMes['2026-02'] / 160;
  };
  return { S, custo, Comparar };
}

test('o diretor sem equipa conta no custo do seu departamento, e em mais nenhum', () => {
  const { custo } = montar();
  assert.equal(custo({ dept: 'd1' }), 60);
  assert.equal(custo({ dept: 'd2' }), 40);
  assert.equal(custo({}), 105);                 // o total não muda: ninguém conta duas vezes
});

test('não conta em nenhuma área, nem quando o departamento também está filtrado', () => {
  const { custo } = montar();
  assert.equal(custo({ equipa: 'A' }), 10);
  assert.equal(custo({ dept: 'd1', equipa: 'A' }), 10);
});

test('com o âmbito limitado, só conta se tiver todas as áreas do departamento', () => {
  const { custo, S } = montar();
  assert.equal(custo({}, new Set(['A'])), 10);
  assert.equal(custo({}, new Set(['A', 'B'])), 60);
  assert.equal(custo({ dept: 'd2' }, new Set(['A', 'B'])), 0);
  S.recursos.find(r => r.id === 'dir1').custoOculto = true;   // a base não mostra este custo a quem está a ver
  assert.equal(custo({}, new Set(['A', 'B'])), 20);
});

test('um diretor com equipa conta uma só vez, na sua equipa', () => {
  const { custo, S } = montar();
  S.recursos.find(r => r.id === 'dir1').equipaId = 'A';
  assert.equal(custo({ dept: 'd1' }), 60);
  assert.equal(custo({ equipa: 'A' }), 50);
});

test('Comparar: as áreas mais a linha da direção somam o departamento', () => {
  const { Comparar } = montar();
  const q = Comparar.quadro('2026-10-01'), d = q.departamentos.find(x => x.id === 'd1');
  assert.equal(d.i.pessoas, 3);
  assert.equal(d.semArea.pessoas, 1);
  assert.ok(Math.abs(d.areas.reduce((s, a) => s + a.i.custo, 0) + d.semArea.custo - d.i.custo) < 0.01);
  assert.equal(q.resto.pessoas, 1);             // só quem não tem departamento
});
