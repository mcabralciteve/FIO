# E-mail aos recursos humanos (ausências aprovadas e mapa anual de férias)

Em Horas → Ausências, depois da aprovação final, a app mostra o e-mail e só o envia quando o diretor o confirma. Esta função:

- envia pela caixa do sistema (`MS_SENDER_EMAIL`) ao e-mail dos RH (Configurações → Equipa), com o team leader e o diretor em cópia
  e "responder para" quem confirmou; no mapa anual, com o Excel em anexo. Fica cópia nos Itens Enviados dessa caixa;
- marca o pedido, ou o registo anual, como comunicado.

**Proteções:** usa a sessão da pessoa (nunca a service role); só o diretor ou o Administrador enviam; os destinatários vêm da base e,
se não forem os que a pessoa viu, não envia; o assunto e o nome do anexo são feitos aqui; o texto nunca é tratado como HTML;
um pedido já comunicado não volta a sair. Com `teste: true` vai só para quem pede e nada fica marcado.

## Instalação
1. SQL: `supabase/ausencias_pedidos.sql`.
2. `npx supabase functions deploy ausencias-rh` (sem `--no-verify-jwt`). Não precisa de segredos novos: usa os do `lembrete-horas`.
3. Experimentar com "Enviar só para mim (teste)" na janela do e-mail.

Sem a função instalada, a app diz que não conseguiu enviar e oferece abrir o e-mail no programa da pessoa.
Testes: `deno test supabase/functions/ausencias-rh/logica_test.ts`
