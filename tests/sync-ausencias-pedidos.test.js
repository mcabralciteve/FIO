// Ausências no Sync: só se envia o que mudou, e só a falta das tabelas liga o circuito antigo. Correr com: node --test tests/sync-ausencias-pedidos.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function montar() {
  const feito = [];
  const supabaseClient = { from: tabela => ({
    upsert: async l => { feito.push(['upsert', tabela, l.map(x => x.id)]); return { error: null }; },
    delete: () => ({ in: async (_c, ids) => { feito.push(['delete', tabela, [...ids]]); return { error: null }; } })
  }) };
  const AusPedidos = { receber(d) { this.d = d; } };
  const ctx = { supabaseClient, App: {}, AusPedidos, AusPedidosLogica: require('../js/ausencias-pedidos-logica.js'), console: { warn() {}, log() {}, error() {} } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'sync.js'), 'utf8'), ctx);
  return { Sync: vm.runInContext('Sync', ctx), feito, AusPedidos };
}
const J = o => JSON.parse(JSON.stringify(o));
const a = (id, estado) => ({ id, estado });

test('envia só as linhas que mudaram e apaga só as que saíram', async () => {
  const { Sync, feito } = montar();
  await Sync.sincronizarSoMudadas('ausencias', [a(1, 'pendente'), a(2, 'pendente'), a(3, 'aprovada')], [a(1, 'pendente'), a(2, 'aprovada'), a(4, 'pendente')], x => x);
  assert.deepEqual(J(feito), [['delete', 'ausencias', [3]], ['upsert', 'ausencias', [2, 4]]]);
  feito.length = 0;
  await Sync.sincronizarSoMudadas('ausencias', [a(1, 'x'), a(2, 'x')], [a(1, 'x')], x => x);
  await Sync.sincronizarSoMudadas('ausencias', [a(1, 'x')], [a(1, 'x')], x => x);
  assert.deepEqual(J(feito), [['delete', 'ausencias', [2]]]);
});

test('sem as tabelas: circuito antigo; outro erro não o liga', () => {
  const { Sync, AusPedidos } = montar();
  Sync.receberPedidosAus({ error: { code: 'PGRST205' } }, { error: { code: '42P01' } });
  assert.equal(Sync.temPedidosAus, false);
  assert.throws(() => Sync.receberPedidosAus({ error: { code: '', message: 'Failed to fetch' } }, { data: [], error: null }));
  Sync.receberPedidosAus({ error: null, data: [{ id: 'p', recurso_id: 'r', estado: 'diretor' }] }, { error: null, data: [] });
  assert.equal(Sync.temPedidosAus, true);
  assert.equal(AusPedidos.d.pedidos[0].recursoId, 'r');
});
