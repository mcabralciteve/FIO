# E-mail do pedido de reserva de viatura

Em Viaturas → Pedido, o último cartão mostra o resumo e os destinatários, e só depois a pessoa envia. Esta função:

- envia pela caixa do sistema (`MS_SENDER_EMAIL`) aos e-mails da equipa de viaturas (Configurações → Viaturas), com o Mapa de
  Despesas (DFRH-008/12) em anexo. Quem vai e quem pede ficam em cópia, e as respostas vão para quem pede;
- não grava nada na base: é a app que põe o pedido no histórico, depois de o e-mail sair.

**Proteções:** usa a sessão da pessoa (nunca a service role) e exige uma pessoa ativa; os destinatários vêm da base e, se não forem os
que a pessoa viu, não envia; o assunto e o nome do anexo são feitos aqui; o texto nunca é tratado como HTML. Com `teste: true` vai só
para quem pede. Quem pode alterar o pedido de outra pessoa é verificado na app, não aqui (o requisitante fica sempre em cópia).

## Instalação
1. Precisa de `supabase/ausencias_pedidos.sql` já corrido (usa a função `ausencias_eu`).
2. `npx supabase functions deploy viatura-enviar` (sem `--no-verify-jwt`). Não precisa de segredos novos: usa os do `lembrete-horas`.
3. Experimentar com "Enviar só para mim (teste)" no último cartão.

Sem a função instalada, a app diz que não conseguiu enviar e oferece abrir o e-mail no programa da pessoa.
Testes: `deno test supabase/functions/viatura-enviar/logica_test.ts`
