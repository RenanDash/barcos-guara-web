# Plano: promoções e cupons

**Criado em:** 13/12/2026  
**Status:** implementação no repositório concluída; aplicar a migração no Supabase e publicar a Edge Function atualizada antes de usar.

## Objetivo

Permitir que cada gerente crie e gerencie promoções com um código escolhido por ele, e que o passageiro aplique esse código antes de escolher a forma de pagamento. O desconto deve ser validado no servidor, refletido no valor cobrado e registrado na reserva.

## O que existe hoje

- O formulário de reserva permite aplicar ou remover um cupom e revisar subtotal, desconto e total antes do pagamento.
- O checkout valida o desconto novamente no banco; se as condições mudarem desde a prévia, apresenta os novos valores e aguarda a revisão do cliente.
- O gerente pode criar, editar, ativar e desativar promoções no gerenciamento.
- O código e o desconto aplicado são registrados na reserva e apresentados no histórico.
- A implementação local está concluída, mas a migração ainda precisa ser aplicada no Supabase e a Edge Function precisa ser publicada.

Arquivos relevantes:

- [`src/pages/ClientPage.jsx`](../src/pages/ClientPage.jsx): fluxo público de reserva e seleção de pagamento.
- [`src/pages/ManagementPage.jsx`](../src/pages/ManagementPage.jsx): configurações e gerenciamento do gerente.
- [`supabase/functions/create-pix-payment/index.ts`](../supabase/functions/create-pix-payment/index.ts): criação da reserva pendente e início do pagamento Pix/cartão.
- [`supabase/migrations/20261104000000_mercadopago_pix.sql`](../supabase/migrations/20261104000000_mercadopago_pix.sql): cálculo e persistência do valor de reservas com pagamento.
- [`supabase/migrations/20261107000000_mercadopago_credit_card.sql`](../supabase/migrations/20261107000000_mercadopago_credit_card.sql): integração do método de pagamento com cartão.
- [`supabase/migrations/20261213130300_promotions.sql`](../supabase/migrations/20261213130300_promotions.sql): cadastro de promoções, validação e cálculo transacional do desconto.

## Regras implementadas

- O gerente escolhe um código com exatamente quatro letras seguidas de dois números, por exemplo `AMOR26`.
- Normalizar espaços externos e letras minúsculas para maiúsculas antes de validar.
- O código deve ser único dentro da empresa do gerente, sem diferenciar maiúsculas de minúsculas. Empresas diferentes podem usar o mesmo código.
- Uma reserva aceita no máximo um cupom.
- O gerente pode ativar ou desativar uma promoção, definir validade em dias a partir da criação e limitar a quantidade de usos. Pode combinar os limites; a promoção termina ao atingir o primeiro.
- O desconto nunca pode deixar o total abaixo de zero nem ultrapassar o subtotal da reserva.
- O desconto percentual ou fixo é aplicado ao subtotal da reserva inteira.
- Um desconto de 100% confirma a reserva sem iniciar pagamento.
- A reserva deve guardar o código e o valor efetivo do desconto, para que o histórico continue correto caso o gerente edite ou desative a promoção depois.

### Contagem de usos

Pagamentos confirmados, reservas sem cobrança finalizadas e pagamentos pendentes ainda válidos ocupam uma utilização. Tentativas pendentes expiradas ou falhas deixam de ocupar uma utilização. O cálculo final e o bloqueio contra usos concorrentes acontecem no banco.

## Experiência implementada do gerente

O gerenciamento inclui a seção **Promoções**, com:

- Lista de promoções, código, tipo e valor do desconto, validade, limite de usos e estado.
- Formulário para criar e editar o código e as regras escolhidas.
- Validação imediata do formato e detecção de código duplicado para a empresa.
- Ação clara para ativar ou desativar sem apagar o histórico das reservas já feitas.
- Erros explícitos ao salvar; não mostrar sucesso se a persistência falhar.

O gerenciamento de promoções deve obedecer ao padrão visual de diálogos do projeto: botão X para fechar, sem botão Cancelar ou Voltar usado apenas para dispensar o diálogo.

## Experiência implementada do cliente

1. Na primeira etapa do formulário da reserva, adicionar o campo **Cupom promocional** e a ação **Aplicar**, antes da escolha de Pix ou cartão.
2. Permitir remover ou substituir o cupom aplicado antes de iniciar o pagamento.
3. Informar de forma objetiva se o código foi aplicado ou por que não pôde ser aplicado (inválido, inativo, vencido ou com o limite de usos atingido).
4. Atualizar o resumo da reserva para exibir subtotal, desconto e total final antes de avançar ao pagamento.
5. Se o valor ou disponibilidade da promoção mudar antes da finalização, recalcular no servidor e informar o novo resultado antes de cobrar.

O campo pertence ao fluxo público de reserva, não ao portal **Minhas passagens** nem à página externa do Mercado Pago.

## Modelo de dados e segurança

- A tabela de promoções é vinculada ao `client_slug` e armazena código normalizado, tipo/valor do desconto, validade, estado e datas de criação/atualização.
- A migração inclui índices e restrições para impedir códigos duplicados por empresa.
- Restringir leitura e alteração das promoções ao gerente vinculado à empresa. O cliente público não deve poder listar os códigos cadastrados.
- Para permitir a verificação antes do pagamento, expor somente uma função controlada que receba empresa e código e retorne o resultado necessário para apresentar a estimativa; não retornar a lista de promoções.
- Revalidar o código e recalcular o desconto dentro da operação de criação da reserva pendente. Não confiar em preço, valor de desconto ou total enviado pelo navegador.
- Persistir na reserva a promoção aplicada e, no mínimo, o subtotal, o desconto efetivo e o total cobrado. O valor passado ao Mercado Pago deve vir desse cálculo do servidor.
- Preservar idempotência: a mesma tentativa de pagamento não pode trocar silenciosamente o código nem recalcular com regras inconsistentes. Uma nova escolha de cupom deve iniciar uma nova tentativa conforme as regras existentes de checkout.
- Na ausência de cupom, manter exatamente o cálculo e comportamento atuais.

## Estado da implementação

- Regras definidas: desconto percentual ou fixo; aplicável a todas as viagens; validade em dias, limite de usos, ambos ou nenhum; descontos aplicados ao subtotal da reserva.
- Migração do banco, gerenciamento, prévia do cupom, validação transacional, checkout e histórico implementados no repositório.
- Build e testes automatizados locais concluídos.
- **Pendente para publicação:** aplicar a migração no Supabase, publicar `create-pix-payment` e confirmar Pix/cartão no ambiente de desenvolvimento.

## Testes de aceitação

- Códigos válidos com letras minúsculas são normalizados e aplicados corretamente.
- Código com formato incorreto, duplicado na mesma empresa, inativo ou fora da vigência não concede desconto.
- O mesmo código pode existir em empresas diferentes, mas não duas vezes na mesma empresa.
- A prévia apresenta subtotal, desconto e total corretos; trocar ou remover o código atualiza os valores.
- Se a promoção mudar entre a prévia e o checkout, nenhuma cobrança começa até o cliente revisar o valor atualizado.
- Valores enviados pelo navegador não conseguem alterar o desconto nem reduzir indevidamente o pagamento.
- Pix e cartão cobram o mesmo total validado no servidor.
- A reserva registra o código e o desconto concedido; desativar ou editar a promoção não altera reservas anteriores.
- Falhas na validação ou persistência aparecem como erro, sem indicar que o cupom ou pagamento teve sucesso.
- Reservas sem cupom continuam funcionando como antes.
- Um desconto integral registra a reserva sem chamar o Mercado Pago.
