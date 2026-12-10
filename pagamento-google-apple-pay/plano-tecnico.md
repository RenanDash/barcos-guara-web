# Plano técnico: Google Pay e Apple Pay por loja (sem Mercado Pago)

Architect, 09/12/2026. Status: **proposta para o checkpoint**. Nada foi implementado.
Substitui as partes de Mercado Pago de `.claude/planos/pagamento-google-apple-pay/plano.md`. As partes de conceito, operações e testes daquele arquivo continuam valendo onde este plano não diz outra coisa.

Marcação usada: **[confirmar]** é algo que vem da pesquisa web (que eu não li direto) ou que depende do gateway, da Apple ou do Google. Precisa de resposta antes de codar a parte afetada.

---

## 0. Resumo

- **Recomendação de gateway: Pagar.me (grupo Stone), API v5.** É o único da lista com o modelo "uma conta Google da Dalcatech + `gatewayMerchantId` = conta Pagar.me de cada loja" documentado de forma explícita. A API dele tem o que o nosso desenho de token/reconciliação precisa (referência própria no pedido, consulta e webhook). E a Stone já aparece na base de clientes (POS Stone no AllFood). Segunda opção: **Cielo**, para quem já tem e-commerce Cielo, entrando depois como segundo adaptador.
- **Arquitetura:** um módulo novo, `carteira`, no backend, com uma **interface por gateway** (adaptador). Fica ao lado do fluxo MP, sem mexer nele. Ele reaproveita a mesma tabela `delivery_pedido` (tentativa = pedido), o `PedidoFinalizador`, o token idempotente do front e as telas de estado que já existem (aprovado, recusado, em análise, divergência, sem resposta).
- **Config por loja** numa tabela nova no banco `api`, com a chave secreta cifrada. O front recebe só dados públicos, por um endpoint próprio, e **não pela carga da loja** (a carga fica em cache no S3, ver 1.3).
- **No PDV o pedido entra como `"web credito"`** (ou `"web debito"`). O AllFood só reconhece essas três strings como "pago online" e não pode ser alterado (ver 1.3, achado A1).
- **Fases:** 0 é o comercial e a descoberta, **incluindo o modelo de Apple Pay com várias lojas, que pode mudar a escolha do gateway**. 1 é a base do backend + Google Pay. 2 é Apple Pay. 3 é a liberação aos poucos + histórico.

---

## 1. Contexto

### 1.1 Requisito

O cliente do cardápio paga com Google Pay (Android/Chrome) ou Apple Pay (iPhone/Mac/Safari), sem digitar o cartão. **Cada restaurante habilita e contrata por conta própria.** O dinheiro cai na conta do restaurante no gateway, como hoje cai na conta MP dele. O Mercado Pago (Pix + cartão no Payment Brick) continua como está e não é alterado. Pagamento online existe hoje só no delivery. A mesa não cobra pelo app. O balcão vai precisar disso no futuro e não pode ficar mais difícil de entrar.

### 1.2 O que existe hoje e será reaproveitado (conferido no código)

| Peça | Onde | Uso neste projeto |
|---|---|---|
| Token da tentativa (uuid, persistido) e assinatura do carrinho | `cardapiowebvite/src/utils/enviarPedido.ts` (`montarPayloadAtual`, `obterTokenPedido`, privados) | O mesmo token liga a cobrança da carteira ao pedido. Função nova no **mesmo arquivo** para reaproveitar os privados. |
| Aplicar resposta do servidor, conferir resultado incerto, `ErroPagamentoDefinitivo` | `enviarPedido.ts` (`aplicarRespostaServidor`, `confirmarPagamentoIncerto`) | Reuso integral: a resposta da carteira vem no mesmo formato (`RespostaPagamentoNovo`). |
| Polling e recuperação depois de refresh | `hooks/usePagamentoPolling.ts` → `GET deliverywebnovo/pagamento/status` | Reuso: o backend passa a tratar tentativas de carteira nesse endpoint (desvio no topo, ver 4-D7). |
| "Pagamento em análise", banner, cancelar | `PixQRCode.tsx`, `BannerPixPendente.tsx`, `BotaoCancelarPix`, `ehPagamentoPix` | Reuso: carteira em análise cai no ramo "não é Pix". Só o texto "O Mercado Pago está analisando…" precisa ser condicional. |
| Tentativa = linha de `delivery_pedido` (banco `api`) | `App\Models\deliverywebnovo\DeliveryPedidoNovo::obterOuCriar($v, $tipo)` | Novo `tipo_pagamento = 'carteira'`. O índice único em `pagamento_token` fecha a corrida. |
| Validação + valor | `ValidacaoPedidoNovo::validar($corpo, $exigirDadosPagamento)` | Reuso com `false` (os dados da carteira são validados à parte). |
| Criação idempotente do pedido (lease + etapas) | `PedidoFinalizador::finalizar` | Reuso, com um ramo novo para carteira no mapeamento do meio de pagamento. |
| Reconciliação | `ReconciliarDeliveryWebNovo` (`tipo_pagamento='mp'`), agendado no `Console/Kernel.php` a cada 5 min | Comando **novo e separado** para carteira (o do MP não muda). |
| Log de eventos | `delivery_pagamentos_logs` via `registrarEvento` | Reuso, só com ids e status, nunca token. |

### 1.3 Achados que pesam no desenho

- **A1. O AllFood só aceita 3 strings como "pago online".** Em `GitHub/AllFood/Classes/CONTROL/Operacionais/AndroidCONTROL.cpp:1112-1130` (`CarregarPagamentoDelivery`): `"web credito"` vira "CARTAO DE CREDITO" com a moeda `deliveryweb_config.idMoedaPadraoCred`, `"web debito"` vira débito com `idMoedaPadraoDeb` e `"web pix"` vira "CARTEIRA VIRTUAL" com `idMoedaPix`. Qualquer outra string fica com `pagoOnline = "0"`. Em `CardapioWebServiceDAO.cpp:390` ela é tratada como **id de moeda** (`SELECT ... FROM moedas WHERE Id='<string>'`), o que quebra. Conclusão: **é proibido criar `"web google pay"`**. A carteira entra como `"web credito"` (ou `"web debito"`, se o gateway disser que o cartão é de débito).
- **A2. A moeda padrão de crédito é a mesma do cartão MP.** Pedido de carteira e cartão do Brick aparecem no caixa na mesma moeda, embora o dinheiro caia em contas diferentes (Pagar.me × MP). Isso é pergunta de negócio (seção 10, P3).
- **A3. Pré-requisito com efeito colateral.** Se a loja estiver com `idMoedaPadraoCred = 0`, o AllFood grava o pagamento sem bandeira (`BuscarPadraoMoedaDelivery` volta vazio). Só que o backend usa esse mesmo campo para decidir `mp.pagamento.temCartao` (`app/Models/delivery/deliveryWebConfig.php::verificaSeAceitaPixECartaoNoMercadoPago`). Uma loja com MP **só Pix** que preencher a moeda de crédito para a carteira passa a mostrar **cartão no Brick do MP**. Pergunta de negócio (P4).
- **A4. `PagamentoConfirmado` / `IdPedidoMercadoPago`.** O desktop só consulta o MP quando `pagamentoConfirmado` é '0' ou '2' (`CardapioWebServiceDAO.cpp:561-564`). Para carteira o `PedidoFinalizador` já vai gravar `'1'` e `IdPedidoMercadoPago = ''`, porque `isMercadoPago()` é falso e `desktopConfereNoMp` também. Está certo e deve continuar assim: **não colocar o id do Pagar.me em `IdPedidoMercadoPago`**, senão o desktop pode tentar conferir no MP.
- **A5. A carga da loja fica em cache no S3.** `buscaritensController::jogarJsonDoS3` serve `cnpj--delivery.json`, gerado por `salvarJsonNoS3` → `criarJsonCardapio` → `BuscarItensJson`, que inclui `'mp' => $dadosMp`. Um dado novo na carga só aparece quando o JSON é regenerado, e esse JSON é público. Por isso a config da carteira vem de um **endpoint próprio**, chamado quando a tela de pagamento abre (igual ao `apiBuscarMetodosPagamento`).
- **A6. "Valor calculado no servidor" quer dizer, na prática:** `ValidacaoPedidoNovo` soma `precoTotal` dos itens do payload, confere com `valorTotalCarrinho` e soma a taxa. Ela **não reprecifica pelo catálogo**. A carteira fica com o mesmo nível de confiança do MP. Melhorar isso está fora do escopo, mas fica registrado para o QA.
- **A7. O "Pague pelo app" depende de `temMercadoPago()`** (`BlocoPagamento.tsx`, linhas 92 e 248/254). Uma loja com carteira e sem MP não mostraria nada. É preciso generalizar para "tem pagamento online".
- **A8. `MercadoPago.tsx` chama `verificarCasaAberta()` sempre**, sem olhar `OPERACAO.recursos.verificarCasaAberta`. A trava nova da carteira deve respeitar o recurso (o balcão tem `false`).
- **A9. O texto do cartão em análise cita o MP** (`PixQRCode.tsx`, "O Mercado Pago está analisando o seu pagamento"). A mensagem de recusado de `aplicarRespostaServidor` fala em "Verifique os dados do cartão", o que não faz sentido em carteira.
- **A10. `RespostaMercadoPago.id: number`** (`types/mercadoPago.ts`). Os ids do Pagar.me são strings (`ch_…`/`or_…`). O tipo precisa virar `number | string`.
- **A11. O deploy do front zipa com `bestzip ... *`** (`cardapiowebvite/deploy.cjs:88`). O glob `*` provavelmente **não pega pastas com ponto** (`.well-known`). Para o Apple Pay isso precisa ser corrigido e conferido no zip.
- **A12. Simulador E2E rígido.** `teste/helpers/pagamentoSimulado.ts` (`simularBackendDePagamento`) **aborta qualquer rota de `/deliverywebnovo/` fora do roteiro** e o `afterEach` do spec 09 exige `inesperados` vazio. O `GET carteira/config` novo quebraria os 63 testes do spec 09 se o simulador não responder por padrão `{googlePay:null, applePay:null}`.
- **A13. Base instalada de adquirentes (AllFood, só leitura).** Existem integrações com SiTef (TEF multi-adquirente), **Cielo LIO** (a mais citada: `AllFoodLioCONTROL.cpp`, `PagamentoCONTROL.cpp`), **POS Stone** (`ComandasCONTROL.cpp:1288`, "CIELO LIO / POS STONE"; no backend, `smartposmonitoramento` "Stone Offline"), PagSeguro (`caixa.possuiTerminalPagSeguro`) e MP Point. No banco de teste aparecem as tabelas `allfood_lio_pagamentos` e `terminais_pagseguro` (consulta `listar_tabelas` com filtro "pag"). **Não consegui medir quantas lojas usam cada uma.** O banco de teste é de uma loja só, e o usuário `claude_leitura` do RDS só enxerga `api.*` e está bloqueado neste projeto. Ponto importante: **contrato de maquininha não é contrato de e-commerce.** Cielo e-commerce e Pagar.me são credenciamentos à parte, mesmo para quem já tem LIO ou POS Stone **[confirmar com os comerciais]**.

Consultas ao banco de teste usadas: `descrever_tabela mercadopago` (credenciais MP por `numeroEmpresa_FK`, com coluna `replicado`, ou seja, vem do desktop) e `descrever_tabela deliveryweb_config` (`idMoedaPix`, `idMoedaPadraoCred`, `idMoedaPadraoDeb`, também replicada pelo desktop). Conclusão: as tabelas do banco da loja (`mysql2`) pertencem ao AllFood desktop, que cria as colunas em `Units/BDUpdateA2/UnitLogin.cpp`. **Config nova não deve ir para o banco da loja.**

---

## 2. Como o pagamento funciona (resumo técnico)

**Google Pay (web)**
1. O front carrega `https://pay.google.com/gp/p/js/pay.js` (só se a loja tem Google Pay ligado) e cria o `PaymentsClient({ environment: 'TEST' | 'PRODUCTION' })`.
2. `isReadyToPay(...)` responde se o aparelho/navegador suporta. Se não, o botão não aparece.
3. No clique, `loadPaymentData(request)` abre a folha do Google. O `request` leva:
   - `merchantInfo.merchantId`: **um só, da Dalcatech**, aprovado no Google Pay & Wallet Console;
   - `merchantName`: nome da loja;
   - `tokenizationSpecification`: `{ type: 'PAYMENT_GATEWAY', parameters: { gateway: 'pagarme', gatewayMerchantId: '<acc_ da loja>' } }`;
   - `transactionInfo`: `{ totalPriceStatus: 'FINAL', totalPrice: '45.90', currencyCode: 'BRL', countryCode: 'BR' }`.
4. Volta `paymentMethodData.tokenizationData.token`, um JSON assinado e cifrado **para o gateway**. Nós não conseguimos ler o cartão.
5. O backend manda esse token ao Pagar.me com a chave secreta **da loja**. O dinheiro cai na conta da loja.

É isso que encaixa com "habilitação por loja": o Google vê um integrador (Dalcatech), e a loja é identificada pelo `gatewayMerchantId` **[confirmar com Google/Pagar.me se o merchantId único da Dalcatech é aceito para lojas de CNPJs diferentes]**.

**Apple Pay (web)**
1. Detecção: `window.ApplePaySession && ApplePaySession.supportsVersion(3) && ApplePaySession.canMakePayments()`.
2. No clique (tem que ser síncrono, dentro do gesto do usuário): `new ApplePaySession(3, request)` e `session.begin()`.
3. `onvalidatemerchant`: o front manda `validationURL` ao **nosso backend**. O backend faz POST com mTLS (certificado *Merchant Identity*) para a Apple e devolve a *merchant session*.
4. `onpaymentauthorized`: volta `payment.token.paymentData`, cifrado com a chave do certificado *Payment Processing*. O backend manda ao gateway, que decifra. Então `session.completePayment(...)`.
5. Exige Apple Developer (Dalcatech), Merchant ID, **domínio verificado** (`/.well-known/apple-developer-merchantid-domain-association`), certificado de identidade (nosso backend) e certificado de processamento (no gateway).

**O nó do Apple Pay com várias lojas:** o certificado de processamento é ligado a um Merchant ID. Se for um Merchant ID da Dalcatech para todas, o token sai cifrado para uma chave só, e cada conta Pagar.me de loja precisaria dessa chave. Se for um Merchant ID por loja, cada loja tem o seu par de certificados, e surge a dúvida de **vários Merchant IDs no mesmo domínio** (`delivery.dalcatech.com.br` atende todas). As duas coisas são **[confirmar]** e são o objetivo do spike da fase 0. Decifrar o token nós mesmos colocaria a Dalcatech no escopo PCI DSS e está **descartado**.

---

## 3. Comparativo de gateways e recomendação

Critérios do nosso caso: conta própria do restaurante (habilitação por loja), várias lojas, Google Pay e Apple Pay na web, recursos de API para o nosso desenho idempotente, custo de integração e chance de o restaurante já ter conta.

| | **Pagar.me (Stone)** | **Cielo API 3.0** | **Getnet** | **PagBank** | **Stripe (Connect)** |
|---|---|---|---|---|---|
| Google Pay web por conta da loja | **Sim, documentado**: `gateway:"pagarme"`, `gatewayMerchantId` = `acc_` da loja; vai em `credit_card.google_pay` | Sim (`Wallet.Type:"AndroidPay"`, `WalletKey` + `Signature`) **[confirmar o parâmetro `gateway` e se exige cadastro de cada loja no Google]** | Sim (`gateway:"getnetpayments"`, exige Console e allowlist de domínio) | Sim (`gateway:"pagbank"`) | Sim, mas pelo Stripe.js (não usa a API do Google direto) |
| Apple Pay web | Há guia e "Gestão de Certificados" **[não lido: confirmar se o certificado é por conta]** | Sim (`Wallet.Type:"ApplePay"`), habilitação pelo lojista no site da Cielo **[confirmar quem guarda o certificado]** | Listada pela Apple como provedor BR **[docs não lidas]** | Não encontrado **[confirmar]** | **Sim, o mais simples**: domínio registrado por API, a Stripe faz a validação de merchant e cuida dos certificados. Não precisa de Apple Developer |
| Conta do próprio restaurante | Sim (conta Pagar.me do CNPJ dele) | Sim (credenciamento e-commerce do EC dele) | Sim | Sim | Sim, conta Standard ligada à plataforma **[confirmar disponibilidade no BR]** |
| Restaurante já tem relação? | Clientes com **POS Stone** (existe no AllFood) têm caminho comercial | Clientes com **Cielo LIO** (a integração mais citada no AllFood), mas e-commerce é credenciamento à parte | Pouco sinal no AllFood | Clientes com terminal PagSeguro (existe no AllFood) | Praticamente nenhum |
| Referência própria + busca depois de timeout | `order.code` = nosso token, com busca por code **[confirmar]** | `MerchantOrderId` + consulta por MerchantOrderId | **[confirmar]** | **[confirmar]** | `metadata`/idempotência nativa |
| Idempotência por header | `Idempotency-Key` **[confirmar]** | Não tem (precisa consultar antes de repetir) **[confirmar]** | **[confirmar]** | **[confirmar]** | Sim, nativa |
| Webhook | Por conta, configurado no dashboard da loja **[confirmar se dá por API / Hub]** | "Post de notificação" configurado por loja junto à Cielo | Sim | Sim | Um endpoint Connect da plataforma (o melhor) |
| Bandeiras | Elo provável **[confirmar para carteira]** | Elo provável **[confirmar]** | **[confirmar]** | **[confirmar]** | **Sem Elo e sem Amex** |
| Esforço nosso | Médio | Médio (sem idempotência, mais consultas) | Médio-alto | Médio | Médio no back. Front diferente (Stripe.js). Apple bem menor |

### Recomendação: Pagar.me

1. Encaixe exato no modelo por loja do Google Pay, que é a fase 1 e cobre a maior parte dos celulares no Brasil.
2. A API v5 tem o que o nosso desenho exige: referência própria (`code` = token), consulta por ela depois de timeout, webhook e cancelamento.
3. Grupo Stone: já existe relação com clientes de POS Stone, o que facilita a conversa comercial e talvez taxas.
4. A abertura de conta online para PME facilita o "restaurante habilita por conta própria".
5. Se um dia fizer sentido, Pix e cartão no mesmo gateway (não é escopo).

**Condição:** a recomendação vale **se a fase 0 confirmar um modelo de Apple Pay viável com várias lojas no Pagar.me**. Se não confirmar, há duas saídas: (a) ficar só com Google Pay no Pagar.me e adiar o Apple Pay, ou (b) trocar para Stripe, se Apple Pay for prioridade. Misturar Stripe só para Apple Pay e Pagar.me para Google Pay **não** é recomendado: dois onboardings por loja e duas contas para o restaurante.

### O que muda se o usuário escolher outro gateway

- **Cielo, Getnet ou PagBank:** muda só o **adaptador** do backend (uma classe nova), o nome das credenciais na tabela de config, o parâmetro `gateway` do Google, o formato e a autenticação do webhook e o passo a passo do onboarding. Na Cielo, a idempotência fica só por "consultar por `MerchantOrderId` antes de repetir". **O front não muda** (usa as APIs do Google e da Apple direto).
- **Stripe:** o backend usa o mesmo módulo, com outro adaptador (PaymentIntent na conta conectada, header `Stripe-Account`). O onboarding vira Connect (OAuth / account links). **O front muda**: `BotaoGooglePay`/`BotaoApplePay` são trocados por um componente com o Express Checkout Element do Stripe.js. A fase 2 encolhe muito: sem Merchant ID próprio, sem certificado, sem endpoint de validação de merchant e sem arquivo `.well-known` nosso (o arquivo é da Stripe). Elo e Amex ficam de fora, e cada restaurante precisa abrir conta Stripe.

---

## 4. Decisões de design

- **D1. Módulo separado, sem tocar no fluxo MP.** Controller, utilitários e comando de reconciliação são novos. No código do MP entram só **pontos de desvio**: um `if` no topo de `status` e de `cancelar` (D7) e um ramo novo em `PedidoFinalizador::finalizar` (D8). Por quê: o MP está em produção e o usuário pediu para não alterá-lo. Desvio no topo garante que o caminho MP executa exatamente o mesmo código.
- **D2. Adaptador por gateway** (`GatewayCarteira` + `GatewayCarteiraFactory`). Por quê: a escolha do gateway ainda depende da fase 0, e a Cielo é candidata a segundo provedor para clientes Cielo. O resto do módulo (validação, tentativa, estados, finalizador, reconciliação) não conhece o gateway.
- **D3. Status normalizado no vocabulário que o front já entende.** O adaptador devolve `approved | in_process | rejected | cancelled | refunded | charged_back`, e a resposta HTTP sai **no mesmo formato de `RespostaPagamentoNovo`** (`mp_status`, `pagamento.status`…). Por quê: aproveita 100% do `aplicarRespostaServidor`, do polling, do "em análise", do banner e do cancelar. O nome `mp_*` no JSON é legado. Renomear quebraria o contrato do MP, então fica como está, com um comentário.
- **D4. Colunas próprias em `delivery_pedido`** (`gateway`, `carteira`, `gateway_cobranca_id`, `gateway_status`…) em vez de reaproveitar `mp_*`. Por quê: deixa claro o que é MP e o que não é, e as consultas do MP (que filtram `tipo_pagamento='mp'`) não enxergam carteira.
- **D5. Config por loja no banco `api`** (tabela `carteira_digital_loja`), com a chave secreta cifrada por `Crypt::encryptString` (APP_KEY). Por quê: o banco da loja é do AllFood desktop (A-tabelas replicadas). A Dalcatech precisa administrar isso sem depender do desktop. O `api` é central e é onde já vive `delivery_pedido`.
- **D6. Endpoint `GET carteira/config` em vez da carga da loja.** Por quê: A5 (cache no S3, JSON público e regeneração). Assim ligar ou desligar vale na hora e a mesa nem faz a chamada.
- **D7. Reaproveitar `pagamento/status` e `pagamento/cancelar`.** No topo de cada um: `if ($t->isCarteira()) return app(carteiraController::class)->...($t);`. Por quê: o front (polling, recuperação depois de refresh, cancelar) já chama essas rotas pelo token e não sabe o tipo da tentativa. A alternativa (rota nova + guardar o tipo no front) mexeria em mais código compartilhado do front.
- **D8. No PDV, `"web credito"` ou `"web debito"`.** Sai do tipo de cartão que o gateway confirmou. Na dúvida, `"web credito"`. Por quê: A1. É o único jeito sem mexer no AllFood.
- **D9. Uma tentativa nunca gera duas cobranças.** O token da carteira é de uso único e um retry traz um token novo. Por isso, antes de chamar o gateway, a tentativa é "travada" com um UPDATE atômico (`gateway_status` NULL → `'enviando'`). Uma tentativa em `'enviando'`/`'incerto'` **nunca** é cobrada de novo: o servidor só consulta pela referência. Por quê: com o MP a idempotência vem da `X-Idempotency-Key` + mesmo corpo. Com carteira o corpo muda a cada toque, então a chave sozinha não basta.
- **D10. Mesmo token para qualquer meio** (`obterTokenPedido` não muda). Se uma tentativa de carteira ficou incerta e o cliente tenta o Brick com o mesmo carrinho, o `obterOuCriar` do MP recusa (409 "token ja utilizado") e o front mostra o erro genérico. Isso é **intencional**: impede pagar duas vezes enquanto a primeira não se resolve.
- **D11. Captura automática na fase 1**, igual ao MP. Pré-autorização + captura depois do pedido criado eliminaria o "pago sem pedido", mas acrescenta captura assíncrona e expiração da autorização. Fica como melhoria proposta (P12).
- **D12. Recurso por operação `carteirasDigitais`:** delivery `true`, mesa `false`, balcão `false` com o comentário "ligar quando o balcão entrar". Por quê: regra de ouro da skill `operacoes-mesa-delivery-balcao`. Nada de `if` de operação no código, e o balcão liga com uma linha. O balcão ainda vai precisar de finalização própria no backend, porque o `PedidoFinalizador` cria pedido de delivery.
- **D13. Fase 1 = Google Pay, fase 2 = Apple Pay.** Concordo com a sugestão, com um ajuste: **o spike de Apple Pay entra na fase 0**, porque pode trocar o gateway (seção 3). É o maior risco técnico e precisa ser conhecido antes de escolher.
- **D14. Google Pay sem `paymentDataCallbacks` na fase 1.** `loadPaymentData` → a folha fecha → o nosso fluxo cobra com as telas que já existem (spinner, recusado, em análise, sem resposta). No Apple Pay a folha espera o `completePayment`, então lá a cobrança roda **dentro** do `onpaymentauthorized`. O núcleo (`pagarPedidoCarteira`) é o mesmo, só a borda muda.
- **D15. Travas antes de cobrar.** Abrir a folha precisa ser síncrono (gesto do usuário), então as travas assíncronas (casa aberta) não podem vir antes do clique:
  - travas síncronas (taxa confirmada, CPF na nota pendente): no clique, antes de abrir a folha, e já escondendo o botão (igual ao Brick);
  - Google: casa aberta **depois** do token e antes do `POST carteira/pagar`. Se estiver fechada, o token é descartado e nada é cobrado;
  - Apple: casa aberta no `onvalidatemerchant`, em paralelo com a sessão. Se falhar, `session.abort()` antes de o cliente autenticar.
- **D16. Pedir o e-mail à própria carteira** (`emailRequired: true` no Google, `requiredShippingContactFields: ['email']` na Apple), se o gateway exigir e-mail do comprador. Por quê: não acrescenta campo na nossa tela. O CPF vai do cadastro do cliente, se for válido. Está em P6/G4.

---

## 5. Arquitetura

### 5.1 Backend (`GitHub/AllFoodOnlineAnalytics`)

**Banco (`database/deliverywebnovo_carteira.sql`, no padrão de `database/deliverywebnovo.sql`, rodado à mão no banco `api`):**

```sql
ALTER TABLE delivery_pedido
  ADD COLUMN gateway                VARCHAR(20)  NULL COMMENT 'pagarme | cielo ... (so carteira)',
  ADD COLUMN carteira               VARCHAR(12)  NULL COMMENT 'google_pay | apple_pay',
  ADD COLUMN gateway_cobranca_id    VARCHAR(64)  NULL,
  ADD COLUMN gateway_status         VARCHAR(30)  NULL COMMENT 'enviando | incerto | approved | in_process | rejected | cancelled | refunded | charged_back',
  ADD COLUMN gateway_status_detalhe VARCHAR(120) NULL,
  ADD COLUMN gateway_tipo_cartao    VARCHAR(10)  NULL COMMENT 'credit | debit',
  ADD COLUMN gateway_bandeira       VARCHAR(20)  NULL,
  ADD UNIQUE INDEX uq_delivery_pedido_gateway_cobranca (gateway, gateway_cobranca_id);

CREATE TABLE IF NOT EXISTS carteira_digital_loja (
  id                       INT UNSIGNED NOT NULL AUTO_INCREMENT,
  cnpj                     VARCHAR(14)  NOT NULL,
  numero_empresa_fk        INT          NOT NULL,
  gateway                  VARCHAR(20)  NOT NULL,            -- 'pagarme'
  ambiente                 VARCHAR(10)  NOT NULL,            -- 'teste' | 'producao'
  google_pay_ativo         TINYINT(1)   NOT NULL DEFAULT 0,
  apple_pay_ativo          TINYINT(1)   NOT NULL DEFAULT 0,
  gateway_conta_id         VARCHAR(64)  NULL,                -- acc_... (público: vai para o Google)
  gateway_chave_cifrada    TEXT         NULL,                -- sk_... cifrada (Crypt)
  webhook_segredo_cifrado  TEXT         NULL,                -- se o gateway autenticar webhook
  apple_merchant_id        VARCHAR(120) NULL,                -- fase 2, conforme modelo da fase 0
  apple_identidade_cifrada MEDIUMTEXT   NULL,                -- fase 2: cert+chave PEM cifrados (se por loja)
  bandeiras                VARCHAR(100) NULL,                -- override; NULL = padrão do gateway
  descricao_fatura         VARCHAR(22)  NULL,                -- soft descriptor
  atualizado_em            DATETIME     NOT NULL,
  atualizado_por           VARCHAR(60)  NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_carteira_loja (cnpj, numero_empresa_fk)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

**Módulo `app/Http/Utils/deliverywebnovo/carteira/`:**

- `GatewayCarteira` (interface):
  - `cobrar(DeliveryPedidoNovo $t, string $carteira, $tokenCarteira, array $comprador): ResultadoChamadaGateway`
  - `buscar(string $idCobranca): ?CobrancaCarteira`
  - `buscarPorReferencia(string $token): ?CobrancaCarteira`
  - `cancelar(string $idCobranca): ?CobrancaCarteira`
  - `idDaNotificacao(Request $r): ?string` (lê o id da notificação; valida a autenticação do webhook se o gateway tiver)
  - `nome(): string`
- `CobrancaCarteira` (objeto de valor): `id`, `referencia`, `status` (vocabulário de D3), `statusDetalhe`, `valor` (reais), `tipoCartao` (credit/debit/null), `bandeira`.
- `ResultadoChamadaGateway`: `ok`, `timeout`, `erroDefinitivo` (mensagem curta, nada cobrado), `cobranca`.
- `PagarmeGateway implements GatewayCarteira`: Basic auth com a chave secreta da loja, `Http::timeout(20)`.
  - `POST https://api.pagar.me/core/v5/orders` com `code = token`, **um item só** ("Pedido delivery", `amount` = `valor` em centavos, para evitar diferença de arredondamento), `customer` (nome, e-mail, CPF se válido, telefone), `payments[0] = { payment_method: 'credit_card', amount, credit_card: { installments: 1, capture: true, statement_descriptor, google_pay|apple_pay: {...} } }` **[confirmar a estrutura exata de `google_pay`/`apple_pay` e se `customer.document` é obrigatório]**.
  - Header `Idempotency-Key: token` **[confirmar]**.
  - Mapeamento de status **[confirmar a lista]**: `paid` → approved; `processing`/`pending` (antifraude) → in_process; `failed`/`not_authorized` → rejected; `canceled`/`voided` → cancelled; `refunded` → refunded; `chargedback` → charged_back. O tipo do cartão sai de `last_transaction.card` **[confirmar o campo]**.
  - Nunca loga corpo nem resposta completa.
- `GatewayCarteiraFactory::daLoja(CarteiraLoja $cfg): GatewayCarteira` (`switch ($cfg->gateway)`).
- `ValidacaoCarteira::validar($corpo)`: `carteira ∈ {google_pay, apple_pay}`, `tokenCarteira` presente e com tamanho máximo (ex.: 20 KB), e-mail com formato válido se vier.
- `ApplePaySessao` (fase 2): valida a `validationURL` (allowlist de hosts da Apple, só https), resolve o `initiativeContext` pelo `Origin` contra a allowlist de domínios verificados e faz o POST com mTLS.

**Model:** `App\Models\deliverywebnovo\CarteiraLoja` (conexão `mysql`, tabela `carteira_digital_loja`, `$hidden` nas colunas cifradas, método `chaveSecreta()` que decifra). `DeliveryPedidoNovo::isCarteira()` (`tipo_pagamento === 'carteira'`).

**Controller `app/Http/Controllers/deliverywebnovo/carteiraController.php`:**

| Rota (`routes/api.php`, grupo `deliverywebnovo`) | Método | O que faz |
|---|---|---|
| `GET carteira/config?cnpj=&numeroEmpresaFK=` | `config` | Devolve `{ googlePay: null \| { ambiente: 'TEST'\|'PRODUCTION', gateway, gatewayMerchantId, merchantId (env Dalcatech), merchantName, bandeiras, authMethods }, applePay: null \| { merchantIdentifier, bandeiras, nomeExibicao } }`. Nunca segredo. Sem linha ou desligado devolve `null`. |
| `POST carteira/pagar` | `pagar` | Fluxo abaixo. |
| `POST carteira/apple/sessao` (fase 2) | `appleSessao` | Body `{ cnpj, numeroEmpresaFK, validationURL }` → merchant session (opaca, nunca logada). |
| `match(['get','post']) carteira/webhook/{gateway}?cnpj=&empresa=` | `webhook` | Igual ao webhook MP: não confia no corpo. Busca a cobrança pelo id com a chave da loja, confere `referencia` = token da tentativa **daquele cnpj** e sincroniza. Lixo → 200; falha passageira → 500. |

Mais `statusDaTentativa(DeliveryPedidoNovo $t)` e `cancelarTentativa(DeliveryPedidoNovo $t)`, chamados pelo desvio de D7.

**Fluxo de `POST carteira/pagar`** (body: `{ token, pedido, carteira, tokenCarteira, comprador: { email? } }`):

1. `ValidacaoPedidoNovo::validar($corpo, false)` + `ValidacaoCarteira`. Erro → 422.
2. `EmpresaConexao::conectar($cnpj)` (padrão do fluxo), carrega `CarteiraLoja`. A carteira pedida não está ligada → 422 "Pagamento indisponivel para esta empresa."
3. Pendência do cliente: só pelo banco, tentativa `carteira` **ou** `mp` do mesmo `cnpj` + `id_cliente_FK`, token diferente, sem pedido, sem divergência, com status pendente. Se achar → **409** `{ pagamento_pendente: true, token: <da pendente>, mensagem }`. O front adota o token e chama `pagamento/status` para montar a tela, o que serve para os dois tipos.
4. `$t = DeliveryPedidoNovo::obterOuCriar($v, 'carteira')`. Grava `gateway` e `carteira` se estiverem vazios. Exceção ("token ja utilizado") → 409.
5. Se `$t->gateway_status` não for nulo (já enviada antes) → **não cobra**: `consultarESincronizar` e responde.
6. Trava atômica: `UPDATE delivery_pedido SET gateway_status='enviando', atualizado_em=? WHERE Id=? AND gateway_status IS NULL`. 0 linhas → outra request está cobrando → responde o estado atual (pendente).
7. `registrarEvento('gateway_enviando', ['valor'=>..., 'carteira'=>..., 'gateway'=>...])` e `$gw->cobrar(...)` com `valor = $t->valor`. **O valor nunca vem do front nem do token.**
8. Resultado:
   - timeout → `buscarPorReferencia(token)`. Achou → segue com a cobrança. Não achou → `gateway_status='incerto'`, 504 `{ mensagem, token }` (o front entra em `confirmarPagamentoIncerto`);
   - `erroDefinitivo` (request recusada antes de criar cobrança, ex.: token inválido) → `gateway_status='rejected'`, 422 "Pagamento recusado: …" (o front descarta o token);
   - ok → `PedidoFinalizador::sincronizarComCobrancaGateway($t, $cobranca)` → `responder`.
9. `responder` no formato `RespostaPagamentoNovo`:
   - `mp_status` = `gateway_status` normalizado (`enviando`/`incerto` saem como `null`, que o front trata como pendente);
   - `pagamento = { id, status, status_detail, payment_method_id: 'google_pay'|'apple_pay', payment_type_id: 'credit_card'|'debit_card', transaction_amount, date_of_expiration: null, expira_em_segundos: null }`;
   - **sem** `point_of_interaction`, então `ehPagamentoPix` dá falso e cai na tela "em análise" se for `in_process`.

**`PedidoFinalizador` (edições pontuais):**
- método novo `sincronizarComCobrancaGateway(DeliveryPedidoNovo $t, CobrancaCarteira $c)`, espelho de `sincronizarComPagamentoMp`:
  - referência diferente do token → divergência;
  - grava as colunas `gateway_*`, `registrarEvento('gateway_status', …)`;
  - se `approved`: confere valor (tolerância 0,01) → `finalizar($t)`;
- em `finalizar`: depois do `if ($t->isMercadoPago()) {...}`, um `elseif ($t->isCarteira())` com `pix_dados = new \stdClass()` e `pagamento->pagamentoId = $t->gateway_tipo_cartao === 'debit' ? 'web debito' : 'web credito'`. O resto (`IdPedidoMercadoPago` `''`, `PagamentoConfirmado` `'1'`, status 0) já sai certo porque `isMercadoPago()` é falso.

**Reconciliação: comando novo `deliverywebnovo:reconciliar-carteira`** (`app/Console/Commands/ReconciliarCarteiraDeliveryWebNovo.php`), agendado no `Kernel` a cada 5 min com flag própria (`services.carteira.reconciliar_ativo`). Faz:
- tentativas `carteira` sem pedido, sem divergência, nas últimas 26 h, com mais de 2 min e status `NULL|enviando|incerto|in_process|approved` → consulta (por id ou por referência) e sincroniza;
- `enviando`/`incerto` sem cobrança achada depois de 15 min → `cancelled` (nunca foi cobrado; libera o cliente);
- alerta `Log::critical` de "PAGO SEM PEDIDO (carteira)" depois de 10 min.

A divergência já é alertada pelo comando do MP, que não filtra o tipo. Nada a fazer, só registrar que a mensagem dele cita `mp_payment_id` (vazio para carteira).

**Comandos de onboarding:**
- `carteira:configurar {cnpj} {empresa}`: pergunta gateway, ambiente, `acc_`, chave secreta (com `secret()`, nunca como argumento, para não ficar no histórico do shell), liga/desliga Google/Apple e descrição na fatura;
- `carteira:testar {cnpj} {empresa}`: chama um GET autenticado do gateway e mostra o JSON que o front vai receber;
- `carteira:desligar {cnpj} {empresa} {google|apple|tudo}`.

**Config global (`config/services.php`, chave `carteira`, vindo do `.env`):** `google_merchant_id`, `apple_dominios` (allowlist: `delivery.dalcatech.com.br`, `teste-delivery.dalcatech.com.br`, `baitnazha.com.br`, …), `apple_hosts_validacao` (lista publicada pela Apple **[confirmar]**), `reconciliar_ativo` e, se o modelo for de Merchant ID único, `apple_merchant_id` + certificado de identidade (base64 no `.env` ou arquivo fora do webroot).

### 5.2 Front (`cardapiowebvite`)

- **Tipos:** `src/types/carteira.ts` (`CarteiraDigital = 'google_pay' | 'apple_pay'`, `ConfigCarteiras`, `ConfigGooglePay`, `ConfigApplePay`, `SuporteCarteira = 'verificando' | 'sim' | 'nao'`). Em `types/mercadoPago.ts`: `id: number | string` e comentário dizendo que o formato também serve para carteira.
- **API** (`src/api/deliveryNovo.ts`): `apiCarteiraConfig(cnpj, numeroEmpresaFK)`, `apiCarteiraPagar(token, pedido, carteira, tokenCarteira, comprador)` e `apiCarteiraSessaoApple(cnpj, numeroEmpresaFK, validationURL)` (fase 2). Não logar body (mesmo comentário do arquivo).
- **Store `src/store/carteira.ts`** (zustand, **sem persist**): `config`, `suporte: { googlePay, applePay }`, `carregar(cnpj, empresa)` (busca a config e, só para as ligadas, roda a detecção) e o seletor `temCarteiraDisponivel()` (config ligada **e** suporte `'sim'`). O botão não espera o "verificando": aparece quando confirmar.
- **Utilitários `src/utils/carteira/`:**
  - `googlePay.ts`: `carregarScriptGooglePay()` (injeta o `pay.js` uma vez, com promise memorizada), `montarPedidoGooglePay(config, valor, nomeLoja)`, `verificarSuporteGooglePay(config)`. `allowedAuthMethods` sai da config (`['PAN_ONLY','CRYPTOGRAM_3DS']` ou só `CRYPTOGRAM_3DS`, ver G3).
  - `applePay.ts` (fase 2): `verificarSuporteApplePay()`, `montarPedidoApplePay(config, valor, nomeLoja)` (`countryCode 'BR'`, `currencyCode 'BRL'`, `merchantCapabilities ['supports3DS']`, `total.type 'final'`).
  - `valorDoPedido.ts`: `valorParaCobrar()` = `round2(valorTotalCarrinho + taxaEntrega)` **a partir do mesmo payload** de `montarPayloadAtual`, para a folha mostrar exatamente o que o servidor vai cobrar.
- **`src/utils/travasPagamento.ts`:**
  - `travasSincronas(): string | null`: taxa confirmada (`!isBuscarNoLocal && taxaEntrega == null`) e CPF na nota pendente;
  - `travaCasaAberta(): Promise<string | null>`: só se `OPERACAO.recursos.verificarCasaAberta`;
  - textos **iguais** aos do `MercadoPago.tsx`. Comentário nos dois arquivos pedindo para manter em sincronia. O `MercadoPago.tsx` **não** é alterado (D1). Migrar o MP para esse util é melhoria opcional futura.
- **Em `utils/enviarPedido.ts`, função nova** `pagarPedidoCarteira(carteira, tokenCarteira, comprador): Promise<RespostaPagamentoNovo>`, ao lado de `pagarPedidoMercadoPago` (que não muda). Mesma estrutura:
  - `montarPayloadAtual` → `obterTokenPedido` → `apiCarteiraPagar` → `aplicarRespostaServidor`;
  - 422 → `setTokenPedido(null)` e relança;
  - 409 com `pagamento_pendente` → adota o token e chama `apiNovoStatusPagamento(token)` + `aplicarRespostaServidor`, mensagem `MSG_CARTAO_PENDENTE`/`MSG_PIX_PENDENTE` conforme `ehPagamentoPix`, e lança `ErroPagamentoDefinitivo`;
  - incerto (sem resposta ou 5xx) → `confirmarPagamentoIncerto(token)`;
  - quando `aplicarRespostaServidor` devolve "erro" por `rejected`, troca a mensagem por `MSG_CARTEIRA_RECUSADA = "Pagamento recusado. Tente outro cartão ou outra forma de pagamento."`.
- **Componentes `src/pages/pagamento/components/carteira/`:**
  - `CarteirasDigitais.tsx`: lê a store. Se iOS/macOS com Apple disponível, Apple primeiro. Depois Google. Divisor "ou pague com Pix ou cartão" só se o Brick também aparecer. Recebe `temBrickAbaixo: boolean`.
  - `BotaoGooglePay.tsx`: monta o botão oficial (`paymentsClient.createButton({ onClick, buttonType: 'pay', buttonLocale: 'pt', buttonSizeMode: 'fill' })`) num `ref`. No `onClick`:
    1. `travasSincronas()`;
    2. `loadPaymentData` (o cancelamento do usuário, `statusCode 'CANCELED'`, fica em silêncio);
    3. `travaCasaAberta()`;
    4. spinner + `pagarPedidoCarteira('google_pay', paymentData.paymentMethodData.tokenizationData.token, { email: paymentData.email })`;
    5. erro → `setErroPagamento(mensagemDeErroDoPagamento(err))`, exceto `ErroPagamentoDefinitivo`. Mesmo padrão do `MercadoPago.tsx`.
  - `BotaoApplePay.tsx` (fase 2): botão por CSS (`-webkit-appearance: -apple-pay-button`, sem script externo). No clique:
    1. `travasSincronas()`;
    2. `new ApplePaySession(3, req)`;
    3. `onvalidatemerchant` → `Promise.all([travaCasaAberta(), apiCarteiraSessaoApple(...)])`; erro → `session.abort()` + mensagem;
    4. `onpaymentauthorized` → `pagarPedidoCarteira('apple_pay', event.payment.token.paymentData, { email: event.payment.shippingContact?.emailAddress })` → `completePayment(STATUS_SUCCESS)` se `approved`/`in_process` ou pedido criado; `STATUS_FAILURE` se recusado ou incerto (no incerto, a nossa tela mostra a mensagem do `confirmarPagamentoIncerto`, "Não pague de novo…");
    5. `oncancel` em silêncio.
- **`BlocoPagamento.tsx`:**
  - no `useEffect` de montagem: `useCarteiraStore.getState().carregar(cnpj, numeroEmpresaFK)` se `OPERACAO.recursos.carteirasDigitais`;
  - `temPagamentoOnline = temMercadoPago() || temCarteiraDisponivel()` no lugar de `temMercadoPago()` nas expressões `exibindoBlocoApp`, `podeEscolherComoPagar`, `exibirBlocoApp` e no aviso "Cadastre uma forma…";
  - no ramo do app: `respostaMercadoPago ? <PixQRCode/> : !taxaConfirmada ? null : cpfPendente ? aviso : (<><CarteirasDigitais temBrickAbaixo={temMercadoPago()}/>{temMercadoPago() && <MercadoPago amount={totalPedido}/>}</>)`.
  
  **Invariante: loja sem carteira ⇒ DOM e chamadas idênticos aos de hoje, mais só o GET de config.**
- **`PixQRCode.tsx`:** no ramo "em análise", texto condicional. Para `payment_method_id` `google_pay`/`apple_pay`: "Seu pagamento está em análise. Assim que for aprovado, o pedido será enviado automaticamente. Não pague novamente." O texto do MP continua igual.
- **Operação:** `operacao/tipos.ts` ganha `carteirasDigitais: boolean` em `RecursosDaOperacao`. `delivery.ts: true`, `mesa.ts: false`, `balcao.ts: false` ("ligar quando o balcão entrar; precisa de finalização própria no backend").

### 5.3 Sequência resumida

**Google Pay:** tela de pagamento → `GET carteira/config` → `pay.js` + `isReadyToPay` → botão → clique → travas síncronas → folha → token → casa aberta → `POST carteira/pagar` → (approved: o servidor cria o pedido → `pedido_criado: true` → `concluirPedidoLocal` → "Pedido enviado!") | (in_process: tela "em análise" + polling) | (rejected: mensagem; token descartado) | (sem resposta: `confirmarPagamentoIncerto`; webhook ou reconciliação criam o pedido).

**Apple Pay:** igual, só que a cobrança roda dentro do `onpaymentauthorized`, e a casa aberta + `POST carteira/apple/sessao` rodam no `onvalidatemerchant`.

### 5.4 Onboarding de uma loja (Pagar.me)

**Uma vez só, Dalcatech:**
1. Google Pay & Wallet Console: perfil de negócio da Dalcatech, `merchantId`, revisão de integração web para produção (prints do checkout no domínio de produção) **[confirmar exigências de plataforma]**.
2. Apple Developer Program (anual) e, conforme a fase 0, Merchant ID único ou um por loja, domínios verificados e certificado de identidade.
3. Conta Pagar.me de teste (sandbox) da Dalcatech para homologação, e ver se existe programa de parceiros/Hub para receber a chave da loja sem troca manual **[confirmar]**.

**Por loja, restaurante:**
1. Abre ou usa a conta Pagar.me do CNPJ dele (contrato e taxas dele) e conclui a aprovação (KYC).
2. Pede ou ativa Google Pay (e, na fase 2, Apple Pay) na conta **[confirmar se precisa pedir]**.
3. Entrega à Dalcatech, por canal seguro, o `account_id` (`acc_…`) e a chave secreta de produção. Ou instala a Dalcatech pelo Hub, se existir.
4. Cadastra o webhook com a URL que a Dalcatech passar: `https://<api>/deliverywebnovo/carteira/webhook/pagarme?cnpj=<cnpj>&empresa=<n>`, com os eventos de order/charge pago, falho, cancelado e estornado **[confirmar os nomes]**.
5. No AllFood, confere a **moeda padrão de crédito (e débito) do delivery web** (`deliveryweb_config`). Ver A3/P4.

**Por loja, Dalcatech:**
6. `php artisan carteira:configurar <cnpj> <empresa>` → `carteira:testar`.
7. Teste: em homologação, sandbox. Em produção, um pedido real de valor baixo **com autorização do usuário** (regra de poucas impressões: no máximo ~3 por rodada) e estorno pelo dashboard da loja.
8. (Fase 2) Passos de Apple Pay da loja, conforme o modelo confirmado.

---

## 6. Arquivos a criar e editar

### Backend (`c:\Users\henri\OneDrive\Documentos\GitHub\AllFoodOnlineAnalytics`)

| Fase | Arquivo | Ação |
|---|---|---|
| 1 | `database/deliverywebnovo_carteira.sql` | Criar (ALTER + CREATE da 5.1) |
| 1 | `app/Models/deliverywebnovo/CarteiraLoja.php` | Criar |
| 1 | `app/Models/deliverywebnovo/DeliveryPedidoNovo.php` | Editar: `isCarteira()` |
| 1 | `app/Http/Utils/deliverywebnovo/carteira/GatewayCarteira.php`, `CobrancaCarteira.php`, `ResultadoChamadaGateway.php`, `GatewayCarteiraFactory.php`, `ValidacaoCarteira.php`, `PagarmeGateway.php` | Criar |
| 1 | `app/Http/Controllers/deliverywebnovo/carteiraController.php` | Criar (`config`, `pagar`, `webhook`, `statusDaTentativa`, `cancelarTentativa`) |
| 1 | `app/Http/Controllers/deliverywebnovo/pagamentoController.php` | Editar **só** o topo de `status()` e `cancelar()`: desvio para carteira logo depois de carregar `$t` |
| 1 | `app/Http/Utils/deliverywebnovo/PedidoFinalizador.php` | Editar: `sincronizarComCobrancaGateway` + `elseif ($t->isCarteira())` em `finalizar` |
| 1 | `app/Console/Commands/ReconciliarCarteiraDeliveryWebNovo.php` | Criar |
| 1 | `app/Console/Commands/CarteiraConfigurar.php`, `CarteiraTestar.php`, `CarteiraDesligar.php` | Criar |
| 1 | `app/Console/Kernel.php` | Editar: agendar a reconciliação da carteira |
| 1 | `config/services.php` | Editar: chave `carteira` |
| 1 | `routes/api.php` (grupo `deliverywebnovo`, ~l. 418) | Editar: rotas `carteira/*` |
| 1 | `tests/Unit/deliverywebnovo/PagarmeGatewayTest.php`, `CarteiraFinalizadorTest.php` | Criar (`Http::fake`) |
| 2 | `app/Http/Utils/deliverywebnovo/carteira/ApplePaySessao.php` + rota `carteira/apple/sessao` + método `appleSessao` | Criar/editar |
| 3 (se aprovado) | `database/sql/delivery_web_carteira_historico.sql` (banco `api`) + gravação no fechamento da tentativa + limpeza anual | Criar/editar |

### Front (`c:\Users\henri\OneDrive\Documentos\GitHub\CardapioWeb\cardapiowebvite`)

| Fase | Arquivo | Ação |
|---|---|---|
| 1 | `src/types/carteira.ts` | Criar |
| 1 | `src/types/mercadoPago.ts` | Editar: `id: number \| string` + comentário |
| 1 | `src/api/deliveryNovo.ts` | Editar: `apiCarteiraConfig`, `apiCarteiraPagar` |
| 1 | `src/store/carteira.ts` | Criar |
| 1 | `src/utils/carteira/googlePay.ts`, `src/utils/carteira/valorDoPedido.ts` | Criar |
| 1 | `src/utils/travasPagamento.ts` | Criar |
| 1 | `src/utils/enviarPedido.ts` | Editar: **acrescentar** `pagarPedidoCarteira` (sem mudar as funções que já existem) |
| 1 | `src/pages/pagamento/components/carteira/CarteirasDigitais.tsx`, `BotaoGooglePay.tsx` | Criar |
| 1 | `src/pages/pagamento/components/BlocoPagamento.tsx` | Editar: carregar config, `temPagamentoOnline`, renderizar `CarteirasDigitais` |
| 1 | `src/pages/pagamento/components/PixQRCode.tsx` | Editar: texto condicional do "em análise" |
| 1 | `src/operacao/tipos.ts`, `mesa.ts`, `delivery.ts`, `balcao.ts` | Editar: recurso `carteirasDigitais` |
| 2 | `src/utils/carteira/applePay.ts`, `src/pages/pagamento/components/carteira/BotaoApplePay.tsx`, `apiCarteiraSessaoApple` | Criar/editar |
| 2 | `public/.well-known/apple-developer-merchantid-domain-association` | Criar (conteúdo **fornecido pela Apple**; o programmer só coloca o arquivo que o usuário entregar) |
| 2 | `deploy.cjs` | Editar: incluir `.well-known` no zip (ex.: `bestzip ../builder/x.zip * .well-known`) e **falhar** se o arquivo não estiver no zip |

### Testes (`c:\Users\henri\OneDrive\Documentos\GitHub\CardapioWeb\teste`, só local)

| Fase | Arquivo | Ação |
|---|---|---|
| 1 | `helpers/pagamentoSimulado.ts` | Editar: responder `carteira/config` por padrão com `{googlePay:null, applePay:null}` (A12); roteiros para `carteira/pagar`; script do `pay.js` falso |
| 1 | `specs/10-carteira.spec.ts` (novo) + script `carteira` no `package.json` | Criar |
| 1 | `unit/carteira.test.ts` | Criar |
| 2 | spec com `ApplePaySession` falso no projeto WebKit | Criar |

**Não muda:** `MercadoPago.tsx`, `pagarPedidoMercadoPago`, `MercadoPagoApi.php`, `ReconciliarDeliveryWebNovo.php`, `sincronizarComPagamentoMp`, o ramo MP de `pagamentoController`, `header.tsx`, qualquer arquivo da mesa, `GitHub/AllFood`.

---

## 7. Passo a passo para o programmer

### Fase 0 (sem código; o usuário e a Dalcatech conduzem)
- Respostas G1–G9 (gateway), A1–A6 (Apple) e GG1–GG3 (Google) da seção 10.
- **Spike de Apple Pay com a loja de homologação `00906885654792`.** Objetivo: decidir entre Merchant ID único e um por loja, e confirmar como o Pagar.me recebe o certificado de processamento.
- Decisão final do gateway. O programmer só começa a fase 1 com o gateway decidido e as perguntas G1–G5 respondidas.

### Fase 1: base do backend + Google Pay
1. Escrever `database/deliverywebnovo_carteira.sql`. **Não rodar**: o usuário roda à mão no banco `api` (teste e produção usam o mesmo banco).
2. `CarteiraLoja` + `DeliveryPedidoNovo::isCarteira()`.
3. Interface, objetos de valor e `GatewayCarteiraFactory`.
4. `PagarmeGateway`, seguindo a documentação confirmada na fase 0. Mapeamento de status em um único método privado, coberto por teste. Timeout de 20 s. Nunca logar body, token nem resposta completa.
5. `ValidacaoCarteira`.
6. `carteiraController::config` e `::pagar`, seguindo a 5.1 passo a passo. A trava atômica do passo 6 é obrigatória.
7. `PedidoFinalizador`: `sincronizarComCobrancaGateway` + ramo `isCarteira()` em `finalizar`. Sem tocar no ramo MP.
8. Desvio no topo de `pagamentoController::status` e `::cancelar` (só o `if` + `return`). `cancelarTentativa`: estado mais recente primeiro; `approved` → sincroniza e não cancela; pendente → `$gw->cancelar` (se falhar, reconsulta); sem cobrança → `cancelled`.
9. `carteiraController::webhook`.
10. Comando de reconciliação + agendamento no `Kernel` com a flag nova.
11. Comandos `carteira:configurar`/`testar`/`desligar`.
12. Rotas e `config/services.php`.
13. Testes PHPUnit: mapeamento de status; `pagar` com `Http::fake` (aprovado, recusado, timeout achado/não achado, repetição com o mesmo token **não** chama o gateway de novo); `finalizar` grava `web credito`/`web debito`, `IdPedidoMercadoPago=''` e `PagamentoConfirmado='1'`.
14. Front: tipos, API, store, utils, `travasPagamento`, `pagarPedidoCarteira`.
15. Front: `BotaoGooglePay` + `CarteirasDigitais`. O `pay.js` só é carregado se a config da loja tem Google Pay ligado.
16. Front: `BlocoPagamento` (`temPagamentoOnline`) e o texto condicional do `PixQRCode`.
17. Front: recurso `carteirasDigitais` nas três operações.
18. Testes do front (seção 8.4). Na pasta `cardapiowebvite`: `npx tsc -b` e `npx eslint <arquivos>`. Na pasta `teste`: `npm run fronteira`, `npm run unit`, `npm run pagamento` (spec 09 tem que continuar 100% verde) e `npm run invariantes`.

### Fase 2: Apple Pay (depois da fase 1 estável e do modelo confirmado)
1. Backend: `ApplePaySessao` (allowlist de hosts da Apple, https, `initiativeContext` pelo `Origin` contra `services.carteira.apple_dominios`, mTLS com o certificado do modelo escolhido, timeout de 10 s, nunca logar a sessão), rota e método.
2. Config: preencher `apple_merchant_id`/identidade (por loja ou global) e devolver `applePay` no `GET carteira/config`.
3. Front: `applePay.ts`, `BotaoApplePay.tsx`, `apiCarteiraSessaoApple`, ordem dos botões no `CarteirasDigitais`.
4. Hospedagem: arquivo `.well-known` (entregue pelo usuário), `deploy.cjs` incluindo e checando o arquivo, regra do Amplify (8.1, feita pelo usuário no console).
5. Testes WebKit com `ApplePaySession` falso e roteiro manual em iPhone.

### Fase 3: liberação
- Lojas reais aos poucos, pelos comandos. Histórico no `api`, se o usuário aprovar (8.3).

---

## 8. Hospedagem, segurança, dados, testes e operações

### 8.1 Hospedagem (Amplify)
- O arquivo é `/.well-known/apple-developer-merchantid-domain-association` (sem extensão). A regra de SPA padrão do Amplify (regex que manda para o `/index.html` tudo o que não termina em extensão conhecida) **casa com esse caminho**: o ponto de `.well-known` cai no segundo ramo da regex. Nos rewrites do Amplify, a regra vence o arquivo estático. Por isso o usuário precisa criar, **acima** da regra de SPA e das regravações de og: (`/`, `/cardapio`, `/destaques` → backend `cardapio/v3/pagina/{rota}`), uma regra: origem `/.well-known/apple-developer-merchantid-domain-association`, destino o mesmo caminho, tipo 200. Depois, testar com `curl -i https://teste-delivery.dalcatech.com.br/.well-known/apple-developer-merchantid-domain-association`, que tem que devolver o conteúdo da Apple e não o HTML do app. O guia `infra/amplify/LEIAME.md`, citado na skill `build-e-deploy`, **não foi encontrado** nos repositórios. Confirmar onde ficam as regras atuais.
- Conferir que o Vite copia `public/.well-known/` para o `dist/` e que o zip do `deploy.cjs` inclui essa pasta (A11).
- Domínios: `teste-delivery.dalcatech.com.br`, `delivery.dalcatech.com.br` e **`baitnazha.com.br`** (domínio próprio na branch `prod`). Cada um precisa ser verificado na Apple e entrar na allowlist `apple_dominios`. Também precisa estar na revisão do Google, se ele pedir domínio.
- HTTPS já existe. Se o cardápio for aberto dentro de iframe em algum site, o iframe precisa de `allow="payment"`.

### 8.2 Segurança
- **PCI:** nenhum número de cartão passa por nós. Os tokens são cifrados para o gateway (Google) ou para o detentor do certificado de processamento (Apple). Como não deciframos, ficamos fora do manuseio de dados de cartão **[confirmar o enquadramento com o gateway]**. Proibido decifrar o token da Apple no nosso servidor.
- **Segredos:** a chave secreta do gateway e o certificado de identidade da Apple ficam cifrados no banco (`Crypt`) ou no `.env`. Nunca aparecem no front, na carga, no S3, em log ou em `registrarEvento`. `$hidden` no model. Trocar a `APP_KEY` impede decifrar: documentar no `MCP.md`/skill quando entrar. Entrada só por `secret()` no artisan.
- **Valor:** sempre `$t->valor` do servidor. A folha mostra o mesmo valor, calculado do mesmo payload. O backend ignora qualquer valor vindo do front ou do token. Limite A6 registrado.
- **Idempotência:** D9 (trava atômica + nunca cobrar de novo uma tentativa enviada) + chave de idempotência no gateway + busca por referência depois de timeout.
- **Webhook:** não confiar no corpo; buscar pelo id com a chave da loja; conferir referência e cnpj; idempotente (`sincronizar` pode rodar N vezes). Se o gateway oferecer autenticação (basic auth/assinatura), validar também.
- **Apple, sessão:** allowlist da `validationURL` (anti-SSRF), `initiativeContext` só da allowlist e nunca do Host cru, throttle na rota (o grupo `api` já tem `throttle:api`).
- **CSP:** hoje não há CSP no `index.html`, e headers personalizados no Amplify não foram vistos. Se um dia entrar CSP: `script-src https://pay.google.com`, `frame-src https://pay.google.com`, e `connect-src` para o backend.
- **LGPD:** o e-mail vindo da carteira vai ao gateway e **não** é persistido por nós (não entra no `payload_pedido`). Nada de dado pessoal nos logs.

### 8.3 Dados para relatório (skill `guardar-dados`): **sugestão, precisa de aprovação**
- Antes: **para que vai servir?** Por exemplo, medir adoção da carteira por loja, taxa de aprovação e decidir onde vale oferecer.
- No `api` não existe tabela de histórico de pagamentos (só `painel_senhas_web_historico`, e o plano de `cardapio_web_mesa_historico`). Então seria **tabela nova** `delivery_web_carteira_historico`, com: `cnpj`, `nome_loja`, `numero_empresa_fk`, `finalizado_em`, `carteira`, `gateway`, `resultado` (`aprovado | recusado | cancelado | divergencia | sem_resposta`), `valor`, `tipo_cartao`, `bandeira`, `motivo` (curto) e `pedido_criado`.
- Uma gravação por tentativa, no momento em que ela termina, gravada só por quem venceu a transição, com `try/catch` + `Log::warning`. Índices `(cnpj, finalizado_em)` e `(finalizado_em)`. Guardar 5 anos (homologação 1 ano), limpeza anual em 1º de janeiro às 4h, em lotes. Relatório sempre separando `cnpj LIKE '00906885%'`.
- Comparar com o Pix/cartão do MP exigiria gravar também no fluxo MP (mexe no MP). Fica como pergunta, não entra agora.

### 8.4 Testes (skill `testes-e2e`)
- **Vitest (`teste/unit/carteira.test.ts`):** `montarPedidoGooglePay` (valor com 2 casas, BRL/BR, `gatewayMerchantId` da config); `valorParaCobrar` igual a `valorTotalCarrinho + taxaEntrega`; `travasSincronas`/`travaCasaAberta` (com o recurso desligado não chama a API); `temCarteiraDisponivel` (todas as combinações de config × suporte); `pagarPedidoCarteira` (aprovado, recusado com a mensagem nova, 422 descarta o token, 409 adota e consulta o status, incerto vai para a confirmação); texto do `PixQRCode` para carteira × MP.
- **Playwright (`specs/10-carteira.spec.ts`, tudo simulado):** `pay.js` interceptado por `route.fulfill` com um `PaymentsClient` falso (`isReadyToPay` configurável, `createButton` devolvendo um `<button>`, `loadPaymentData` devolvendo token falso ou `CANCELED`); backend simulado com `carteira/config` e `carteira/pagar`. Casos:
  - loja sem carteira: nada muda e nenhum `pay.js` é baixado;
  - com carteira e sem suporte: sem botão;
  - com suporte: botão aparece; o `/carteira/pagar` recebe o payload certo (sem valor vindo do front);
  - aprovado → "Pedido enviado!";
  - recusado → mensagem nova;
  - em análise → tela e cancelar;
  - 409 pendente;
  - casa fechada depois do token → nenhum `/carteira/pagar`;
  - loja só com carteira (sem MP) mostra "Pague pelo app";
  - loja com MP + carteira mostra os dois.
  
  O `afterEach` com `inesperados` vazio continua valendo.
- **Fase 2:** projeto WebKit com `window.ApplePaySession` falso via `addInitScript` (`canMakePayments` true; `begin` dispara `onvalidatemerchant` e `onpaymentauthorized`; registra `completePayment`/`abort`).
- **Regressão:** `npm run pagamento` (spec 09), `npm run invariantes`, `npm run fronteira`, leitura da mesa (`npm run leitura-mesa`) para garantir que a mesa não baixa nem chama nada novo.
- **PHPUnit:** item 13 da fase 1.
- **Manual (roteiro curto, loja `00906885654792`, sandbox/TEST):** Android Chrome (com e sem cartão na carteira); Chrome desktop; Firefox (sem botão); iPhone Safari (fase 2); iPhone Chrome; **navegadores internos de WhatsApp e Instagram**, que é por onde o link chega (Google Pay em WebView e Apple Pay em WKWebView podem não funcionar: o botão deve só não aparecer); refresh no meio do "em análise"; derrubar a rede depois de autorizar. Pedido real só com autorização, no máximo ~3 por rodada.

### 8.5 Impacto por operação
- **Delivery:** ganha a carteira como opção a mais. Pix, cartão do Brick e "pagar na entrega" não mudam. Lojas sem carteira veem exatamente o que veem hoje.
- **Mesa:** nada muda. O recurso fica `false`, a rota de pagamento não existe na mesa (`OPERACOES_COM_CLIENTE_E_PAGAMENTO`) e o código novo fica em `pages/pagamento` e `store/carteira`, que a mesa não importa (fronteira do ESLint).
- **Balcão:** fica pronto para ligar (`carteirasDigitais: false` → `true`). Pelo backend vai precisar da finalização de pedido de balcão quando ela existir. Nada amarrado ao delivery no front.
- **Header (`CardapioHeader`):** não muda.
- **PDV/AllFood:** não muda. Pedido como `web credito`/`web debito`, pago e confirmado.

---

## 9. Riscos e pontos de atenção para o QA

1. **O MP não pode mudar.** Diff de `pagamentoController.php` só com os dois desvios no topo. `PedidoFinalizador` só com acréscimos. `MercadoPago.tsx`, `pagarPedidoMercadoPago` e `ReconciliarDeliveryWebNovo` sem alteração. Loja sem carteira com o mesmo DOM e as mesmas chamadas, mais só o `GET carteira/config`.
2. **Cobrança dupla:** repetir `POST carteira/pagar` com o mesmo token (duplo clique, retry, duas abas, novo toque depois de timeout) nunca chama o gateway duas vezes (D9). Testar concorrência.
3. **Valor:** o valor da folha é igual a `$t->valor`. Não existe caminho em que o front define o valor cobrado.
4. **PDV:** só as strings `web credito`/`web debito`, `IdPedidoMercadoPago` vazio e `PagamentoConfirmado='1'` (A1/A4).
5. **Moeda padrão de crédito** (A2/A3) e o efeito no `temCartao` do MP.
6. **Segredos fora do front, da carga, do S3 e dos logs.** Revisar cada `registrarEvento`/`Log`.
7. **Apple:** SSRF na `validationURL`, `initiativeContext` e `.well-known` no zip e no Amplify.
8. **Fronteira e operações:** `tsc -b` (o `satisfies` do recurso novo), ESLint, `npm run fronteira`, mesa intacta.
9. **E2E:** o simulador precisa responder `carteira/config` por padrão (A12), senão o spec 09 inteiro falha.
10. **Textos:** "em análise" sem citar o MP para carteira. Recusado de carteira sem "verifique os dados do cartão".
11. **Token cruzado (D10):** depois de uma tentativa de carteira incerta, o Brick com o mesmo carrinho dá erro genérico, de propósito.
12. **"Pago sem pedido"** (VenderItens recusa horário/promoção/licença depois da cobrança) continua possível, igual ao MP. A reconciliação alerta. O estorno é manual (P11), e a pré-autorização (P12) resolveria.
13. **Lojas de homologação `00906885%`** gravam normalmente e são separadas em relatório.

---

## 10. Perguntas em aberto

### Ao usuário (negócio)
- **P1.** Gateway: aprova **Pagar.me** (com a condição do Apple Pay na fase 0) ou prefere outro (seção 3)?
- **P2.** Quem liga e desliga a carteira de uma loja: o suporte da Dalcatech (comando, na fase 1) ou o próprio restaurante por algum painel (projeto à parte)?
- **P3.** Conciliação no PDV: a carteira entra no AllFood como "CARTAO DE CREDITO" na **mesma moeda padrão do cartão MP**, embora o dinheiro caia na conta do gateway. É aceitável? (O AllFood não pode ser alterado.)
- **P4.** Uma loja com MP **só Pix** que precise configurar a moeda de crédito para a carteira passa a mostrar **cartão no Brick do MP** (A3). Aceita? Ou essas lojas ficam sem carteira até haver alternativa?
- **P5.** Cartão de débito na carteira: mandar como `web debito` (recomendado) ou sempre `web credito`?
- **P6.** Pedir o e-mail na própria folha da carteira (recomendado, se o gateway exigir)? E o CPF: só o do cadastro, ou pedir quando faltar?
- **P7.** Pode existir loja **só com carteira** (sem MP e sem pagar na entrega)? Nesse caso, quem não tem Google Pay/Apple Pay não consegue pagar.
- **P8.** Só à vista (1x)? (Recomendado.)
- **P9.** Domínio próprio (`baitnazha.com.br` e outros que surgirem) também com Apple Pay?
- **P10.** Nome na fatura do cliente: nome fantasia da loja (truncado) ou configurável por loja?
- **P11.** Estorno de "pago sem pedido" e de divergência: quem faz e como (o restaurante no dashboard do gateway, como no MP hoje)?
- **P12.** Captura: automática, igual ao MP (fase 1), ou investir em pré-autorização + captura depois do pedido criado (elimina "pago sem pedido")?
- **P13.** Histórico no `api` (8.3): quer? Para quê? Incluir o MP no futuro?
- **P14.** A Dalcatech vai cobrar algo do restaurante pela carteira? (Pode exigir dado na config ou no relatório.)

### Ao gateway (Pagar.me; adaptar se for outro)
- **G1.** Estrutura exata do pedido com `google_pay` e `apple_pay` no `credit_card` (API v5). `customer.document` é obrigatório?
- **G2.** O `gatewayMerchantId` do Google Pay é o `account_id` da conta do restaurante, e funciona com o **merchantId do Google da Dalcatech**?
- **G3.** Aceita `PAN_ONLY` além de `CRYPTOGRAM_3DS`? Exige 3DS para `PAN_ONLY`? Quais bandeiras (Elo, Amex, Hipercard) na carteira?
- **G4.** Suporta `Idempotency-Key`? Busca de pedido por `code`? Limite de tamanho do `code`?
- **G5.** Lista de status de order/charge/transaction e qual indica análise de antifraude. O tipo do cartão (crédito/débito) vem na resposta?
- **G6.** Webhook: configurado por conta no dashboard ou por API? Tem autenticação (basic auth/assinatura)? Nomes dos eventos?
- **G7.** **Apple Pay com várias contas:** o certificado de processamento é por conta Pagar.me? Uma conta Pagar.me pode usar um Merchant ID da Dalcatech compartilhado? Quem faz a validação de merchant?
- **G8.** Existe programa de parceiros/Hub para a Dalcatech receber a chave da loja sem troca manual?
- **G9.** Sandbox: como testar Google Pay (ambiente TEST) e Apple Pay sem cobrança real? Taxa da carteira é igual à do crédito?

### À Apple (spike da fase 0)
- **A1.** Vários Merchant IDs do mesmo time podem ser verificados **no mesmo domínio**? O arquivo de verificação é por Merchant ID ou por time? Precisa continuar publicado (há reverificação)?
- **A2.** O programa de plataformas/integradores (registro de domínio de comerciantes por API) se aplica à Dalcatech, que não é processadora?
- **A3.** Com Merchant ID único da Dalcatech e contas de gateway diferentes por loja, existe forma suportada sem decifrar o token?
- **A4.** Lista oficial de hosts da `validationURL` para a allowlist.
- **A5.** Apple Pay em WKWebView (Instagram) e no SFSafariViewController (WhatsApp) funciona com Apple Pay JS?
- **A6.** Nome exibido na folha: Merchant ID da Dalcatech com `displayName` da loja é permitido?

### Ao Google
- **GG1.** Um `merchantId` da Dalcatech (integrador) pode atender lojas de CNPJs diferentes com `PAYMENT_GATEWAY`? Há requisito de cadastro por loja?
- **GG2.** Requisitos da revisão de produção para web (domínios, prints, marca).
- **GG3.** Google Pay em WebView de apps (Instagram/WhatsApp no Android).

---

## Fontes

- Código: `cardapiowebvite/src/pages/pagamento/components/{BlocoPagamento,MercadoPago,PixQRCode}.tsx`, `src/utils/{enviarPedido,pagamentoPendente}.ts`, `src/store/{pagamento,empresa}.ts`, `src/hooks/{usePagamentoPolling,useVerificarAbertura}.ts`, `src/api/deliveryNovo.ts`, `src/types/mercadoPago.ts`, `src/operacao/*`, `src/App.tsx`, `deploy.cjs`. Backend: `routes/api.php`, `app/Http/Controllers/deliverywebnovo/pagamentoController.php`, `app/Http/Utils/deliverywebnovo/{PedidoFinalizador,ValidacaoPedidoNovo,EmpresaConexao,MercadoPagoApi}.php`, `app/Models/deliverywebnovo/DeliveryPedidoNovo.php`, `app/Console/Commands/ReconciliarDeliveryWebNovo.php`, `app/Console/Kernel.php`, `app/Http/Controllers/cardapio/v3/buscaritensController.php`, `app/Models/delivery/{deliveryWebConfig,androidOperacaoDelivery}.php`, `database/deliverywebnovo.sql`, `config/services.php`. AllFood (só leitura): `Classes/CONTROL/Operacionais/AndroidCONTROL.cpp`, `Classes/DAO/Integracoes/CardapioWebServiceDAO.cpp`, `Classes/DAO/Operacionais/AndroidDAO.cpp`, `Classes/CONTROL/Operacionais/PagamentoCONTROL.cpp`.
- Banco de teste (MCP `banco-teste`): `descrever_tabela mercadopago`, `descrever_tabela deliveryweb_config`, `listar_tabelas` com os filtros "merc", "pag" e "deliveryweb".
- Web (pesquisa da sessão principal, não lida por mim): Pagar.me https://docs.pagar.me/docs/google-pay-tm-guide e https://docs.pagar.me/reference/google-paytm-api ; Cielo https://docs.cielo.com.br/ecommerce-cielo/docs/e-wallets ; Stripe https://support.stripe.com/questions/accepted-payment-methods-in-brazil ; Getnet https://docs.globalgetnet.com/en/products/online-payments/regional-api?doc=google-pay ; Apple https://developer.apple.com/apple-pay/payment-platforms/ ; PagBank https://developer.pagbank.com.br/reference/como-integrar-o-google-pay
