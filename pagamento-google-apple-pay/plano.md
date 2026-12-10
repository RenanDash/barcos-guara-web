# Projeto: pagamento por Google Pay e Apple Pay

Criado em 09/12/2026. Status: **proposta**. Nada foi implementado. Antes de codar, este projeto ainda passa pelo pipeline (architect → checkpoint → programmer → QA).

> **Superado em parte (09/12/2026):** o usuário decidiu que Google Pay e Apple Pay **não** passam pelo Mercado Pago e que a habilitação é **por loja**. As partes de MP (opção A, seções 5 a 7) não valem mais. O plano técnico que vale está em `plano-tecnico.md`, nesta mesma pasta.

---

## 1. Resumo

O cliente toca em **"Pagar com Google Pay"** (Android/Chrome) ou **"Pagar com Apple Pay"** (iPhone/Mac/Safari) e confirma com a digital, o rosto ou a senha do aparelho. Ele não digita número de cartão, validade nem CVV.

Para o restaurante, é um **pagamento de cartão de crédito comum**. O dinheiro cai na conta Mercado Pago da loja, como já acontece hoje com o cartão do Brick, e o pedido chega no AllFood como **"web credito"**. **Nada muda no PDV.**

**Recomendação:** usar o **próprio Mercado Pago** (opção A, seção 4), que já está integrado. Começar pelo **Google Pay**, que é mais simples e cobre a maioria dos celulares no Brasil. O **Apple Pay** vem depois. Antes de qualquer código, há uma conversa obrigatória com o comercial do Mercado Pago (seção 7).

---

## 2. Como é o pagamento hoje (ponto de partida)

Fonte: código atual do `cardapiowebvite` e do backend `AllFoodOnlineAnalytics`.

| Peça | Onde | O que faz |
|---|---|---|
| Brick de pagamento | `cardapiowebvite/src/pages/pagamento/components/MercadoPago.tsx` | `Payment` do `@mercadopago/sdk-react` com **Pix** (`bankTransfer`) e **cartão de crédito** (`creditCard`). |
| Onde aparece | `BlocoPagamento.tsx` | Aparece só se a loja tem `mp.public_key` e `temPix` ou `temCartao` (`useEmpresaStore().temMercadoPago()`). |
| Credenciais | tabela `mercadopago` (conexão `mysql2`, model `App\Models\allfood\MercadoPago`) | **Cada restaurante tem a própria conta MP** (`public_key` e `access_token` por `numeroEmpresa_FK`). |
| Cobrança | `POST deliverywebnovo/pagar` → `deliverywebnovo\pagamentoController@pagar` → `MercadoPagoApi::criarPagamento` (`/v1/payments`) | O **valor é calculado no servidor**. Para cartão, manda `token`, `installments`, `issuer_id` e `payer`. A idempotência usa `X-Idempotency-Key` = token do pedido. |
| Confirmação | `pagamento/status` (polling), `mp/webhook` e o comando `ReconciliarDeliveryWebNovo` | Garantem que o pedido seja criado mesmo se o cliente fechar a página. |
| Pedido no PDV | `PedidoFinalizador::pagamentoIdGenerico` | `credit_card` → **"web credito"**, `pix` → "web pix". |
| Cartão em análise | `PixQRCode` / `BannerPixPendente` (`ehPagamentoPix`) | Já tem a tela "Pagamento em análise" para cartão `in_process`. |

**Operações:** pagamento online existe hoje **só no delivery**. A mesa não cobra pelo app, porque a conta é fechada no caixa. O balcão ainda não existe.

---

## 3. Como Google Pay e Apple Pay funcionam (conceito)

1. A loja mostra o botão da carteira, mas **só se o aparelho e o navegador suportarem** (Chrome com Google Pay, Safari com Apple Pay).
2. O cliente toca no botão. Abre a folha nativa do Google ou da Apple com o valor e o cartão salvo na carteira, e ele confirma com biometria.
3. A carteira devolve um **token criptografado** (não é o número do cartão).
4. Esse token vai para o **gateway** (aqui, o Mercado Pago), que o descriptografa e o transforma num **card token** normal.
5. O nosso backend cobra esse card token como cobra qualquer cartão hoje: valor do servidor, idempotência, webhook.

Pontos importantes:

- **Segurança/PCI:** nenhum dado de cartão passa pelo nosso servidor, como já acontece hoje com o Brick.
- **Antifraude:** o token já vem autenticado pelo aparelho (3DS por criptograma). Costuma ter **mais aprovação e menos chargeback** que o cartão digitado.
- **Parcelamento:** é possível, mas no cardápio faz sentido **só à vista (1x)**.

---

## 4. Opções

### Opção A: Mercado Pago "Quick Checkout" (Google Pay + Apple Pay) **[recomendada]**

O Mercado Pago tem documentação oficial para os dois, usando o SDK JS (`mp.quickCheckout()` com `checkoutTypes: ['googlePay', 'applePay']`).

- O front recebe `onTokenGenerated(token, bin, paymentMethodId)`. O `paymentMethodId` é `visa`, `master` ou `amex`.
- O backend cobra com o Access Token da loja.

**Vantagens**
- Reaproveita **tudo** o que já existe: conta MP por loja, `/pagar`, idempotência, webhook, reconciliação, tela de "em análise", mapeamento "web credito" no PDV.
- O dinheiro continua indo direto para a conta MP do restaurante. Não muda contrato nem repasse.
- A troca do token da carteira por card token fica por conta do MP, então não precisamos de certificado de descriptografia.

**Desvantagens e riscos**
- **Exige habilitação comercial** da conta no MP. A documentação diz que é preciso acionar o time comercial. Falta saber se é por conta de cada restaurante ou se dá para habilitar como plataforma.
- É um componente **separado do Payment Brick**: a documentação não mostra carteira dentro do Brick. Aparecem botões acima do Brick, não uma opção dentro dele.
- Os exemplos da documentação cobram pela **Orders API (`/v1/orders`)**, e nós usamos **`/v1/payments`**. Precisa confirmar se o card token da carteira funciona em `/v1/payments`. Se não funcionar, abrimos um caminho novo no backend (e o webhook de "order" é diferente).
- Limitações das carteiras:
  - Google Pay web: só Chrome, Visa/Master/Amex, só cartões tokenizados em Android (`CRYPTOGRAM_3DS`).
  - Apple Pay web: só Safari (iOS/macOS) e só Visa/Master.
  - **Elo e Hipercard ficam de fora.** Quem tem esses cartões continua pagando pelo Brick.
- **Apple Pay tem a parte trabalhosa** (seção 6).

### Opção B: Checkout Pro do Mercado Pago (redireciona para a página do MP)

O cliente sai do cardápio, paga numa página do MP e volta.

- Vantagem: quase nada para integrar. As carteiras, se o MP oferecer nessa página, vêm "de graça".
- Desvantagens:
  - Não confirmei que o Checkout Pro mostra Google Pay ou Apple Pay no Brasil. **Precisa confirmar com o MP.**
  - O cliente sai do app no meio do pedido, o que piora a conversão.
  - Duplica o fluxo de confirmação que já foi feito e testado (token, polling, "em análise").
- **Não recomendo**, a não ser como tapa-buraco.

### Opção C: Trocar ou somar outro gateway com suporte de plataforma (Stripe Connect, Adyen for Platforms, Pagar.me etc.)

Esses gateways têm modelo de **plataforma**: a Dalcatech teria uma conta mãe e os restaurantes, subcontas. O registro de domínio do Apple Pay é feito por API, uma vez só.

- Vantagem: Apple Pay e Google Pay com menos burocracia por loja. Um único fluxo de onboarding.
- Desvantagens:
  - **Todo restaurante teria que abrir conta nova e aceitar outro contrato e outras taxas.**
  - O Pix e o cartão que já funcionam no MP passariam a conviver com outro gateway (ou seriam migrados).
  - Reescreve backend, webhook e reconciliação.
  - Mexe em dinheiro de cliente real. É projeto grande.
- **Só faz sentido** se o MP disser que não habilita carteira para o nosso modelo de várias lojas.

### Opção D: Não integrar carteira agora

O Pix já resolve o "pagar rápido no celular" para boa parte dos clientes.

- Vantagem: custo zero.
- Desvantagem: quem prefere cartão continua digitando os dados. A ideia aqui é registrar o motivo da decisão, caso esta seja a escolha.

### Comparativo

| | A: MP Quick Checkout | B: Checkout Pro | C: Outro gateway | D: Nada |
|---|---|---|---|---|
| Esforço | Médio | Baixo | Alto | Zero |
| Muda conta do restaurante | Não (só habilitação) | Não | **Sim** | Não |
| Cliente sai do app | Não | **Sim** | Não | Não |
| Reaproveita o fluxo atual | Quase todo | Pouco | Pouco | Todo |
| Apple Pay por loja | Trabalhoso (seção 6) | Por conta do MP | Simples (API de plataforma) | — |
| Risco | Médio | Baixo/médio | Alto | — |

---

## 5. Arquitetura proposta (opção A)

### 5.1 Configuração por loja (backend)

Na tabela `mercadopago`, ou em outra que o architect indicar, acrescentar por loja:

- `temGooglePay` (bool) e `temApplePay` (bool): o restaurante liga ou desliga, e só depois de o MP habilitar a conta;
- dados do Apple Pay: `applePayMerchantId` (`merchant.xxx`) e `applePaySessionId` (public hash do certificado, que o MP fornece);
- dado do Google Pay: `googlePayMerchantId`, se for por loja (pode ser um só da Dalcatech, ver seção 7).

A carga da loja já devolve `mp.pagamento.temPix` / `temCartao`. Passa a devolver também `temGooglePay`, `temApplePay` e os ids **públicos** necessários. **Nunca** o access token.

### 5.2 Front (`cardapiowebvite`)

- Componente novo `CarteirasDigitais.tsx` em `pages/pagamento/components/`, mostrado no `BlocoPagamento` **acima** do Brick quando a loja tem a carteira ligada.
- **Detectar suporte antes de mostrar:**
  - Apple: `window.ApplePaySession?.canMakePayments()`;
  - Google: `onReady` do SDK.
  - Sem suporte, o botão não aparece e o cliente usa o Brick normalmente.
- **As mesmas travas do `onSubmit` do Brick** antes de abrir a carteira: taxa de entrega confirmada (`isBuscarNoLocal` / `taxaEntrega`), casa aberta (`verificarCasaAberta`) e pagamento pendente (409).
  - Extrair essas travas para uma função compartilhada usada pelos dois. Não copiar.
- `onTokenGenerated` → chama o mesmo `pagarPedidoMercadoPago` com `dadosPagamento = { token, payment_method_id: paymentMethodId, installments: 1, carteira: 'google_pay' | 'apple_pay', payer }`.
- Os estados seguintes (aprovado, recusado, em análise, divergência) **reusam o que já existe** no `usePagamentoStore` / `PixQRCode` / `BannerPixPendente`. Um pagamento de carteira é "cartão" para o `ehPagamentoPix`.
- **Não amarrar à operação delivery.** O componente depende só de "a operação tem pagamento online" (`OPERACAO.recursos`), para o balcão (fluxo rápido, onde carteira faz muito sentido) usar sem retrabalho. A mesa não muda.

### 5.3 Backend (`deliverywebnovo\pagamentoController`)

- `montarBodyMp`: aceitar `dadosPagamento.carteira`. O body continua com `token`, `payment_method_id`, `installments = 1` e o valor do servidor.
- **`payer.email`:** o Brick pede o e-mail, mas o botão de carteira não. Opções, que são **decisão de negócio**:
  1. usar o e-mail do cadastro do cliente, se houver;
  2. pedir o e-mail antes do botão;
  3. e-mail genérico da loja (pode piorar o antifraude do MP).
- Se o MP exigir `/v1/orders` para carteira: criar `MercadoPagoApi::criarOrder`, mantendo `external_reference` = token e `X-Idempotency-Key`. O webhook passa a tratar o tópico de order além de payment.
- Registrar `carteira` no `DeliveryPedidoNovo` (evento `registrarEvento('mp_enviando', …)` e uma coluna, se for para relatório).
- `PedidoFinalizador`: **sem mudança**. `credit_card` já vira "web credito".

### 5.4 Hospedagem (Amplify) e domínio

- **Apple Pay:** cada domínio onde o botão aparece tem que estar **verificado na Apple**, servindo `/.well-known/apple-developer-merchantid-domain-association.txt`.
  - Colocar o arquivo em `cardapiowebvite/public/.well-known/`.
  - Conferir se a regra de SPA e a regravação de preview `og:` do Amplify **não** desviam esse caminho para o `index.html` ou para o backend.
  - Se algum restaurante usa **domínio próprio**, cada domínio precisa ser verificado.
- **HTTPS** obrigatório. Já temos.
- Se o cardápio for aberto dentro de iframe em algum lugar, o iframe precisa de `allow="payment *"`.

### 5.5 Dados para relatório (skill `guardar-dados`)

**Sugestão:** guardar no banco `api` (tabela de histórico), por pedido pago online, o meio usado (`pix`, `cartao_digitado`, `google_pay`, `apple_pay`) e se foi aprovado ou recusado. Com isso dá para medir se a carteira aumenta a conversão e a aprovação, e decidir se vale estender para outras lojas. Excluir as lojas de homologação (`cnpj NOT LIKE '00906885%'`).

---

## 6. O peso do Apple Pay com várias lojas

O Google Pay é relativamente simples. O Apple Pay exige, pela documentação do MP:

1. Conta **Apple Developer** (paga, anual). Seria a da Dalcatech.
2. Criar um **Merchant ID** (`merchant.xxx`).
3. **Registrar e verificar o domínio** (arquivo `.well-known`).
4. Gerar **dois certificados** usando a **API do MP com o access token da conta** (Merchant Identity e Payment Processing), assinar no portal da Apple e devolver ao MP.
5. Verificar o domínio de novo depois de cada certificado.

O certificado é gerado **com o access token de uma conta MP**. Como cada restaurante tem a sua conta, a leitura mais provável é **um Merchant ID e um par de certificados por restaurante**, todos no Apple Developer da Dalcatech. Isso é um passo manual de onboarding para cada loja que ligar o Apple Pay, e **precisa ser confirmado com o MP** (seção 7).

Por isso a sugestão é **fase 1 = Google Pay** e **fase 2 = Apple Pay**, começando por poucas lojas.

---

## 7. Perguntas para o Mercado Pago (antes de qualquer código)

1. A carteira (Google Pay / Apple Pay) é **habilitada por conta** de cada restaurante ou existe habilitação para **plataforma/integrador**, com uma aplicação Dalcatech atendendo várias contas?
2. **Apple Pay com várias contas:** é preciso um Merchant ID e certificados **por conta MP**, ou um Merchant ID da Dalcatech serve para todas?
3. **Google Pay:** o `merchantId` do Google Pay & Wallet Console pode ser **um só da Dalcatech** para todas as lojas?
4. O card token gerado pela carteira pode ser cobrado em **`/v1/payments`**, como fazemos hoje, ou só em **`/v1/orders`**?
5. **Taxa** do pagamento por carteira: é a mesma do cartão de crédito da conta?
6. `payer.email` e `payer.identification` (CPF) são **obrigatórios** para carteira? A documentação da Apple marca o CPF como obrigatório e a do Google, como opcional.
7. As carteiras funcionam **dentro do Checkout Pro** no Brasil? (Isso define se a opção B existe.)
8. Ambiente de **teste**: como testar Apple Pay e Google Pay sem cobrança real?

---

## 8. Fases sugeridas

| Fase | O quê | Depende de |
|---|---|---|
| 0 | Respostas do MP (seção 7) e escolha final da opção | Comercial |
| 1 | **Google Pay** no delivery: config por loja, `CarteirasDigitais`, backend, teste em 1 loja de homologação (`00906885…`) | Fase 0 |
| 2 | **Apple Pay**: Apple Developer, Merchant ID, domínio no Amplify, certificados, botão | Fase 1 estável |
| 3 | Liberar para lojas reais aos poucos e acompanhar os dados de conversão (5.5) | Fase 2 |
| Futuro | Balcão (fluxo rápido) reaproveita o mesmo componente | Balcão existir |

---

## 9. Testes

- **Unitário (Vitest):** a função de travas compartilhada, a montagem do `dadosPagamento` da carteira e a decisão de mostrar ou esconder o botão (com e sem suporte, loja ligada ou desligada).
- **E2E (Playwright):** o Chrome do Playwright não tem carteira. Testar com o **SDK simulado**: o botão aparece quando a loja tem a carteira, `onTokenGenerated` chama o `/pagar` com o payload certo, recusado mostra a mensagem certa, em análise cai na tela existente.
  - Pedido real só a pedido, no máximo ~3 (regra de impressões).
- **Manual:** iPhone (Safari) e Android (Chrome) reais, com cartões de teste do MP, na loja de homologação.
- **Invariantes** (`npm run invariantes`): não muda nada no leitor da mesa nem em entrega/retirada, mas a suíte deve continuar passando.

---

## 10. Impacto por operação

- **Delivery:** é onde entra. O Pix e o cartão do Brick continuam iguais, e a carteira é uma opção a mais.
- **Mesa:** não muda (não há pagamento online na mesa).
- **Balcão:** o componente é feito sem amarrar ao delivery, para ser reaproveitado quando o balcão entrar.
- **PDV / AllFood:** não muda (pedido chega como "web credito").

---

## Fontes

- Mercado Pago, Apple Pay: [introdução](https://www.mercadopago.com.br/developers/pt/docs/apple-pay/integration-models/introduction), [visão geral](https://www.mercadopago.com.co/developers/pt/docs/apple-pay/overview), [integração web](https://www.mercadopago.com.br/developers/pt/docs/apple-pay/attached-model-integration/web-integration), [certificados Apple](https://www.mercadopago.com.br/developers/pt/docs/apple-pay/obtain-apple-developer-certificates), [produção](https://www.mercadopago.com.br/developers/pt/docs/apple-pay/go-to-production)
- Mercado Pago, Google Pay: [visão geral](https://www.mercadopago.com.br/developers/pt/docs/google-pay/overview), [integração web](https://www.mercadopago.com.br/developers/pt/docs/google-pay/web-integration)
- Checkout Bricks: [visão geral](https://www.mercadopago.com.br/developers/pt/docs/checkout-bricks/overview)
- Outros gateways (referência para a opção C): [Adyen, Apple Pay](https://www.adyen.com/pt_BR/metodos-pagamento/apple-pay)
