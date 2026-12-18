// Exportação da Proposta Cliente — correr com: node --test tests/orcamento-export.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const O = require('../js/orcamento-logica.js');
global.JSZip = require('../lib/jszip.min.js');
const E = require('../js/orcamento-export.js');

const modelo = fs.readFileSync(path.join(__dirname, '..', 'assets', 'orcamentos', 'Proposta_Cliente_Template.xlsx'));
const linha = (seccao, dados, descricao) => ({ id: 'x' + Math.random(), seccao, descricao: descricao || '', dados });
const orc = (areas) => ({ aluguer_saida: 45, custo_km: 0.16, areas });
const area = (nome, linhas, ce) => ({ id: nome, nome, custos_especificos: ce || 0, linhas });
const dados = (o) => ({ cliente: 'Têxtil <do> Ave & Filhos', projeto: 'Auditoria IA', data: '2026-10-09', validadeDias: 30, responsavel: 'Milton Cabral', pc: O.propostaCliente(o) });

async function celulasDe(buf) {
  const zip = await JSZip.loadAsync(buf);
  return await zip.file('xl/worksheets/sheet1.xml').async('string');
}
const celula = (xml, ref) => (xml.match(new RegExp(`<c r="${ref}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`)) || [''])[0];

test('células: cabeçalho, investimento por rubrica, total e listas do âmbito', () => {
  const o = orc([area('DCS', [linha('consultoria', { horas: 10, valor_hora: 50, custo_hora: 30 }, 'Diagnóstico'), linha('consumivel', { valor: 100 })])]);
  const c = E.celulas(dados(o));
  assert.equal(c.B4.v, 'Têxtil <do> Ave & Filhos'); assert.equal(c.B6.v, '09/10/2026'); assert.equal(c.D6.v, 30);
  assert.equal(c.C11.v, 500); assert.equal(c.C15.v, 0); assert.equal(c.C14.v, 100); assert.equal(c.C16.v, 600);
  assert.equal(c.A22.v, '• Diagnóstico');
  assert.equal(c.A50, undefined);                                   // uma só área: sem quadro por área
});

test('listas longas: indica quantas ficaram de fora; várias áreas: quadro por área', () => {
  const muitas = Array.from({ length: 12 }, (_, i) => linha('consultoria', { horas: 1, valor_hora: 10, custo_hora: 5 }, 'Tarefa ' + (i + 1)));
  const c = E.celulas(dados(orc([area('DCS', muitas), area('ROB', [linha('consumivel', { valor: 10 })])])));
  assert.equal(c.A22.v, '• Tarefa 1'); assert.equal(c.A30.v, '• Tarefa 9'); assert.equal(c.A31.v, '… e mais 3');
  assert.equal(c.A50.v, 'Investimento por área'); assert.equal(c.A51.v, 'DCS'); assert.equal(c.C52.v, 10);
});

test('ficheiro gerado: valores nas células certas, estilo do modelo mantido, texto escapado, nada de margem', async () => {
  const o = orc([area('DCS', [linha('consultoria', { horas: 10, valor_hora: 50, custo_hora: 30 }, 'Diagnóstico & análise')], 100)]);
  const blob = await E.gerar(dados(o), modelo);
  const buf = Buffer.from(await blob.arrayBuffer());
  fs.writeFileSync(path.join(require('node:os').tmpdir(), 'proposta_teste.xlsx'), buf);
  const xml = await celulasDe(buf);
  assert.match(celula(xml, 'C16'), /<v>600<\/v>/);
  assert.match(celula(xml, 'C11'), /s="\d+"/);                      // mantém o formato monetário do modelo
  assert.match(celula(xml, 'B4'), /Têxtil &lt;do&gt; Ave &amp; Filhos/);
  assert.match(celula(xml, 'A22'), /• Diagnóstico &amp; análise/);
  assert.equal(/margem|overhead|valor_hora/i.test(xml), false);
  const antigo = await celulasDe(modelo);
  assert.match(celula(antigo, 'C16'), /<c r="C16" s="\d+" t="n" \/>/);   // o modelo original não foi alterado
});

test('modelo sem a célula esperada: erro claro', () => {
  assert.throws(() => E.preencherXml('<worksheet></worksheet>', { B4: { t: 's', v: 'x' } }), /não tem a célula B4/);
});

test('orçamento interno: Excel com resumo e uma folha por área, com margens (para arquivo, nunca para o cliente)', async () => {
  global.XLSX = require('../lib/xlsx.full.min.js'); global.OrcLogica = O;
  const o = { id: 'o', versao: 2, estado: 'enviado', aluguer_saida: 45, custo_km: 0.16, areas: [
    area('DCS', [linha('consultoria', { horas: 10, valor_hora: 50, custo_hora: 30 }, 'Diagnóstico'), linha('produto', { quantidade: 2, preco_custo: 100, preco_venda: 150, desconto: 10 }, 'Sensor'), linha('deslocacao', { saidas: 1, km: 100, horas: 1, valor_hora: 50, custo_hora: 30 }, 'Visita')], 100),
    area('ROB', [linha('consumivel', { valor: 40 }, 'Material')])] };
  const buf = await E.interno(o, { cliente: 'Alfa', projeto: 'IA', referencia: '2026/829-01', data: '2026-10-09' });
  const wb = XLSX.read(buf, { type: 'array' });
  assert.deepEqual(wb.SheetNames, ['Resumo', 'DCS', 'ROB']);
  const resumo = XLSX.utils.sheet_to_json(wb.Sheets.Resumo, { header: 1, defval: '' });
  assert.equal(resumo[0][0], 'ORÇAMENTO INTERNO'); assert.match(resumo[1][0], /Não enviar ao cliente/);
  const total = resumo.find(l => l[0] === 'TOTAL');
  const calc = O.calcOrcamento(o);
  assert.equal(total[6], O.arred(calc.total)); assert.equal(total[7], O.arred(calc.margem)); assert.ok(Math.abs(total[8] - calc.margemPct) < 1e-9);       // preço final e margem
  const dcs = XLSX.utils.sheet_to_json(wb.Sheets.DCS, { header: 1, defval: '' }).flat().join('|');
  assert.match(dcs, /Diagnóstico/); assert.match(dcs, /Sensor/); assert.match(dcs, /Visita/); assert.match(dcs, /PREÇO FINAL DA ÁREA/);
  assert.ok((await E.interno(o, {})).byteLength > 1000);   // sem contexto também funciona
});

test('orçamento interno: custo por linha e, nos I&D (financiamento), custo orçamentado, receita, custo real e margem da área', async () => {
  global.XLSX = require('../lib/xlsx.full.min.js'); global.OrcLogica = O;
  const o = { id: 'o', versao: 1, estado: 'rascunho', aluguer_saida: 0, custo_km: 0, taxa_financiamento: 100, taxa_alocacao: 80, areas: [
    area('DCS', [linha('consultoria', { horas: 10, valor_hora: 35, custo_hora: 35 }, 'Workshop')], 0)] };
  const wb = XLSX.read(await E.interno(o, {}), { type: 'array' });
  const dcs = XLSX.utils.sheet_to_json(wb.Sheets.DCS, { header: 1, defval: '' });
  const cab = dcs.find(l => l[0] === 'Descrição'), linhaW = dcs.find(l => l[0] === 'Workshop');
  assert.equal(linhaW[cab.indexOf('Custo')], 350);
  const val = r => (dcs.find(l => String(l[0]).startsWith(r)) || [])[1];
  assert.equal(val('Custo orçamentado da área'), 350);
  assert.equal(val('Receita prevista'), 350);
  assert.equal(val('Custo real previsto'), 280);
  assert.equal(val('Margem (€)'), 70);
});

test('orçamento interno: tem o aspeto do modelo do cliente (faixa azul, Arial, cabeçalhos azuis, totais em azul-claro, euros formatados)', async () => {
  global.XLSX = require('../lib/xlsx.full.min.js'); global.OrcLogica = O;
  const o = { id: 'o', versao: 1, estado: 'enviado', aluguer_saida: 45, custo_km: 0.16, areas: [area('DCS', [linha('consultoria', { horas: 10, valor_hora: 50, custo_hora: 30 }, 'Diagnóstico')], 0)] };
  const zip = await JSZip.loadAsync(await E.interno(o, { cliente: 'Alfa', projeto: 'IA', data: '2026-10-09' }));
  const estilos = await zip.file('xl/styles.xml').async('string'), folha = await zip.file('xl/worksheets/sheet1.xml').async('string');
  assert.match(estilos, /1F3A5F/); assert.match(estilos, /E8EEF5/); assert.match(estilos, /BFC9D6/); assert.match(estilos, /Arial/); assert.match(estilos, /#,##0\.00 &quot;€&quot;/);
  assert.match(folha, /showGridLines="0"/);                  // sem quadrícula, como o modelo
  assert.match(folha, /<mergeCell ref="A1:I1"\/>/);          // a faixa do título ocupa a largura toda
});

test('orçamento interno da Academia: resumo por ação, sem aluguer de viatura nem custos específicos', async () => {
  global.XLSX = require('../lib/xlsx.full.min.js'); global.OrcLogica = O;
  const A = require('../js/orcamento-academia.js'), G = require('./orcamento-academia.golden.json');
  const l = linha('acao', Object.assign(A.acaoNova(), { trainer: 'Formador interno — Gestor', trainerHours: 10, hours: 10, monitorRate: 90 }), 'Excel avançado');
  A.atualizar(l, { matriz: G.matriz, parametros: G.parametros });
  const o = { id: 'o', versao: 1, modelo: 'academia', estado: 'rascunho', aluguer_saida: 45, custo_km: 0.16, areas: [area('Academia', [l], 0)] };
  const wb = XLSX.read(await E.interno(o, {}), { type: 'array' });
  const res = XLSX.utils.sheet_to_json(wb.Sheets.Resumo, { header: 1, defval: '' });
  assert.ok(!res.some(r => String(r[0]).startsWith('Aluguer')));
  const cab = res.find(r => r[0] === 'Ação'), lin = res.find(r => r[0] === 'Excel avançado');
  assert.ok(cab && lin); assert.equal(lin[cab.indexOf('Preço final')], l.dados.calc.final);
  const folha = XLSX.utils.sheet_to_json(wb.Sheets.Academia, { header: 1, defval: '' });
  assert.ok(!folha.some(r => String(r[0]).startsWith('Custos específicos')));
});

test('orçamento interno e proposta cliente com uma ação da Academia: custos da ação na folha da área e preço certo no cliente', async () => {
  global.XLSX = require('../lib/xlsx.full.min.js'); global.OrcLogica = O;
  const A = require('../js/orcamento-academia.js'), G = require('./orcamento-academia.golden.json');
  const l = linha('acao', Object.assign(A.acaoNova(), { trainer: 'Formador interno — Gestor', trainerHours: 10, hours: 10, trainees: 10, monitorRate: 90, room: 'Sala Teórica', roomHours: 10 }), 'Excel avançado');
  A.atualizar(l, { matriz: G.matriz, parametros: G.parametros });
  const o = { id: 'o', versao: 1, estado: 'rascunho', aluguer_saida: 0, custo_km: 0, areas: [area('Academia', [l], 0)] };
  const wb = XLSX.read(await E.interno(o, {}), { type: 'array' });
  const folha = XLSX.utils.sheet_to_json(wb.Sheets.Academia, { header: 1, defval: '' });
  const cab = folha.find(r => r[0] === 'Ação'), lin = folha.find(r => r[0] === 'Excel avançado');
  assert.ok(cab && lin, 'a folha da área tem a tabela das ações');
  assert.equal(lin[cab.indexOf('Preço final')], l.dados.calc.final);
  assert.equal(lin[cab.indexOf('Sala')], l.dados.calc.custos.sala);
  const pc = O.propostaCliente(o);
  assert.equal(pc.total, O.arred(l.dados.calc.final));
  // imputação: com departamentos repartidos aparece a folha "Imputação" com o resumo
  l.dados.imputacao = { monitoria: [{ equipa_id: 'eqX', shareBp: 5000 }], travel: [] }; A.atualizar(l, { matriz: G.matriz, parametros: G.parametros });
  const wb2 = XLSX.read(await E.interno(o, {}), { type: 'array' });
  assert.ok(wb2.SheetNames.includes('Imputação'));
  const imp = XLSX.utils.sheet_to_json(wb2.Sheets['Imputação'], { header: 1, defval: '' });
  assert.ok(imp.some(r => r[0] === 'Por imputar'), 'o que não se repartiu aparece por imputar');
});
