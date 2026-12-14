# Correcao do checkout com cartao

Ultima verificacao: 13/12/2026, 23:54 (horario de Sao Paulo).

## Evidencias confirmadas

- Os logs do Supabase registram falhas HTTP 500 em `mercadopago-webhook` com a mensagem `Missing required function secret: MP_WEBHOOK_SECRET`. Isso impede a verificacao da assinatura e a conciliacao pelo webhook.
- Na tentativa mais recente, `create-pix-payment` respondeu HTTP 200 e `resume-pix-payment` foi chamado. A reserva mais recente do cliente de teste ficou com status `paid` e os IDs do pagamento e da preferencia vinculados. A confirmacao ocorreu pela reconciliacao consultada no portal, nao pelo webhook.
- Nao houve chamada `POST` a `pix-payment-status` no intervalo dessa tentativa. O cliente informou que voltou para “Minhas passagens”, em vez da tela da reserva.
- A versao 8 publicada de `create-pix-payment` configura e verifica URLs de retorno para `/{clientSlug}?payment_return=1&checkout_result=...`, no dominio de teste ou de producao permitido. O fluxo da pagina da reserva depende desse parametro para reabrir o dialogo e consultar o pagamento.

## Correcao de configuracao necessaria

1. No painel do Mercado Pago, localizar o segredo de assinatura da notificacao/webhook configurada para o Supabase. Esse valor nao e o Access Token.
2. No projeto Supabase `TaxiNautico` (`kzvopvaskcbbnrnxvaam`), cadastrar em **Edge Function Secrets**:
   - Nome: `MP_WEBHOOK_SECRET`
   - Valor: segredo de assinatura do webhook do Mercado Pago.
3. Nao compartilhar esse segredo por chat, arquivo, log ou codigo.
4. Depois de salvar, conferir nos logs que as notificacoes `mercadopago-webhook` deixam de falhar por segredo ausente e retornam sucesso para pagamentos validos.

O cadastro pela ferramenta segura foi tentado, mas o Supabase pausou temporariamente o armazenamento de segredos. Nada foi salvo. A configuracao precisa ser feita pelo painel.

## Confirmacao de retorno ainda pendente

O segredo ausente explica a demora na atualizacao, mas nao explica sozinho por que o navegador foi parar em “Minhas passagens”. A configuracao publicada aponta para a rota da reserva, e os logs nao mostram a consulta de status que essa rota deveria iniciar. Antes de alterar o fluxo, confirmar no Mercado Pago a URL de retorno efetivamente usada pela preferencia do pagamento e se o navegador chegou a carregar `payment_return=1`.

Nao iniciar outra cobranca real para validar. A reserva mais recente ja consta como paga; validar a atualizacao do webhook e a URL de retorno usando o ambiente de teste ou sandbox, se disponivel.
