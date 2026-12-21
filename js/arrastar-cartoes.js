// Arrastar para reordenar caixas dentro de uma grelha (painel comercial do CRM: indicadores e painéis).
// Só se arrasta pela pega (senão não daria para selecionar texto nem clicar nas listas dentro da caixa); com a pega em
// foco, as setas do teclado movem a caixa. A ordem a guardar é decidida por quem chama (ver DashboardOrdem).
// Uso: ArrastarCartoes.ligar(grelha, { cartao: '.crm-kpi', pega: '.crm-arrastar', aoMudar: chaves => ... })
// As caixas são filhas diretas da grelha e têm data-cartao="chave".
const ArrastarCartoes = {
  ligar(grelha, { cartao, pega, aoMudar }) {
    if (!grelha || grelha._arrastarLigado) return;
    grelha._arrastarLigado = true;
    const daGrelha = el => { const c = el && el.closest && el.closest(cartao); return c && c.parentElement === grelha ? c : null; };
    const chaves = () => [...grelha.children].filter(c => c.matches(cartao) && c.dataset.cartao).map(c => c.dataset.cartao);
    let arrastado = null;
    grelha.addEventListener('mousedown', ev => { const p = ev.target.closest(pega); const c = p && daGrelha(p); if (c) c.draggable = true; });
    grelha.addEventListener('mouseup', () => { if (!arrastado) grelha.querySelectorAll(':scope > [draggable="true"]').forEach(c => { c.draggable = false; }); });
    grelha.addEventListener('dragstart', ev => {
      const c = daGrelha(ev.target);
      if (!c || !c.draggable) return;
      arrastado = c;
      c.classList.add('a-arrastar');
      if (ev.dataTransfer) { ev.dataTransfer.effectAllowed = 'move'; try { ev.dataTransfer.setData('text/plain', c.dataset.cartao); } catch (e) { /* ignora */ } }
    });
    grelha.addEventListener('dragover', ev => {
      if (!arrastado) return;
      ev.preventDefault();
      const alvo = daGrelha(ev.target);
      if (!alvo || alvo === arrastado) return;
      const r = alvo.getBoundingClientRect();
      const dx = (ev.clientX - (r.left + r.width / 2)) / r.width, dy = (ev.clientY - (r.top + r.height / 2)) / r.height;
      const antes = Math.abs(dx) > Math.abs(dy) ? dx < 0 : dy < 0;   // lado a lado decide pelo x; em coluna pelo y
      if (antes ? alvo.previousElementSibling === arrastado : alvo.nextElementSibling === arrastado) return;
      grelha.insertBefore(arrastado, antes ? alvo : alvo.nextElementSibling);
    });
    grelha.addEventListener('drop', ev => { if (arrastado) ev.preventDefault(); });
    grelha.addEventListener('dragend', () => {
      if (!arrastado) return;
      arrastado.classList.remove('a-arrastar');
      arrastado.draggable = false;
      arrastado = null;
      aoMudar(chaves());
    });
    grelha.addEventListener('keydown', ev => {
      const p = ev.target.closest && ev.target.closest(pega);
      const c = p && daGrelha(p);
      if (!c) return;
      let moveu = false;
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') { const a = c.previousElementSibling; if (a) { grelha.insertBefore(c, a); moveu = true; } }
      else if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') { const d = c.nextElementSibling; if (d) { grelha.insertBefore(d, c); moveu = true; } }
      else return;
      ev.preventDefault();
      if (moveu) { aoMudar(chaves()); p.focus(); }
    });
  }
};
