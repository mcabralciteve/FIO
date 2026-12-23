// "A minha visão": cada vista abre no que é meu; quem escolher ver tudo fica assim.
// Guarda-se só a escolha ("minhas" | "todas") por vista e por conta, no localStorage deste browser.
const VistaPreferida = {
  CHAVE: 'fio.vistas',
  _armazem() { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; } },
  _ler(armazem) { try { return JSON.parse(armazem.getItem(this.CHAVE)) || {}; } catch (e) { return {}; } },
  // Abre só com o que é meu? Vale a escolha guardada; sem escolha, sim — a não ser que não haja nada meu (a lista abria vazia).
  soMinhas(conta, vista, tenhoAlguma = true, armazem = this._armazem()) {
    const guardada = (this._ler(armazem)[conta] || {})[vista];
    return guardada ? guardada === 'minhas' : !!tenhoAlguma;
  },
  guardar(conta, vista, soMinhas, armazem = this._armazem()) {
    if (!conta || !armazem) return;
    const tudo = this._ler(armazem);
    tudo[conta] = Object.assign({}, tudo[conta], { [vista]: soMinhas ? 'minhas' : 'todas' });
    try { armazem.setItem(this.CHAVE, JSON.stringify(tudo)); } catch (e) { /* sem armazenamento: só não lembra */ }
  },
  // Num seletor de pessoa: "Todos" guarda «todas», eu guardo «minhas»; espreitar outra pessoa não muda a preferência.
  escolhaDoSeletor(conta, vista, valor, eu, armazem = this._armazem()) {
    if (!valor) this.guardar(conta, vista, false, armazem);
    else if (valor === eu) this.guardar(conta, vista, true, armazem);
  }
};
if (typeof module !== 'undefined') module.exports = VistaPreferida;
