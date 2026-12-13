# Plano: cancelamento de passagens e reembolso

**Criado em:** 13/12/2026  
**Status:** planejamento; nenhuma implementação iniciada.

## Objetivo

Permitir que o cliente cancele uma ou mais passagens de uma reserva até o horário programado de embarque. Cancelar não garante reembolso: o padrão é reembolso de 0%, e o gerente pode configurar um reembolso parcial para cancelamentos feitos com a antecedência definida na política.

## Regras definidas

- O cliente escolhe quantas passagens da reserva quer cancelar; não precisa cancelar a reserva inteira.
- O cancelamento pode ser solicitado até o horário programado de embarque/partida, inclusive nesse horário. Depois desse instante, não pode mais ser solicitado pelo portal.
- Cancelamento e reembolso são decisões separadas: se não houver configuração do gerente, o cliente ainda pode cancelar até o embarque, mas recebe R$ 0,00 de reembolso.
- O gerente pode configurar uma porcentagem de reembolso e a antecedência mínima para recebê-lo. Dentro desse prazo, aplica-se o percentual configurado; depois dele, mas ainda antes ou no horário do embarque, o cliente pode cancelar sem reembolso.
- A política aplicada é a que estava vigente quando a reserva foi feita. Mudanças feitas depois valem somente para novas reservas.
- Pagamentos online processados pelo Mercado Pago podem ter reembolso automático.
- Para pagamentos realizados fora do Mercado Pago, o sistema registra uma solicitação para o gerente fazer e confirmar a devolução por fora.

## O que existe hoje

- O cliente consulta reservas em **Minhas passagens**, mas ainda não existe ação de cancelamento.
- O banco registra o valor total (`payment_amount`), método, quantidade de passageiros, data e horário da viagem, além dos estados `paid`, `refund_pending` e `refunded`.
- Não há estado específico para reembolso parcial nem histórico de solicitações de cancelamento.
- A função `refundPayment` em `supabase/functions/_shared/payments.ts` chama a API do Mercado Pago sem informar valor no corpo, o que solicita reembolso integral. Hoje ela é usada como compensação para pagamentos aprovados que não podem ser liquidados; não implementa cancelamento iniciado pelo cliente.
- O portal do cliente consulta reservas pelo e-mail verificado, e as políticas RLS atuais não permitem ao cliente atualizar diretamente o pagamento.

Arquivos relevantes:

- [`src/pages/CustomerPortalPage.jsx`](../src/pages/CustomerPortalPage.jsx): lista e estados das passagens do cliente.
- [`src/data/customerAuth.js`](../src/data/customerAuth.js): consulta de reservas do cliente autenticado.
- [`src/pages/ManagementPage.jsx`](../src/pages/ManagementPage.jsx): configuração atual do gerenciamento.
- [`supabase/functions/_shared/payments.ts`](../supabase/functions/_shared/payments.ts): verificação, liquidação e reembolso atuais.
- [`supabase/functions/mercadopago-webhook/index.ts`](../supabase/functions/mercadopago-webhook/index.ts): notificações do Mercado Pago.
- [`supabase/migrations/20261104000000_mercadopago_pix.sql`](../supabase/migrations/20261104000000_mercadopago_pix.sql): valores e estados de pagamento atuais.

## Configuração pelo gerente

Adicionar uma seção **Política de cancelamento** no gerenciamento com:

- Porcentagem de reembolso, validada entre 0% e 100%.
- Prazo mínimo de antecedência para reembolso, configurado em dias inteiros e horas de 0 a 23 antes do horário programado de embarque.
- O padrão, quando o gerente ainda não configurou a política, é 0% de reembolso. Isso não desativa o cancelamento.
- Um resumo legível da regra, por exemplo: “Você pode cancelar até o embarque. Reembolso de 50% para cancelamentos feitos com pelo menos 1 dia e 6 horas de antecedência; depois desse prazo, sem reembolso”.

Salvar a política por cliente com versão e data de atualização. No checkout, informar que o cliente pode cancelar até o embarque e mostrar a condição de reembolso vigente; copiar a política para a reserva para aplicar a condição acordada mesmo se o gerente editar a política mais tarde. Reservas antigas sem essa cópia não recebem reembolso retroativo: aplicar o padrão de 0%, mas manter o cancelamento disponível até o embarque.

## Fluxo do cliente

1. Em **Minhas passagens**, mostrar **Cancelar passagens** para reservas pagas ainda não canceladas enquanto o horário programado de embarque ainda não tiver passado.
2. Se a compra tiver mais de uma passagem, permitir selecionar a quantidade a cancelar, limitada ao saldo ainda ativo.
3. Antes da confirmação, exibir quantas passagens serão canceladas e o valor estimado do reembolso. Informar explicitamente “Sem reembolso (R$ 0,00)” quando não houver política configurada ou quando a antecedência mínima não for atendida.
4. Se estiver fora do prazo de reembolso, mas ainda antes ou no horário do embarque, permitir o cancelamento sem reembolso.
5. Se o pagamento foi feito pelo Mercado Pago, solicitar o reembolso automaticamente. Se foi feito por outro meio, registrar a solicitação para o gerente.
6. Mostrar o resultado como confirmado, em processamento ou aguardando ação do gerente. Não indicar sucesso antes da confirmação do provedor ou do gerente.

O cliente seleciona a quantidade de passagens, não pessoas específicas. O sistema seleciona os assentos dessa compra de forma determinística e mostra quais serão liberados antes da confirmação.

## Cálculo do prazo e do valor

- Calcular o horário programado de embarque usando `travel_date` e `departure` no fuso `America/Sao_Paulo`; usar o horário do servidor, não o relógio do navegador.
- Elegibilidade para cancelar: a solicitação é aceita enquanto `agora <= embarque`. Depois do horário de embarque, rejeitar o cancelamento. No instante exato do embarque, ainda aceitar.
- Elegibilidade para reembolso: sem política configurada, o percentual é 0%. Com política, o limite é `embarque - (dias × 24 horas + horas)`. Uma solicitação exatamente nesse limite recebe o percentual configurado; depois dele, mas até o embarque, recebe 0% e o cancelamento continua permitido.
- Calcular o valor com base na parcela efetivamente paga correspondente às passagens selecionadas, multiplicada pela porcentagem da política congelada na reserva, arredondando para centavos de real.
- Controlar valores já devolvidos para que pedidos repetidos não devolvam mais que o total originalmente pago. Se o resultado for zero, não chamar a API de reembolso; concluir o cancelamento e liberar os assentos sem aguardar uma devolução.
- Se não houver um valor pago confiável para as passagens selecionadas, interromper a devolução automática e encaminhar para análise, sem inventar um valor.

## Reembolso e persistência

- Usar o identificador do pagamento original e as credenciais Mercado Pago já armazenadas no servidor; nunca expor tokens no navegador.
- O endpoint oficial de reembolso aceita um campo `amount` para devolução parcial. A integração atual envia `{}` e, por isso, pede devolução integral.
- Cada solicitação precisa de ID próprio e chave de idempotência estável, para permitir retentativas sem duplicar o reembolso.
- Criar registros de cancelamento/reembolso com reserva, quantidade, percentual e prazo congelados, valor calculado, método, origem da solicitação, estado, referência de reembolso do provedor e horários.
- Representar separadamente cancelamento de passagem e estado do pagamento. Incluir estados claros para reembolso parcial, total, pendente e falha; não marcar um reembolso parcial como integral.
- Executar validação de dono da reserva, regra, prazo, quantidade disponível e limite acumulado no servidor, em operação transacional. O cliente não pode enviar seu próprio percentual ou valor de reembolso.
- Manter os assentos em estado de cancelamento pendente até o reembolso ser confirmado. Liberar após confirmação do reembolso; para valor zero, liberar ao concluir o cancelamento; para pagamento externo, liberar após o gerente confirmar a devolução.
- Registrar eventos de webhook e reconciliação sem permitir que uma notificação atrasada transforme um reembolso parcial em integral.

## Pagamentos feitos fora do Mercado Pago

Dinheiro, transferência direta ou outros meios não têm um pagamento original que o Mercado Pago possa estornar. Nesses casos:

- Calcular e registrar o valor esperado conforme a política.
- Criar uma solicitação visível ao gerente, indicando cliente, reserva, quantidade e valor esperado.
- O gerente realiza a devolução fora do sistema e confirma o valor efetivamente devolvido e a data.
- O sistema só então conclui o cancelamento e libera os assentos correspondentes.
- Se o valor calculado for R$ 0,00, não é necessária ação financeira do gerente: concluir o cancelamento e liberar os assentos.

## Etapas de implementação

1. Persistir a política por cliente e apresentá-la no checkout; salvar a versão da política junto a cada nova reserva.
2. Definir o modelo de cancelamentos por passagem e estados distintos para cancelamento, reembolso parcial, total, pendente e falha.
3. Implementar uma Edge Function autenticada que valide usuário, reserva, e-mail verificado, prazo, quantidade cancelável e valor no servidor.
4. Estender a integração do Mercado Pago para reembolso parcial com valor e chave idempotente por solicitação.
5. Adicionar a ação e a confirmação no portal do cliente, incluindo o seletor de quantidade, estimativa e atualização do estado.
6. Adicionar ao gerenciamento uma fila de solicitações de pagamento externo e confirmação de devolução pelo gerente.
7. Integrar as mudanças com a ocupação de assentos para liberar somente as passagens efetivamente canceladas.
8. Testar no ambiente de teste do Mercado Pago e validar os casos de reembolso parcial antes de publicar.
9. Ao final da implementação e dos testes, aplicar as migrations pendentes no Supabase de desenvolvimento, verificar que todas foram registradas e testar o fluxo com o esquema atualizado. Só então publicar as mudanças; executar migrations em produção apenas com autorização explícita.

## Testes de aceitação

- Percentuais 0%, parcial e 100% calculam valores corretos e nunca excedem o total pago.
- Cancelamento sem reembolso continua disponível sem política configurada e libera as passagens sem chamar o Mercado Pago.
- O cancelamento é aceito exatamente no horário programado de embarque e rejeitado logo depois.
- O cálculo do reembolso respeita exatamente o limite de dias/horas antes do embarque, incluindo solicitações no limite e logo após; perder esse limite zera o reembolso, não o direito de cancelar antes do embarque.
- O período usa o horário de São Paulo e não depende da hora local do navegador.
- Uma reserva com várias passagens permite cancelar apenas a quantidade selecionada; solicitações sucessivas não cancelam mais passagens nem reembolsam acima do saldo.
- Pagamento Mercado Pago gera reembolso parcial pelo valor calculado e retries com a mesma chave não duplicam a devolução.
- Falhas ou respostas ambíguas do provedor ficam pendentes para reconciliação; a interface não mostra sucesso prematuro.
- Pagamentos fora do Mercado Pago geram solicitação para o gerente e não são apresentados como reembolso automático.
- Solicitações não autorizadas, reservas de outro cliente, reservas não pagas e reservas já canceladas são rejeitadas.
- Assentos só são liberados quando as regras de confirmação do reembolso/cancelamento forem atendidas.
- Reembolsos antigos continuam aparecendo corretamente; registros antigos sem política congelada não recebem uma regra retroativa silenciosa.
- Sem política configurada, a tela informa reembolso de R$ 0,00, mas ainda permite cancelar até o embarque.

## Dependências e riscos

- Requer acesso às credenciais do Mercado Pago já configuradas nas Edge Functions e teste com contas de teste; nunca testar criando reembolso real sem autorização.
- Pagamentos manuais não podem ser devolvidos automaticamente pelo Mercado Pago; dependem de ação e confirmação do gerente.
- É necessário manter histórico e idempotência porque a chamada externa e a gravação no banco não formam uma única transação.
- As regras legais e comerciais de cancelamento precisam ser revisadas antes de ativar a política em produção.
- O endpoint documentado pelo Mercado Pago suporta reembolsos parciais e integra reembolso por `amount` com `X-Idempotency-Key`.

## Referência

- [Mercado Pago: Create Partial/Full Refund](https://www.mercadopago.com.br/developers/en/reference/online-payments/checkout-api-payments/create-refund/post)
