# Projeto: celular do restaurante recebendo por aproximação (crédito e débito)

Criado em 09/12/2026. Status: **pesquisa e opções**. Nada foi implementado. O plano técnico vem depois das decisões da seção 9 e passa pelo pipeline (architect → checkpoint → programmer → QA).

Este é um projeto **separado** dos outros arquivos desta pasta:

| | `plano.md` / `plano-tecnico.md` | **Este arquivo** |
|---|---|---|
| Quem paga | Cliente, pelo cardápio web | Cliente, presencialmente |
| Quem recebe | A loja, online | O celular do restaurante (garçom, entregador, balcão) faz papel de maquininha |
| Tecnologia | Google Pay / Apple Pay no navegador | NFC do celular (Tap to Pay / Tap on Phone / SoftPOS) |

Decisão do usuário: **não usar** as tabelas `allfood_lio` / `allfood_lio_pagamentos` do AllFood.

---

## 1. Resposta curta

**Sim, dá para fazer.** O nome do recurso é **Tap to Pay** (também chamado Tap on Phone ou SoftPOS). O celular do restaurante vira maquininha: o cliente encosta o cartão, o celular ou o relógio no aparelho, e a venda passa no **crédito** (à vista ou parcelado) ou no **débito**. Várias empresas também oferecem Pix no mesmo app.

O que é preciso:

- **Android com NFC.** A versão mínima muda conforme a empresa: Android 10 no Mercado Pago, 11 no PagBank (API 30), 12 na Getnet.
- **iPhone XS ou mais novo, com iOS 17 ou mais recente**, usando o Tap to Pay no iPhone, da Apple.
- **Conta da loja numa empresa de pagamento** que ofereça o recurso (habilitação por loja, como nos outros planos).

**O que não dá:** fazer isso pelo navegador, ou seja, pelo `cardapiowebvite` ou por um PWA. Os navegadores não leem cartão por NFC. É preciso um **app instalado**: o da empresa de pagamento, um app nosso ou os dois juntos (seção 3).

---

## 2. Empresas que oferecem (pesquisa de 09/12/2026)

| Empresa | Android | iPhone | Como um sistema nosso integra | Observações |
|---|---|---|---|---|
| **Mercado Pago** (Point Tap) | Sim (Android 10+, NFC) | Sim (Tap to Pay no iPhone) | **Não está claro.** A API Orders `type: point` é documentada para as maquininhas Point Smart/Pro. O blog do MP fala em integrar o Tap to Pay no iPhone ao sistema de gestão, mas não achei documentação técnica **[confirmar]** | A loja já pode ter conta MP (é o gateway do delivery hoje) |
| **InfinitePay** (InfiniteTap) | Sim | Sim | **Deeplink documentado**: nosso app abre `infinitepaydash://infinitetap-app` com o valor e outros parâmetros, e o resultado volta numa `result_url`. **Não precisa de chave de API.** | A integração mais simples que encontrei. Contrato técnico completo (campos, assinatura do retorno) **[confirmar]** |
| **PagBank** (Tap On) | Sim: nosso app chama o app PagBank Tap On por **Intent** (Android 11+) | Sim: **framework embutido** no nosso app (SDK iOS público no GitHub). Exige o entitlement da Apple | Documentado. Cada app precisa de uma **appKey** pedida ao PagBank. A loja faz login com a conta PagBank na primeira venda | Taxas padrão, sem negociação, "a princípio" |
| **Cielo** (Cielo Tap / Tap on Phone) | Sim, **SDK** | Sim, **SDK** (desde mar/2025) | SDK documentado no portal da Cielo, com **sandbox** antes de ter afiliação | É a **única** empresa com documentação das duas coisas: carteira online (Google/Apple Pay no e-commerce, ver `plano-tecnico.md`) e Tap. Um parceiro só para os dois projetos |
| **Stone / Ton** (TapTon, Tap to Pay) | Sim (TapTon) | Sim (Ton, desde fev/2024) | O **deeplink da Stone** (`payment-app`, valor em centavos, crédito, débito, voucher e Pix, retorno por `return_scheme`) é documentado para a **maquininha Smart POS**. Para o Tap no celular, não achei nada público. O caminho seria o **Programa de Parcerias da Stone** **[confirmar]** | Mesmo grupo do Pagar.me (o gateway recomendado no `plano-tecnico.md`). Muitos restaurantes já usam POS Stone |
| **Getnet** (Get Tap) | Sim (Android 12+). Débito e crédito até 12x, Visa/Master/Elo | **Não** | Existe SDK depois de **certificar o software**, mas não é "plug and play". Sem documentação pública | Só Android |
| **SumUp** | Sim, **SDK de Tap to Pay** (Kotlin 2.0+, acesso pedido à SumUp, sandbox) | Sim (no mesmo SDK do leitor) | O SDK mais bem documentado da pesquisa | Pouca presença no nosso público |
| **Zoop** (white label) | Sim, SDK | Sim | SDK **com a marca do parceiro**: o app é nosso, com o nome Dalcatech. É o que o Nubank usa | Pensado para empresas maiores, como bancos e subadquirentes. Contrato comercial pesado |
| GoPag | Sim | ? | Diz oferecer Tap por deeplink e notificação push | Fonte só comercial |
| Rede, Safrapay, Adyen | ? | ? | Nada encontrado sobre SDK ou deeplink de Tap no Brasil | Fora por enquanto |

A Stripe tem Tap to Pay, mas a documentação dela diz que **não atende empresas fora dos EUA** no iPhone. Fica fora.

### 2.1 Sistema web + Mercado Pago (pergunta do usuário em 09/12/2026)

Documentação oficial do MP Point lida em 09/12/2026. O post do blog sobre Tap to Pay voltou 403 e não foi lido.

- **Celular como maquininha (Point Tap) acionado pelo nosso sistema: não está documentado.** Não há API, deeplink (`mercadopago://`, intent) nem SDK para um sistema de terceiros abrir o Point Tap com o valor. Hoje o Point Tap só funciona usado à mão, como na forma A. Confirmar com o comercial do MP.
- **Maquininha física Point integrada ao sistema web: documentado e funciona.**
  - O backend cria uma order (`POST /v1/orders`, `type: "point"`, `config.point.terminal_id`, `X-Idempotency-Key`, `external_reference`) e o valor aparece na maquininha. O cliente aproxima, insere ou passa o cartão.
  - Aceita débito, crédito (com parcelas), vale-refeição/alimentação e QR.
  - O resultado chega por webhook (tópico Order: `order.processed`, `order.canceled`, `order.failed`, `order.expired` etc., com assinatura `x-signature`). Também há cancelar e estornar por API.
  - Modelos: Point Smart 1, Point Smart 2, Point Pro 2 e Point Pro 3, em **modo PDV** (`PATCH /terminals/v1/setup`).
  - Pré-requisitos: criar loja e caixa na API do MP (um terminal por caixa) e associar a maquininha pelo app MP da conta da loja.
  - O access token fica **só no backend**. O site no navegador chama o nosso backend, que chama o MP.
  - Encaixa no que já existe: **cada loja já tem conta MP** (credenciais por loja na tabela `mercadopago`) e o backend já fala com a API do MP.
  - Docs: https://www.mercadopago.com.br/developers/pt/docs/mp-point/overview · https://www.mercadopago.com.br/developers/pt/docs/mp-point/configure-terminal · https://www.mercadopago.com.br/developers/pt/docs/mp-point/payment-processing · https://www.mercadopago.com.br/developers/pt/docs/mp-point/notifications
- **Celular como maquininha a partir de um sistema web, com outra empresa:** ver 2.2.

### 2.2 Empresas que deixam um sistema web cobrar no celular com NFC (09/12/2026)

Documentação lida em 09/12/2026.

**GoPag: a que mais encaixa num sistema web.**
- **Disparo:** o **nosso backend** chama a API (`POST /v1/marketplaces/{marketplace_id}/transactions` com `payment_locale: "tap_to_pay"`, `payment_type` `credit` ou `debit`, `amount` em centavos, `terminal` = o celular cadastrado, `installment_plan` para crédito e `reference_id` = nosso id). A resposta inicial vem `pending`.
- A GoPag manda um **push** para o app dela no celular do lojista, que já abre o NFC com o valor. O cliente aproxima o cartão.
- **Resultado:** por **webhook** para o nosso servidor (`transaction.succeeded` / `transaction.failed`, com `transaction_id`, `status`, `amount`, `terminal`, `reference_id`, erro). Também há um endpoint de detalhes da transação, que não li. **A confirmação fica no servidor**, sem depender do retorno do celular.
- A própria página da GoPag cita o cenário "sistema desktop/web aciona o celular por push".
- **Requisitos:**
  - credenciamento;
  - Bearer Token **só no backend**;
  - **mTLS com certificado ICP-Brasil (e-CNPJ/e-CPF)**;
  - Android 9+ com NFC, ou iPhone XS+ com iOS 18.4+ (a página comercial diz XR, o que conflita com a documentação);
  - crédito e débito.
- **Taxas:** não publicadas.
- **Modelo de conta:** a API é de "marketplace" (`on_behalf_of`). Falta confirmar se cada restaurante teria conta própria (habilitação por loja) ou ficaria como subconta da Dalcatech **[confirmar]**.
- Docs: https://gopag.com.br/solucoes-de-pagamento/integracao-api/ · https://docs.gopag.com.br/developers/transacoes/criar-transacao-maquininhas-e-celular/tap-to-pay.md

**InfinitePay (InfiniteTap): a mais simples, mas sem confirmação no servidor.**
- **Disparo:** deeplink `infinitepaydash://infinitetap-app?amount=<centavos, mín. 100>&payment_method=credit|debit&installments=<até 12>&order_id=<nosso id>&result_url=<url de retorno>&handle=<conta da loja>` (+ `af_force_deeplink=true` no iOS).
- **Resultado:** o app volta para a `result_url` com `order_id`, `nsu`, `aut`, `card_brand` etc. Não há campo claro de status.
- **Não tem API, webhook nem consulta.** O servidor só sabe o que o celular informou, e esse retorno pode ser falsificado. A conferência teria que ser pelo extrato.
- Não precisa de chave de API. Android e iPhone. Crédito e débito em até 12x.
- **Pela web:** a documentação não diz se o link funciona a partir do navegador. Precisa de teste prático: abrir `infinitepaydash://` pelo Chrome/Safari do celular e ver se o retorno para uma `result_url` https volta para a página.
- Docs: https://www.infinitepay.io/checkout-tap

**Taxas (sites oficiais, lidas em 09/12/2026; não é cotação contratual):**

*InfinitePay.* A taxa do InfiniteTap é **a mesma da maquininha**. Não há mensalidade, aluguel nem adesão. Pix é grátis. Fonte: https://www.infinitepay.io/calculadora-de-taxas e https://www.infinitepay.io/taxas.

| Faturamento mensal (recebe em 1 dia útil, Visa/Master) | Débito | Crédito à vista | 2x | 12x |
|---|---|---|---|---|
| Até R$ 20 mil | 1,37% | 3,15% | 5,39% | 12,40% |
| Acima de R$ 20 mil | 0,85% | 2,89% | 4,22% | 10,12% |
| Acima de R$ 40 mil | 0,79% | 2,79% | 4,08% | 9,56% |
| Acima de R$ 80 mil | 0,75% | 2,69% | 3,94% | 8,99% |
| **Receber na hora** (qualquer faixa e bandeira) | 2,29% | 5,49% | 10,89% | 18,29% |

- Elo/Amex são mais caros. Até R$ 20 mil: crédito à vista 2,58%, 2x 4,91%, 12x 13,41%.
- O plano é recalculado todo mês pelo faturamento do mês anterior.
- Não achei custo para a integração por deeplink.

*GoPag.* **A taxa do Tap to Pay não está em texto no site** (a página mostra só imagens) e **existe mensalidade** (assinatura por plano, sem valor publicado; pode haver taxa de configuração inicial). Como referência, as taxas das maquininhas GoPag, com recebimento em 1 dia útil e Pix 0%:

| Maquininha | Débito | Crédito à vista | 12x |
|---|---|---|---|
| Smart | 1,39% | 2,89% | 9,90% |
| Smart POS | 1,69% | 2,99% | 7,99% |
| Compacta | 1,49% | 3,09% | 10,49% |

- A home mostra 1,69% / 2,99% / 7,99% para todos os modelos, o que não bate com a tabela acima.
- Não informam se a taxa do Tap é igual à da maquininha, nem se a API tem custo à parte.
- **É preciso pedir cotação ao comercial da GoPag:** taxa do Tap, mensalidade, adesão e custo da API.
- Fonte: https://gopag.com.br/solucoes-de-pagamento/maquininhas-gopag/ · https://gopag.com.br/solucoes-de-pagamento/tap-to-pay/

**As outras** (PagBank Tap On, Cielo, SumUp, Zoop, Stone) dependem de **app nativo** para receber o resultado (Intent do Android ou SDK embutido). Daria para usar com o sistema web **embrulhado num app** (Capacitor/TWA), sem reescrever as telas, mas isso já é um app instalado.

---

## 3. Formas de fazer

### A. Só o app da empresa de pagamento (sem integração)

O restaurante instala o app (Point Tap, InfiniteTap, TapTon, PagBank, Cielo Gestão etc.) no celular do garçom ou do entregador e digita o valor. Depois, alguém lança o pagamento no PDV à mão.

- **Custo para nós:** zero. Dá para usar **hoje**.
- **Problemas:** o valor é digitado (pode sair errado), não há vínculo com a comanda nem com o pedido, e a conferência fica manual no fim do dia.
- Serve como **solução imediata** para quem pede, enquanto o integrado não fica pronto.

### B. Nosso app chama o app da empresa (app-to-app: deeplink ou Intent) **[recomendado para começar]**

Fluxo:

1. O garçom ou entregador abre **o nosso app** e escolhe a mesa, a comanda ou o pedido. O app busca o valor no backend.
2. Ele toca em "Cobrar no cartão". O nosso app abre o app da empresa **já com o valor** (e crédito ou débito).
3. O cliente encosta o cartão. Quem processa é o app da empresa, que tem as certificações (PCI MPoC, bandeiras, Apple).
4. O app da empresa **volta para o nosso** com o resultado: aprovado ou recusado, NSU, autorização, bandeira, crédito ou débito, parcelas.
5. O nosso app manda o resultado para o backend, que liga o pagamento à comanda ou ao pedido.

- **Quem oferece documentado:** InfinitePay (deeplink), PagBank Tap On no Android (Intent). Stone tem deeplink na Smart POS, e falta confirmar para o Tap.
- **Vantagens:** não precisamos de certificação de pagamento. A integração é pequena (abrir um link e tratar o retorno). Funciona bem com React Native.
- **Desvantagens:** o celular precisa ter **dois apps** (o nosso e o da empresa). A troca de tela entre eles aparece para o garçom. Cada empresa tem o seu formato de link, então é preciso um **adaptador por empresa**.
- **iPhone:** o app-to-app quase não existe. No iPhone o normal é o **SDK embutido** (forma C).

### C. SDK embutido no nosso app

O SDK da empresa roda dentro do nosso app. A leitura do cartão acontece sem sair da nossa tela.

- **Quem oferece:** Cielo (Android e iOS), PagBank (iOS), SumUp (Android e iOS), Zoop (white label), Getnet (após certificação).
- **Vantagens:** a melhor experiência para o garçom. É o único caminho bom no iPhone.
- **Desvantagens:**
  - Mais trabalho (código nativo, ou uma ponte se o app for React Native).
  - **Homologação** com a empresa a cada versão (relatos na Stone e na Getnet).
  - No iPhone, **o nosso app precisa do entitlement "Tap to Pay on iPhone"**, que a Apple aprova, e passa por revisão própria.
  - Um SDK por empresa.

### D. SoftPOS próprio (ler o cartão e falar com a adquirente nós mesmos)

**Descartado.** Exige certificação **PCI MPoC**, kernel EMV certificado pelas bandeiras e contrato direto com adquirente. Esse é o produto das empresas da tabela, não o nosso.

---

## 4. Como ficaria o nosso lado (visão geral, para o architect detalhar)

### 4.1 Um app nativo da Dalcatech

Não existe hoje, porque o `cardapiowebvite` é web. As opções:

- **React Native (Expo, com módulos nativos):** a equipe já trabalha com React e TypeScript. Os deeplinks e Intents da forma B saem fácil. Os SDKs da forma C precisam de ponte nativa, que algumas empresas já fornecem.
- **Kotlin (Android) + Swift (iOS):** melhor para SDK nativo, mas são duas bases de código e uma linguagem nova para a equipe.

Se o AllFood já tem um app Android de garçom, fica a pergunta de reaproveitá-lo ou fazer um app novo (P5). Mesmo reaproveitando, **o AllFood continua só leitura**: o app seria outro projeto.

### 4.2 Onde o recurso entra em cada operação

- **Mesa:** o garçom cobra a conta inteira ou a **parte de um cliente** (fechamento parcial) na mesa, sem levar maquininha.
- **Delivery:** o entregador cobra o "pagar na entrega" no cartão, pelo próprio celular, e não precisa carregar maquininha.
- **Balcão (quando entrar):** o atendente cobra na fila (fluxo rápido), com mais de um "caixa" usando celulares.

Por isso o app deve ser pensado **para as três operações**, sem amarrar a uma só (regra do `CLAUDE.md`).

### 4.3 Backend (Laravel V3)

- Um módulo novo `presencial` (ou outro nome que o architect escolher), com um **adaptador por empresa de pagamento**, no mesmo espírito do módulo `carteira` do `plano-tecnico.md`.
- Endpoints para: buscar o valor a cobrar (comanda, pedido, parte do cliente), **registrar a tentativa antes de abrir o app da empresa** (com token, para não lançar duas vezes) e registrar o resultado.
- **Conferência com a empresa:** quando houver API ou webhook (MP Orders, Cielo, PagBank), confirmar a venda no servidor e **não confiar só no retorno do celular**. O app pode ser fechado no meio e o retorno pode ser forjado. Quando não houver (InfinitePay deeplink), registrar como "informado pelo app" e ter conferência pelo extrato.
- Configuração por loja: empresa escolhida, credenciais (cifradas, só no servidor) e quais aparelhos ou usuários podem cobrar.

### 4.4 O ponto em aberto mais importante: como o PDV fica sabendo

Sem `allfood_lio` (decisão do usuário) e **sem alterar o AllFood** (regra do projeto), ainda não existe um caminho para o pagamento presencial **fechar a comanda no PDV sozinho**.

- O `"web credito"`/`"web debito"` do `plano-tecnico.md` só vale para pedido **online** criado pelo `PedidoFinalizador` (delivery web).
- Isso precisa ser decidido antes do plano técnico (P1). Possibilidades a investigar com o architect:
  1. o PDV continua sendo lançado à mão, e o nosso sistema dá o comprovante e a conferência (relatório de "cobrado no celular × lançado no PDV");
  2. no delivery, a cobrança na entrega fica só registrada no backend, porque o pedido já existe no PDV;
  3. outro canal que o AllFood **já** leia hoje, sem mudança nele, se existir. O architect investiga no código, que é só leitura.

---

## 5. Comparativo das formas

| | A: app da empresa | B: app-to-app | C: SDK embutido | D: próprio |
|---|---|---|---|---|
| Esforço nosso | Zero | Médio | Alto | Inviável |
| Valor digitado à mão | Sim | Não | Não | — |
| Vínculo com comanda/pedido | Não | Sim | Sim | — |
| Android | Sim | Sim | Sim | — |
| iPhone | Sim | Raro | Sim (com entitlement da Apple) | — |
| Certificação de pagamento nossa | Não | Não | Homologação com a empresa | PCI MPoC |
| Apps no celular | 1 | 2 | 1 | — |

---

## 6. Recomendação

1. **Agora:** para quem pedir, a **forma A** já resolve sem esforço.
2. **Projeto:** **forma B no Android** com **uma** empresa, numa loja piloto.
   - **Piloto mais rápido:** **PagBank Tap On** (Intent documentado) ou **InfinitePay** (deeplink sem chave).
   - **Se a ideia é ter um parceiro só para este projeto e para o Google/Apple Pay online:** conversar com a **Cielo** (SDK Android e iOS, e carteiras no e-commerce, tudo documentado) **ou** com o **grupo Stone** (Pagar.me online + Ton/Stone no Tap, mas a integração do Tap precisa do Programa de Parcerias).
3. **Depois:** iPhone pela **forma C** (SDK da empresa escolhida + entitlement da Apple).
4. Antes de tudo, resolver **como o PDV fica sabendo** (4.4). Sem isso, o ganho em relação à forma A é pequeno.

---

## 7. Limites e cuidados

- **Valor sem senha:** compras por aproximação acima de um limite pedem senha. Muitos apps de Tap pedem a senha na tela do celular (PIN on glass). Confirmar com a empresa escolhida.
- **Parcelado:** a maioria aceita, e quem paga os juros (cliente ou loja) é configuração da conta da loja.
- **Aparelhos:** celular velho ou sem NFC não funciona. Vale ter uma lista de aparelhos testados.
- **Taxas:** variam muito entre as fontes (ex.: débito no Get Tap entre 0,89% e 1,69%). Confirmar com cada empresa, para o perfil de restaurante.
- **Lojas de stores:** o app nosso precisa ser publicado na Play Store e na App Store. No iPhone ainda há a aprovação do entitlement de Tap to Pay.
- **Lojas de homologação:** testes na loja `00906885654792`, em sandbox (Cielo, SumUp e PagBank têm). Venda real só com autorização do usuário.

---

## 8. Dados para relatório (skill `guardar-dados`): sugestão

Guardar no banco `api` (tabela de histórico), por cobrança presencial: loja, operação (mesa, delivery, balcão), empresa de pagamento, crédito ou débito, valor, resultado e se foi conferida com a empresa. Isso serve para mostrar quanto passa pelo celular e para encontrar diferenças com o PDV. Excluir as lojas de homologação (`cnpj NOT LIKE '00906885%'`).

---

## 9. Perguntas em aberto

### Ao usuário

- **P1.** Como o pagamento presencial deve chegar ao PDV, sem `allfood_lio` e sem mudar o AllFood (seção 4.4)?
- **P2.** Quem vai cobrar pelo celular primeiro: o garçom (mesa), o entregador (delivery) ou os dois?
- **P3.** Android primeiro e iPhone depois, ou os dois desde o começo?
- **P4.** Uma empresa de pagamento só (escolhida pela Dalcatech) ou cada restaurante escolhe a sua dentre algumas que suportarmos?
- **P5.** Já existe app Android da Dalcatech para garçom ou entregador que deva receber isso, ou é um app novo?
- **P6.** Preferência de tecnologia para o app: React Native ou nativo?

### Às empresas (a que for escolhida)

- **E1.** Existe integração app-to-app ou SDK para o **Tap no celular** (não só para a maquininha)? Onde está a documentação?
- **E2.** O retorno traz NSU, autorização, bandeira, crédito/débito e parcelas? Tem **API ou webhook** para conferir a venda no servidor?
- **E3.** Sandbox para testar sem cobrança real?
- **E4.** Requisitos de homologação a cada versão do app?
- **E5.** Taxas para restaurante e se há programa de parceiros para software de gestão.
- **E6.** No iPhone: a empresa ajuda a pedir o entitlement de Tap to Pay da Apple para o nosso app?

---

## Fontes

- Apple, Tap to Pay no iPhone no Brasil: https://www.apple.com/br/newsroom/2023/09/apple-introduces-tap-to-pay-on-iphone-in-brazil/
- Mercado Pago: Point Tap https://www.mercadopago.com.br/ferramentas-para-vender/point-tap · Tap to Pay e sistema de gestão https://www.mercadopago.com.br/blog/integrar-tap-to-pay-sistema-gestao · Point + Orders API https://www.mercadopago.com.br/developers/pt/docs/mp-point/payment-processing
- InfinitePay: https://www.infinitepay.io/desenvolvedores · https://www.infinitepay.io/checkout-tap
- PagBank Tap On: https://developer.pagbank.com.br/docs/tap-on · https://github.com/pagseguro/pagbank-tapon-partner-ios
- Cielo: https://docs.cielo.com.br/ · https://www.mobiletime.com.br/noticias/06/03/2025/tap-to-pay-apple-cielo/ · https://blog.cielo.com.br/produtos-e-servicos/tap-to-pay-no-iphone/
- Stone/Ton: deeplink https://sdkandroid.stone.com.br/reference/pagamento-deeplink · Ton no iPhone https://macmagazine.com.br/post/2024/02/21/ton-empresa-de-pagamentos-da-stone-estreia-suporte-ao-tap-to-pay/ · Connect 2.0 https://ajuda.stone.com.br/connect-20/connect-20
- Getnet: https://www.santander.com.br/blog/ativar-get-tap · https://www.mobiletime.com.br/noticias/12/03/2026/getnet-tap-on-everything/
- SumUp: https://developer.sumup.com/terminal-payments/sdks/android/tap-to-pay/
- Zoop: https://finsidersbrasil.com.br/conteudo-de-marca/zoop-lanca-primeira-solucao-de-tap-to-pay-white-label-do-brasil
- Stripe (restrição fora dos EUA): https://stripe.com/docs/terminal/payments/setup-reader/tap-to-pay-on-iphone?locale=pt-BR
- PCI MPoC no Brasil: https://berghem.com.br/en/blog/o-que-e-pci-mpoc/
