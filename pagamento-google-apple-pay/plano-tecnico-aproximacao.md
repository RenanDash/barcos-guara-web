# Plano técnico: cobrar por aproximação no celular do restaurante (InfinitePay e GoPag)

Architect, 09/12/2026. Status: **proposta para o checkpoint**. Nada foi implementado.
Arquivo de destino (salvo pela sessão principal): `.claude/planos/pagamento-google-apple-pay/plano-tecnico-aproximacao.md`.
Pesquisa de origem: `receber-por-aproximacao.md` (seções 2.1 e 2.2). Referência de padrões: `plano-tecnico.md` (carteira digital).

Marcação: **[confirmar]** = depende da InfinitePay ou da GoPag (não li as docs; vem da pesquisa da sessão principal) e precisa de resposta antes de codar a parte afetada. **[spike]** = só se descobre testando no celular (fase 0).

---

## 0. Resumo

- **O que é:** uma tela web "Cobrar", aberta no navegador do celular do restaurante (garçom, entregador, atendente), manda a cobrança para a **InfinitePay** ou para a **GoPag**, conforme a loja escolheu. O cliente aproxima o cartão (crédito ou débito) e o resultado volta para a tela e para o backend. Cada restaurante usa a sua conta e escolhe a empresa.
- **Como fica:**
  - **Backend V3:** um módulo novo e isolado, `cobrancapresencial`, com um **adaptador por empresa**, uma tabela de cobranças com token idempotente e máquina de estados, config por loja com segredos cifrados, login próprio e reconciliação. Segue o padrão do módulo `filasweb`.
  - **Front:** um **módulo reutilizável** que não depende do sistema onde vai rodar. É um núcleo em TypeScript puro mais componentes React (`<CobrarNoCelular/>`, `<ResultadoDoRetorno/>`, `<AssistenteCobrancaPresencial/>`, `<LoginCobranca/>`), sem Zustand, Redux, React Query nem Tailwind, para encaixar no cardapiowebvite, no recepcaoweb ou num app novo.
- **Diferença que pesa no desenho:**
  - Na **GoPag**, o resultado é **confirmado no servidor**: webhook mais consulta à API.
  - Na **InfinitePay**, o resultado é **só informado pelo celular**: não há API, webhook nem consulta. Ele fica como "informado, não conferido", com proteções contra falsificação e conferência depois.
- **PDV:** só fica registrado no backend. O AllFood não muda e as tabelas `allfood_lio*` não são usadas. O caixa continua lançando no PDV à mão. O módulo dá a lista do dia para conferir.
- **"Jeito fácil de configurar":** um assistente (wizard) em que o próprio gerente do restaurante escolhe a empresa, segue os passos guiados com validação automática, testa com uma cobrança de R$ 1,00 e ativa. Como plano B, o suporte usa comandos artisan.
- **Fases:**
  - 0: spikes (InfinitePay pelo navegador; GoPag sandbox e modelo de conta) e respostas comerciais.
  - 1: backend e módulo de cobrança.
  - 2: assistente.
  - 3: piloto na loja `00906885654792`.
  - 4 (opcional): conferência do extrato da InfinitePay e histórico no banco `api`.

---

## 1. Contexto

### 1.1 Requisito (palavras do usuário)

"Faça um plano técnico com os dois [InfinitePay e GoPag], vai ficar a critério do meu cliente escolher. Quero mandar do meu projeto web para o sistema deles e voltar para meu sistema web. Coloca no plano também um jeito fácil do cliente configurar."

O que já foi decidido:

- O celular com NFC é do restaurante. Não existe app nativo nosso: a tela roda no navegador.
- Habilitação é por loja.
- O sistema que vai hospedar a tela ainda não foi decidido (cardapiowebvite, recepcaoweb ou app novo).
- Não há integração com o PDV.
- Mercado Pago fica fora.
- Tem que valer para mesa, delivery e balcão, com o valor vindo de comanda ou pedido, ou digitado.

### 1.2 Achados no código (conferidos)

| # | Achado | Onde | Efeito no plano |
|---|---|---|---|
| C1 | O **`filasweb`** é o padrão mais novo de módulo isolado com login de restaurante. Usa JWT com claim `sis` ("o segredo do JWT é compartilhado com o resto do sistema; sem isso um token da recepção/analytics valeria aqui"), a tabela **central** `promoters` (conexão `mysql`, `idempresa_fk` → `empresa.id`), `perfilGerencial` (0 = promoter, 1 = gerente), `hash_equals` e `throttle:20,1` no login | `routes/api.php:325-366`, `app/Http/Controllers/filasweb/authController.php`, `app/Http/Middleware/filasweb/JwtFilasweb.php`, `app/Models/filasweb/promoters.php` | O módulo copia esse padrão: claim `sis = 'cobranca'`, middleware próprio e empresa vinda do token, nunca do corpo da requisição |
| C2 | **Logins antigos que não podem ser reaproveitados para pagamento.** `analytics/v1|v2 auth` (`api\usuarioController::authenticate*`) e `recepcao/v1 auth` (`recepcao\promotersController::authenticate`) aceitam uma **senha mestra fixa no código**. O analytics ainda tem **credenciais de banco fixas no código-fonte**. O `JwtMiddlewarePromoter` devolve **200** com `{status: 'Token e invalido'}` em vez de 401. Nenhum dos dois põe claim `sis` | `app/Http/Controllers/api/usuarioController.php:39-78`, `app/Http/Controllers/recepcao/promotersController.php:31`, `app/Http/Middleware/JwtMiddlewarePromoter.php` | Login **próprio** do módulo, que não aceita token do analytics nem da recepção. **Vale avisar o usuário à parte:** é um risco de segurança que já existe e fica fora deste escopo |
| C3 | `config/jwt.php`: `'ttl' => null`, ou seja, token **sem expiração** | `config/jwt.php:104` | O módulo emite token com validade (TTL próprio, ex.: 12 h) e o middleware exige `exp` |
| C4 | A conta da mesa e da comanda-cartão vem de `cardapioweb_vendas` (banco da loja, `mysql2`), por `numeroCMS` | `cardapio/v3/buscarMesaController::buscarItensDaMesa`, model `cardapioWebVendas` | Dá para calcular um **valor de referência** no servidor (soma de `valorTotal`) |
| C5 | Banco de teste: `descrever_tabela cardapioweb_vendas` mostrou `tipoComanda`, `numeroCMS`, `valorTotal`, `descontoItem`, `numeroEmpresa_FK`. A consulta `SELECT tipoComanda, COUNT(*), COUNT(DISTINCT numeroCMS), SUM(descricaoItem LIKE '%TAXA%' OR ... '%SERVI%' OR ... '%COUVERT%') ... GROUP BY tipoComanda` devolveu cartao 68/4/0, **delivery 333/55/37** e mesa 23/8/0. As 37 linhas de delivery são todas **"TAXA DE ENTREGA"** | MCP `banco-teste` | A soma **não traz taxa de serviço (10%) nem pagamentos parciais já feitos no PDV**. Por isso o valor do servidor é **referência**, não teto rígido (pergunta U3). Delivery de outros canais também aparece ali (`tipoComanda='delivery'`). Ressalva: o banco de teste é de uma loja só |
| C6 | Tentativas do delivery web ficam em `delivery_pedido` (banco `api`), com `valor` calculado no servidor | `DeliveryPedidoNovo` | Origem "pedido do delivery web" usa `delivery_pedido.valor` como referência |
| C7 | O `Crypt` quase não é usado (só `app/Http/Utils/recepcao/LinkTokenUtils.php`) | grep | Segredo cifrado com `Crypt::encryptString` (APP_KEY), como no `plano-tecnico.md`. Trocar a APP_KEY impede decifrar (documentar) |
| C8 | Laravel 13, PHP 8.4, Guzzle 7.10, tymon/jwt-auth 2.3. Não há `tests/Unit/deliverywebnovo`. Os `.sql` ficam em `database/sql/` e são rodados à mão (skill `guardar-dados`: as migrations foram removidas) | `composer.json`, `database/` | Tabelas novas por `.sql` em `database/sql/`, rodado pelo usuário |
| C9 | O **recepcaoweb** é React 19, Vite, Redux Toolkit e axios (`DNS.http`, timeout de 15 s, `X-Requested-With`). O token fica no `sessionStorage` (`CustomSessionStorage`). A base é `https://analytics-api.dalcatech.com.br/recepcao/v1`. Não usa Tailwind | `recepcaoweb/src/api/dns.ts`, `apiPromoter.ts`, `store/session.ts` | O módulo de front não pode depender de Zustand, Tailwind nem React Query. HTTP por `fetch` com base URL e token injetados |
| C10 | O **cardapiowebvite** é o app **do cliente final** e não tem login de equipe. As operações são configuradas por build (`src/operacao/*`, `RecursosDaOperacao`). O `CardapioHeader` é compartilhado | `src/operacao/tipos.ts`, `CLAUDE.md` | Se ele hospedar, é uma rota de equipe separada, lazy, **fora do header** e das abas do cliente (seção 6.4) |

---

## 2. Fluxo ponta a ponta

### 2.1 InfinitePay (deeplink; **não confirmado no servidor**)

```
Operador (tela web "Cobrar")      Backend (cobrancapresencial)        App InfinitePay (mesmo celular)
        |                                   |                                   |
1. valor, crédito/débito, parcelas          |                                   |
   token=uuid (guardado no sessionStorage)  |                                   |
        |-- POST /cobrancas --------------->|                                   |
        |                                   | grava cobranca (estado=criada),   |
        |                                   | gera nonce de uso único (guarda   |
        |                                   | só o hash, expira em 15 min),     |
        |                                   | monta o deeplink:                 |
        |                                   |  amount=<centavos>&payment_method |
        |                                   |  &installments&order_id=<uuid>    |
        |                                   |  &handle=<InfiniteTag da loja>    |
        |                                   |  &result_url=https://<api>/cobranca|
        |                                   |    presencial/v1/infinitepay/     |
        |                                   |    retorno/<uuid>/<nonce>         |
        |                                   |  &app_client_referrer=Dalcatech   |
        |                                   |  (+af_force_deeplink=true no iOS) |
        |                                   | estado=aguardando                 |
        |<-- {acao:'abrir_link', links} ----|                                   |
2. botão "Abrir InfinitePay" (<a href>, gesto do usuário)                       |
        |---------------------------------------------- abre o app ------------>|
        |   (a aba fica em segundo plano; o Android pode matar a aba)           | cliente aproxima o cartão
        |                                   |<-- GET result_url?order_id&nsu&aut&card_brand
        |                                   |    &user_id&access_id&handle&merchant_document[&warning]
        |                                   | valida: nonce (hash, não usado, no prazo),
        |                                   | order_id == uuid, handle == config,
        |                                   | merchant_document == CNPJ da loja, nsu inédito;
        |                                   | sem warning -> estado=informada (NÃO conferida)
        |                                   | com warning -> estado=recusada
        |                                   | 302 -> <urlRetorno do hospedeiro>?c=<uuid>
        |   (o navegador abre a página de resultado, talvez numa aba nova) [spike]
3. A página de resultado mostra o estado e avisa a aba original por BroadcastChannel;
   a aba original, ao voltar a ficar visível (visibilitychange), consulta GET /cobrancas/<uuid>.
4. Sem retorno em 15 min -> reconciliação marca expirada ("confira no app InfinitePay antes de cobrar de novo").
```

**O que o servidor sabe:** apenas o que o celular informou. O nonce de uso único impede que um terceiro **forje** o retorno ou o **repita**. Ele **não** impede um funcionário desonesto, que vê a URL no próprio celular. Contra isso: estado `informada` (visível como "não conferida"), conferência pelo gerente e, na fase 4, importação do extrato da InfinitePay ligando por NSU e `order_id` **[confirmar se o extrato traz esses campos]**. A InfinitePay **não devolve o valor** no retorno: o servidor registra o valor que mandou.

**Sucesso ou erro:** não há campo de status. Regra provisória: com `warning` → recusada; sem `warning` e com `nsu` e `aut` → informada; sem nada disso → `incerta` **[confirmar]**.

### 2.2 GoPag (API + push; **confirmado no servidor**)

```
Operador (tela web; pode ser outro aparelho)   Backend                       GoPag API             App GoPag (celular-terminal)
        |                                        |                              |                          |
1. valor, crédito/débito, parcelas, "qual celular" (terminal)                    |                          |
        |-- POST /cobrancas {token,...} -------->|                              |                          |
        |                                        | grava (criada); trava atômica criada->enviando           |
        |                                        |-- POST /v1/marketplaces/{mkt}/transactions (mTLS+Bearer) |
        |                                        |   payment_locale=tap_to_pay, payment_type, amount,       |
        |                                        |   on_behalf_of, terminal, installment_plan,             |
        |                                        |   reference_id=<uuid>, notification="Mesa 12 R$ 85,90"   |
        |                                        |<-- 201 {id, status: pending} |                          |
        |                                        | estado=aguardando, guarda transaction_id                 |
        |<-- {acao:'aguardar_push', terminal} ---|                              |-- push ----------------->|
2. "Aproxime o cartão no celular 'Caixa 2'"      |                              |                          | abre o NFC; cliente aproxima
   polling GET /cobrancas/<uuid> a cada 2 s      |<-- webhook transaction.succeeded|failed ----------------|
                                                 | NÃO confia no corpo: GET detalhes da transação (mTLS),   |
                                                 | confere reference_id, amount, terminal, on_behalf_of;    |
                                                 | estado=aprovada|recusada (confirmacao='servidor')        |
        |<-- estado final (polling) -------------|                              |                          |
3. Sem webhook em 3 min -> reconciliação consulta; em 10 min -> cancela na GoPag e marca expirada.
   Aprovação que chega DEPOIS de expirada -> vira aprovada, com alerta "aprovada após expirar".
4. Timeout no POST de criação -> estado=incerta; a reconciliação procura por reference_id [confirmar] e resolve.
```

Se a tela e o terminal forem o mesmo celular: o push abre o app GoPag, e o operador volta à aba depois. O callback por deeplink do app tem esquema não documentado, então não dependemos dele. A tela se resolve pelo polling e pelo `visibilitychange`.

---

## 3. Decisões de design

- **D1. Módulo isolado `cobrancapresencial`** (controllers, models, utils, middleware e comandos na própria pasta, rota `cobrancapresencial/v1`), como o `filasweb`. Nada do `deliverywebnovo`, do MP nem do `cardapio/v3` é alterado. Por quê: não pode quebrar o que está em produção, e o hospedeiro ainda não foi decidido.
- **D2. Adaptador por empresa** (`ProvedorCobranca`, `InfinitePayProvedor`, `GoPagProvedor`, `ProvedorFactory`). O resto (estados, idempotência, telas) não conhece a empresa. O método `confirmaNoServidor(): bool` diz se dá para consultar. Por quê: duas empresas com modelos opostos, e talvez uma terceira no futuro (PagBank, Stone).
- **D3. O backend monta o deeplink da InfinitePay.** O front recebe a URL pronta. Por quê: o nonce, o `handle` e o `result_url` ficam num lugar só, e o front não precisa saber da InfiniteTag.
- **D4. O `result_url` aponta para o backend**, que registra e redireciona (302) para a página do hospedeiro. O id e o nonce vão no **caminho**, não na query. Por quê: o registro acontece mesmo que o front não carregue (aba morta, app abrindo outro navegador), e os parâmetros que a InfinitePay acrescenta não brigam com os nossos **[confirmar como ela acrescenta: `?` ou `&`]**.
- **D5. Valor em centavos inteiros** (`valor_centavos INT`). A InfinitePay e a GoPag trabalham em centavos, e assim não há arredondamento de ponto flutuante.
- **D6. Valor informado pelo operador, com referência do servidor.** Quando a origem existe (mesa, comanda-cartão, pedido), o servidor calcula `valor_referencia_centavos` e o front preenche o campo com esse valor. O operador pode mudar (fechamento parcial, taxa de serviço). O servidor guarda os dois e marca `acima_da_referencia` se passar da referência. Limites: mínimo R$ 1,00 (InfinitePay exige 100 centavos) e máximo configurável por loja. Por quê: C5 mostra que a soma do servidor não inclui taxa de serviço nem parciais pagos no PDV. Teto rígido travaria o garçom. Regra final é a pergunta U3.
- **D7. Uma cobrança nunca vira duas.**
  - `token_idempotencia` (uuid do front) com índice único: repetir o POST devolve a mesma cobrança.
  - GoPag: trava atômica `UPDATE ... SET estado='enviando' WHERE id=? AND estado='criada'` antes de chamar a API. Uma cobrança em `enviando` ou `incerta` **nunca** é reenviada, só consultada (igual ao D9 do `plano-tecnico.md`).
  - Um terminal GoPag com cobrança `aguardando` não recebe outra (409 "o celular X já está com uma cobrança aberta").
  - Para a mesma referência (ex.: mesa 12) com cobrança `aprovada` ou `informada` nos últimos 10 min, o front pede confirmação ("já foram cobrados R$ X há 2 min; cobrar de novo?").
- **D8. Estados:** `criada → enviando → aguardando → {aprovada | informada | recusada | cancelada | expirada | incerta}`. Transições extras permitidas: `expirada|incerta → aprovada|recusada` (resultado tardio, com alerta) e `informada → conferida_ok | conferida_divergente` (coluna `conferencia`, não estado). A coluna `confirmacao` vale `servidor` (GoPag), `aparelho` (InfinitePay) ou `manual`. Por quê: a tela tem que mostrar com honestidade o que é confirmado e o que não é.
- **D9. Login próprio do módulo** sobre a tabela **central** `promoters` (como o `filasweb`), com model próprio (`Operador`, claims `sis='cobranca'` e `empresa_id`) e TTL de 12 h. Gerente = `perfilGerencial=1`. **Não** aceita token do analytics, da recepção nem do filasweb (C2). Para trocar segredos no assistente, o gerente **digita a senha de novo** (reautenticação de 5 min). Ressalva: a senha do `promoters` fica em texto puro e não podemos mudar a tabela (comentário do `filasweb`). A pergunta U1 decide se basta.
- **D10. Config e estado no banco `api`** (central), segredos com `Crypt::encryptString`, `$hidden` no model. Por quê: o banco da loja é do AllFood desktop (`plano-tecnico.md`, achado das tabelas replicadas). O histórico fica em tabela `_historico` à parte (skill `guardar-dados`).
- **D11. mTLS sem certificado no disco:** o `.pfx` do ICP-Brasil é convertido para PEM no upload (`openssl_pkcs12_read`), o PEM é cifrado com `Crypt` e, na chamada, vai para o curl por `CURLOPT_SSLCERT_BLOB`/`CURLOPT_SSLKEY_BLOB` (PHP 8.1+ e libcurl 7.71+ **[confirmar no servidor Elastic Beanstalk]**). Se não houver suporte: arquivo temporário em `storage/app/tmp` com 0600, apagado num `finally`. A senha do `.pfx` não é guardada.
- **D12. GoPag nas duas hipóteses de conta**, resolvidas por `CredenciaisGoPag::daLoja($cfg)`:
  - **H1, conta própria:** token, `marketplace_id`, `on_behalf_of` e certificado **da loja**, guardados na config da loja.
  - **H2, marketplace Dalcatech:** token e certificado **da Dalcatech** em `config/services.php` (segredo no `.env` ou no Secrets Manager). Da loja só vem o `seller_id` (`on_behalf_of`).
  - Coluna `gopag_modelo` (`conta_propria` | `marketplace`). O adaptador não muda.
- **D13. Resultado na tela por polling** (2 s com a aba visível; para quando ela fica oculta e consulta na hora quando volta), não por SSE. Por quê: o backend roda com php-fpm no EB, e SSE seguraria um worker por tela.
- **D14. Front sem dependência do hospedeiro:**
  - `nucleo/` em TS puro: cliente HTTP com `fetch`, base URL e `obterToken` injetados, reducer de estados, parcelas, persistência e retorno;
  - `react/` com os componentes (React 19 como peerDependency);
  - CSS próprio com prefixo `cpw-` e variáveis CSS para o tema.
- **D15. Uma empresa ativa por loja.** Trocar de empresa desliga a outra e só pode ser feito sem cobrança `aguardando`. Por quê: o requisito é "o cliente escolhe". Ter as duas ao mesmo tempo fica como pergunta (U13).
- **D16. PDV:** só registro. O módulo oferece a lista "Cobranças de hoje" (gerente), com filtro "não conferidas", para o caixa lançar e conferir à mão. **Não** muda o AllFood nem usa `allfood_lio*`.

---

## 4. Backend (`c:\Users\henri\OneDrive\Documentos\GitHub\AllFoodOnlineAnalytics`)

### 4.1 Banco (`database/sql/cobranca_presencial.sql`, banco `api`, rodado à mão pelo usuário)

```sql
CREATE TABLE IF NOT EXISTS cobranca_presencial_config (
  id                        INT UNSIGNED NOT NULL AUTO_INCREMENT,
  empresa_id                INT          NOT NULL,          -- empresa.id (central), vem do token
  cnpj                      VARCHAR(14)  NOT NULL,          -- só dígitos (denormalizado)
  numero_empresa_fk         INT          NOT NULL DEFAULT 1, -- filial no banco da loja (cardapioweb_vendas)
  provedor                  VARCHAR(12)  NULL,              -- 'infinitepay' | 'gopag' | NULL (não escolheu)
  ativo                     TINYINT(1)   NOT NULL DEFAULT 0,
  ambiente                  VARCHAR(10)  NOT NULL DEFAULT 'producao', -- 'sandbox' | 'producao' (GoPag)
  aceita_credito            TINYINT(1)   NOT NULL DEFAULT 1,
  aceita_debito             TINYINT(1)   NOT NULL DEFAULT 1,
  max_parcelas              TINYINT      NOT NULL DEFAULT 1,
  valor_maximo_centavos     INT          NOT NULL DEFAULT 500000,
  -- InfinitePay
  infinitepay_handle        VARCHAR(40)  NULL,              -- InfiniteTag (não é segredo)
  -- GoPag
  gopag_modelo              VARCHAR(16)  NULL,              -- 'conta_propria' | 'marketplace'
  gopag_marketplace_id      VARCHAR(64)  NULL,
  gopag_seller_id           VARCHAR(64)  NULL,              -- on_behalf_of
  gopag_token_cifrado       TEXT         NULL,              -- Crypt (H1)
  gopag_cert_pem_cifrado    MEDIUMTEXT   NULL,              -- Crypt: cert + chave PEM (H1)
  gopag_cert_titular        VARCHAR(150) NULL,
  gopag_cert_cnpj           VARCHAR(14)  NULL,
  gopag_cert_validade       DATE         NULL,
  gopag_webhook_ref         CHAR(32)     NULL,              -- id opaco aleatório na URL do webhook
  -- assistente
  assistente_passos         JSON         NULL,              -- {"provedor":true,"handle":true,"teste":"2026-12-10T..."}
  testado_em                DATETIME     NULL,
  atualizado_em             DATETIME     NOT NULL,
  atualizado_por            INT          NULL,              -- promoters.Id
  PRIMARY KEY (id),
  UNIQUE KEY uq_cpc_empresa (empresa_id),
  UNIQUE KEY uq_cpc_webhook (gopag_webhook_ref)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cobranca_presencial_terminal (   -- celulares cadastrados na GoPag
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  config_id     INT UNSIGNED NOT NULL,
  terminal_id   VARCHAR(64)  NOT NULL,                       -- id da GoPag
  apelido       VARCHAR(40)  NOT NULL,                       -- "Celular do caixa"
  ativo         TINYINT(1)   NOT NULL DEFAULT 1,
  ultimo_uso_em DATETIME     NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cpt (config_id, terminal_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cobranca_presencial (
  id                          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid                        CHAR(36)     NOT NULL,          -- id público (order_id / reference_id)
  token_idempotencia          CHAR(36)     NOT NULL,
  empresa_id                  INT          NOT NULL,
  cnpj                        VARCHAR(14)  NOT NULL,
  provedor                    VARCHAR(12)  NOT NULL,
  ambiente                    VARCHAR(10)  NOT NULL,
  teste                       TINYINT(1)   NOT NULL DEFAULT 0, -- cobrança de teste do assistente
  operacao                    VARCHAR(10)  NOT NULL,          -- mesa | delivery | balcao | avulso
  referencia_tipo             VARCHAR(20)  NULL,              -- mesa | cartao | pedido_web | comanda_delivery | senha | livre
  referencia                  VARCHAR(40)  NULL,
  valor_centavos              INT UNSIGNED NOT NULL,
  valor_referencia_centavos   INT UNSIGNED NULL,
  acima_da_referencia         TINYINT(1)   NOT NULL DEFAULT 0,
  forma                       VARCHAR(7)   NOT NULL,          -- credito | debito
  parcelas                    TINYINT      NOT NULL DEFAULT 1,
  estado                      VARCHAR(12)  NOT NULL,          -- ver D8
  confirmacao                 VARCHAR(8)   NULL,              -- servidor | aparelho | manual
  conferencia                 VARCHAR(12)  NULL,              -- ok | divergente (InfinitePay)
  conferida_por               INT          NULL,
  conferida_em                DATETIME     NULL,
  provedor_transacao_id       VARCHAR(64)  NULL,              -- GoPag transaction_id
  nsu                         VARCHAR(64)  NULL,
  autorizacao                 VARCHAR(20)  NULL,
  bandeira                    VARCHAR(20)  NULL,
  provedor_usuario_id         VARCHAR(64)  NULL,              -- InfinitePay user_id (auditoria)
  terminal_id                 VARCHAR(64)  NULL,
  operador_id                 INT          NOT NULL,          -- promoters.Id
  aparelho_rotulo             VARCHAR(40)  NULL,              -- apelido local do aparelho que cobrou
  nonce_hash                  CHAR(64)     NULL,              -- sha256 do nonce (InfinitePay)
  nonce_expira_em             DATETIME     NULL,
  nonce_usado_em              DATETIME     NULL,
  erro_codigo                 VARCHAR(40)  NULL,
  erro_mensagem               VARCHAR(160) NULL,
  alerta                      VARCHAR(40)  NULL,              -- aprovada_apos_expirar | valor_divergente ...
  criada_em                   DATETIME     NOT NULL,
  enviada_em                  DATETIME     NULL,
  finalizada_em               DATETIME     NULL,
  atualizado_em               DATETIME     NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cp_uuid (uuid),
  UNIQUE KEY uq_cp_token (token_idempotencia),
  UNIQUE KEY uq_cp_transacao (provedor, provedor_transacao_id),
  UNIQUE KEY uq_cp_nsu (provedor, cnpj, nsu),
  KEY ix_cp_empresa_data (empresa_id, criada_em),
  KEY ix_cp_reconciliar (estado, atualizado_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cobranca_presencial_eventos (   -- trilha de auditoria (cobrança e config)
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  cobranca_id BIGINT UNSIGNED NULL,
  config_id   INT UNSIGNED    NULL,
  evento      VARCHAR(40)     NOT NULL,   -- criada, enviada, webhook, retorno, estado, config_alterada ...
  detalhe     VARCHAR(2000)   NULL,       -- só ids/estados/nomes de campo; nunca token, certificado, nonce
  operador_id INT             NULL,
  criado_em   DATETIME        NOT NULL,
  PRIMARY KEY (id),
  KEY ix_cpe_cobranca (cobranca_id),
  KEY ix_cpe_config (config_id, criado_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 4.2 Utilitários (`app/Http/Utils/cobrancapresencial/`)

- `ProvedorCobranca` (interface):
  - `nome(): string`
  - `confirmaNoServidor(): bool`
  - `iniciar(CobrancaPresencial $c, ConfigCobrancaPresencial $cfg): ResultadoInicio` (tipos: `abrir_link` {android, ios} | `aguardar_push` {transacaoId} | `incerto` | `erro_definitivo` {mensagem})
  - `consultar(CobrancaPresencial $c, $cfg): ?TransacaoProvedor` (InfinitePay: `null`)
  - `cancelar(CobrancaPresencial $c, $cfg): ?TransacaoProvedor` (InfinitePay: `null`)
  - `testarConexao($cfg): ResultadoTeste` (InfinitePay: valida o formato do handle; GoPag: GET autenticado com mTLS)
- `TransacaoProvedor`: `id`, `referencia`, `estado` (`aprovada|recusada|pendente|cancelada`), `valorCentavos`, `forma`, `parcelas`, `bandeira`, `nsu`, `autorizacao`, `terminal`, `erroCodigo`, `erroMensagem`.
- `InfinitePayProvedor`:
  - `iniciar` gera um nonce com `random_bytes(32)` em base64url, grava `sha256` e a expiração (+15 min) e monta os links. Android: `infinitepaydash://infinitetap-app?...` e, se o spike indicar, a variante `intent://...#Intent;scheme=infinitepaydash;package=<pacote>;S.browser_fallback_url=<página "instale o app">;end` **[confirmar o pacote]**. iOS: o mesmo esquema com `af_force_deeplink=true`.
  - `installments` só no crédito, limitado a `min(cfg.max_parcelas, 12, floor(valor/100))` (parcela mínima R$ 1).
  - `app_client_referrer` fixo (`config('services.cobranca_presencial.infinitepay_referrer')`). Não manda `doc_number` (LGPD, não precisamos).
- `GoPagProvedor`:
  - Cliente HTTP criado num método `cliente($cred)`: `Http::withToken()->withOptions(['curl' => [CURLOPT_SSLCERT_BLOB=>..., CURLOPT_SSLKEY_BLOB=>..., CURLOPT_SSLCERTTYPE=>'PEM']])->timeout(15)`. O método é isolado para dar para testar.
  - `iniciar`: POST da seção 2.2. Timeout → `incerto`. 4xx de validação → `erro_definitivo` com mensagem curta mapeada.
  - `consultar`: GET de detalhes **[confirmar o endpoint `docs.gopag.com.br/developers/transacoes/detalhes.md`]**. Sem `transaction_id` (incerta) → busca por `reference_id` **[confirmar se existe]**.
  - `cancelar`: void da transação pendente **[confirmar]**.
  - Status mapeados num único método privado **[confirmar a lista de status e `error_code`]**.
  - Nunca loga corpo nem resposta.
- `CredenciaisGoPag::daLoja(ConfigCobrancaPresencial $cfg)` (D12, H1 ou H2).
- `CertificadoIcpBrasil::lerPfx(string $binario, string $senha): DadosCertificado`:
  - `openssl_pkcs12_read`, validade (`validTo`, recusa vencido), titular;
  - CNPJ pelo OID ICP-Brasil `2.16.76.1.3.3` no `subjectAltName` **[confirmar a extração em PHP; pode exigir ler o otherName do DER]**;
  - cadeia ICP-Brasil por allowlist de emissores ou checagem da AC raiz **[confirmar o nível de checagem]**;
  - devolve o PEM do cert e da chave.
- `MaquinaDeEstados::transicionar(CobrancaPresencial $c, string $novo, array $dados): bool`: UPDATE atômico com `WHERE estado IN (<origens permitidas>)`. Grava o evento só quem venceu a transição (prepara o histórico).
- `ValorDeReferencia::calcular($cfg, $referenciaTipo, $referencia): ?int`:
  - `mesa` (resolve `numeroCMS` como `buscarMesaController`), `cartao` e `comanda_delivery`: `SUM(valorTotal)` em `cardapioweb_vendas` por `numeroCMS` + `tipoComanda` + `numeroEmpresa_FK` (`EmpresaConexao::conectar`);
  - `pedido_web`: `delivery_pedido.valor` (mesmo `cnpj`);
  - `senha`/`livre`: `null`.
- `ComparativoProvedores`: lê `config/cobranca_presencial_comparativo.php` (taxas, mensalidade, requisitos, data da consulta). Atualizar taxas sem deploy do front.

### 4.3 Models (`app/Models/cobrancapresencial/`)

`ConfigCobrancaPresencial`, `TerminalCobrancaPresencial`, `CobrancaPresencial`, `EventoCobrancaPresencial` (conexão `mysql`, `$hidden` nas colunas cifradas e em `nonce_hash`), `Operador` (tabela `promoters` central, `JWTSubject`, claims `sis='cobranca'` e `empresa_id`), `Empresa` (tabela `empresa`, só o que o módulo usa, como em `filasweb\empresa`).

### 4.4 Middleware

`app/Http/Middleware/cobrancapresencial/JwtCobranca.php`:

- exige `sis === 'cobranca'` e `exp`;
- carrega `Operador` e `Empresa`, e põe nos `attributes`;
- responde **401** de verdade;
- com o parâmetro `:gerente`, exige `perfilGerencial = 1` (403);
- com `:reauth`, exige o claim `reauth_ate` maior que agora (token curto emitido por `POST auth/reautenticar`).

### 4.5 Rotas (`routes/api.php`, grupo novo `cobrancapresencial/v1`)

| Rota | Auth | O que faz |
|---|---|---|
| `POST auth` (`throttle:20,1`) | não | Login `{email, senha}` → `{token (TTL 12h), operador:{id,nome,gerente}, empresa:{id,nome}}` |
| `GET me` | operador | Valida a sessão |
| `POST auth/reautenticar` (`throttle:10,1`) | gerente | Senha de novo → token com `reauth_ate` de +5 min |
| `GET config` | operador | Parte pública: `{ativo, provedor, formas, maxParcelas, valorMinimo:100, valorMaximo, terminais:[{id,apelido}], confirmaNoServidor}`. Nunca segredo nem handle |
| `GET referencia?tipo=&ref=` | operador | `{valorReferencia, descricao}` ou `null` |
| `POST cobrancas` (`throttle:30,1`) | operador | Corpo `{token, operacao, referenciaTipo?, referencia?, valor (centavos), forma, parcelas, terminalId?, aparelhoRotulo?, urlRetorno}`. Fluxo na 4.6 |
| `GET cobrancas/{uuid}` (`throttle:120,1`) | operador | Estado para o polling. Só da empresa do token (outra empresa → 404) |
| `POST cobrancas/{uuid}/cancelar` | operador | GoPag: cancela na API (se aprovou nesse meio-tempo, devolve aprovada). InfinitePay: `cancelada` só se ainda estiver `aguardando` (com aviso: "se o cliente já aproximou, confira no app") |
| `GET cobrancas?dia=` | gerente | Lista do dia, com filtros (não conferidas, por operador) |
| `POST cobrancas/{uuid}/conferir` | gerente | `{resultado: ok\|divergente}` (InfinitePay) |
| `GET infinitepay/retorno/{uuid}/{nonce}` (`throttle:60,1`, público) | nonce | Seção 2.1. Sempre redireciona (302) para `urlRetorno?c=<uuid>`, inclusive em erro, sem detalhes na URL. Lixo → página de erro genérica |
| `POST gopag/webhook/{webhookRef}` (público) | ref opaca + consulta | Acha a config pela `webhookRef`. **Não confia no corpo**: consulta a transação pela API e confere `reference_id` de uma cobrança **daquela empresa**, `amount` e `terminal`. Idempotente. Lixo → 200. Falha passageira → 500 (a GoPag reenvia **[confirmar]**). Se a GoPag assinar o webhook, validar também **[confirmar]** |
| `GET assistente` | gerente | Estado do assistente, `assistente_passos`, comparativo |
| `PUT assistente/provedor` | gerente | Escolhe a empresa (D15) |
| `PUT assistente/infinitepay` | gerente | `{handle}`: valida o formato **[confirmar]** e normaliza |
| `PUT assistente/gopag/credenciais` | gerente + reauth | H1: `{token, marketplaceId, sellerId}`. H2: `{sellerId}` |
| `POST assistente/gopag/certificado` (multipart, máx. 50 KB) | gerente + reauth | `.pfx` + senha → `CertificadoIcpBrasil` → `{titular, cnpj, validade}`. CNPJ diferente do da loja → 422 (H1) |
| `POST assistente/testar-conexao` | gerente | `testarConexao` com erro traduzido (4.8) |
| `GET assistente/gopag/terminais-disponiveis` | gerente | Lista da API **[confirmar se existe]**. Senão, a tela pede o ID à mão |
| `PUT assistente/gopag/terminais` | gerente | `[{terminalId, apelido, ativo}]` |
| `POST assistente/teste` | gerente | Cria uma cobrança de **R$ 1,00** com `teste=1` (débito por padrão) e devolve igual ao `POST cobrancas` |
| `POST assistente/ativar` / `POST assistente/desativar` | gerente | `ativar` só se a validação do servidor passar (4.8) |

`urlRetorno`: o backend aceita só origens da allowlist `services.cobranca_presencial.origens_retorno` (ex.: `https://teste-cardapioweb.dalcatech.com.br`, o domínio do recepcaoweb, o app novo). Outra origem → 422. Isso evita redirecionamento aberto.

### 4.6 Fluxo de `POST cobrancas`

1. Valida: `token` uuid v4; `operacao` ∈ {mesa, delivery, balcao, avulso}; `valor` inteiro entre 100 e `valor_maximo`; `forma` aceita pela config; `parcelas` = 1 no débito e ≤ limite no crédito; `terminalId` obrigatório e ativo na GoPag; `urlRetorno` na allowlist.
2. A config da empresa do token tem que estar `ativo=1` (exceto `teste=1`, vindo do assistente). Senão → 422 "Cobrança por aproximação desligada nesta loja".
3. Já existe cobrança com esse `token` → **não cria nem reenvia**. Se for de outra empresa ou outro operador → 409. Se for da mesma → devolve o estado atual (e, para InfinitePay `aguardando`, devolve os links de novo, com o mesmo nonce, que só se guarda em hash: ver 4.6-a).
4. GoPag: terminal com outra cobrança `aguardando` → 409.
5. `valor_referencia` (se houver referência) e `acima_da_referencia`.
6. Grava `criada` e o evento `criada`.
7. Provedor:
   - **InfinitePay:** `iniciar` → `aguardando`, `enviada_em` → 201 `{uuid, estado, acao:'abrir_link', links}`.
   - **GoPag:** trava `criada→enviando` (0 linhas → devolve o estado atual) → `iniciar`:
     - ok → `aguardando` + `provedor_transacao_id` → 201 `{acao:'aguardar_push', terminal:{apelido}}`;
     - timeout → `incerta` → 202 `{estado:'incerta'}`;
     - erro definitivo → `recusada` + mensagem → 201.

4.6-a. **Nonce e repetição do POST:** como só o hash fica guardado, um POST repetido com o mesmo token (ex.: a rede caiu depois da resposta) **gera um nonce novo** e substitui o hash, se a cobrança ainda estiver `aguardando` e `nonce_usado_em` for nulo. O link antigo deixa de valer. Se o app InfinitePay já tinha sido aberto com o link antigo, o retorno cai na regra "nonce inválido" → registra o evento `retorno_nonce_invalido`, guarda NSU/aut como **evidência** (sem mudar o estado) e redireciona com `c=<uuid>`. A tela mostra "retorno não reconhecido, confira no app". Alternativa mais simples para o QA avaliar: cifrar o nonce com `Crypt` em vez de guardar o hash, para devolver o mesmo link. **Recomendo o hash** (vazamento do banco não forja retorno).

### 4.7 Reconciliação (`cobranca-presencial:reconciliar`, a cada 1 min no `Kernel`, flag `services.cobranca_presencial.reconciliar_ativo`, `withoutOverlapping`)

- GoPag `aguardando` com mais de 3 min → `consultar`. Com mais de 10 min e ainda pendente → `cancelar` → `expirada`.
- GoPag `enviando` (o processo morreu) ou `incerta` → busca por `reference_id`. Achou → sincroniza. Não achou depois de 15 min → `expirada` (nunca foi cobrada).
- GoPag `expirada` nas últimas 24 h → uma consulta final na janela de 15 a 30 min (pega aprovação tardia) → `aprovada` + `alerta='aprovada_apos_expirar'` + `Log::critical`.
- InfinitePay `aguardando` com mais de 15 min → `expirada` (o servidor não tem como consultar).
- Certificado GoPag vencendo em 30, 15 ou 7 dias → `Log::warning` e um aviso no `GET assistente` (banner para o gerente).
- Lojas `00906885%` entram normalmente.

### 4.8 Validação automática do assistente (no servidor)

- **InfinitePay pronta:** `handle` preenchido e teste com estado `informada` e `handle`/`merchant_document` conferidos. Se o teste deu certo mas o `merchant_document` não bate → aviso "a conta do app é de outro CNPJ" e bloqueia a ativação.
- **GoPag pronta:** credenciais e certificado (H1) válidos, `testarConexao` ok nas últimas 24 h, pelo menos 1 terminal ativo e teste `aprovada` (confirmado no servidor).
- Erros traduzidos no `testarConexao`:
  - falha no handshake TLS → "o certificado não foi aceito pela GoPag";
  - 401 → "token inválido";
  - 403 → "conta sem permissão de Tap to Pay";
  - 404 no marketplace → "ID do marketplace errado";
  - timeout → "GoPag não respondeu, tente de novo".
- Para o suporte, o `cobranca-presencial:configurar --sem-teste` permite ativar sem o teste de R$ 1,00, com motivo gravado no evento.

### 4.9 Comandos artisan (plano B do suporte)

- `cobranca-presencial:configurar {cnpj}`: interativo. Pergunta empresa, modelo, IDs; token por `secret()`; caminho do `.pfx` e senha por `secret()`; limites e terminais. Nada de segredo como argumento.
- `cobranca-presencial:testar {cnpj}`: `testarConexao` e mostra o JSON do `GET config`.
- `cobranca-presencial:desligar {cnpj}`.
- `cobranca-presencial:reconciliar` (agendado).

### 4.10 Config global (`config/services.php`, chave `cobranca_presencial`, vindo do `.env`)

`jwt_ttl_minutos` (720), `origens_retorno` (lista), `infinitepay_referrer`, `infinitepay_pacote_android`, `gopag_base_url` (sandbox/produção), H2: `gopag_token`, `gopag_marketplace_id`, `gopag_cert_pem_base64`, e `reconciliar_ativo`.

### 4.11 Segurança e LGPD

- **Segredos:** token e certificado GoPag só no servidor, cifrados, `$hidden`, entrada por HTTPS com reauth ou por `secret()` no artisan. Nunca em resposta, log, evento ou S3.
- **mTLS:** D11. A senha do `.pfx` é descartada depois da conversão.
- **Webhook:** não confiável. Sempre consulta a transação e confere empresa, referência, valor e terminal. A `webhookRef` opaca só serve para achar a config; não é autenticação.
- **Retorno da InfinitePay:** nonce de 256 bits, de uso único, com prazo, guardado em hash. `order_id`, `handle`, `merchant_document` e NSU inédito (índice único) conferidos. `card_brand` e `aut` sanitizados e com tamanho máximo. Resultado sempre marcado como `confirmacao='aparelho'`.
- **Valor:** o servidor valida os limites. O valor enviado à empresa é o gravado no servidor, nunca um recalculado no front depois.
- **IDOR:** toda rota autenticada filtra pela `empresa_id` do token. O uuid de outra empresa → 404.
- **Abuso:** throttle por rota. Login sem enumerar usuários ("Usuário ou senha incorreto"). `hash_equals`.
- **PCI:** nenhum dado de cartão passa por nós (o NFC é lido pelo app da empresa). Recebemos só bandeira, NSU e autorização.
- **LGPD:** não mandamos nem guardamos CPF do cliente (`doc_number` não é usado). Do operador, guardamos só o `promoters.Id`. O nome é resolvido na consulta. `provedor_usuario_id` (InfinitePay) é id de conta da loja, não do consumidor.

---

## 5. Front: módulo reutilizável

### 5.1 Onde fica

Recomendação: **repositório ou pasta própria** `GitHub/cobranca-presencial-web` (criada pelo usuário; nunca commitamos), com:

```
src/nucleo/        (TS puro, sem React)
  tipos.ts          contrato público (5.2)
  api.ts            cliente HTTP: criarClienteCobranca({ baseUrl, obterToken, fetch? })
  estados.ts        reducer puro da tela (5.3)
  parcelas.ts       parcelas possíveis (máx. da config, 12, parcela mínima R$ 1)
  persistencia.ts   sessionStorage 'cpw:em-andamento' = { uuid, token, provedor, criadaEm }
  retorno.ts        BroadcastChannel('cpw') + visibilitychange + polling (2 s visível, para oculto)
  plataforma.ts     android | ios | outro (escolhe o link)
src/react/
  CobrarNoCelular.tsx, ResultadoDoRetorno.tsx, AssistenteCobrancaPresencial.tsx (+ passos/),
  LoginCobranca.tsx, ListaCobrancasDoDia.tsx, useCobranca.ts, estilos.css (prefixo cpw-, variáveis --cpw-*)
demo/               app Vite de demonstração com backend simulado (para desenvolver e para o Playwright)
teste/unit (Vitest), teste/e2e (Playwright)
```

- `react` e `react-dom` ^19 como peerDependencies. **Nenhuma outra dependência** de runtime.
- Build em modo biblioteca do Vite (ESM + `.d.ts`).
- Consumo: por dependência git ou `file:` **ou** copiando `src/` para o hospedeiro (com versão no cabeçalho). Decidir quando o hospedeiro for escolhido. Se for git privado, o Amplify precisa de acesso ao repositório **[confirmar]**.

### 5.2 Contrato

```ts
export type Operacao = 'mesa' | 'delivery' | 'balcao' | 'avulso';
export type ReferenciaTipo = 'mesa' | 'cartao' | 'pedido_web' | 'comanda_delivery' | 'senha' | 'livre';

export interface ConexaoCobranca {
  baseUrl: string;                                   // .../cobrancapresencial/v1
  obterToken: () => string | null | Promise<string | null>;
  aoExpirarSessao?: () => void;                      // 401 -> hospedeiro manda para o login
}

export interface CobrarNoCelularProps {
  conexao: ConexaoCobranca;
  origem: { operacao: Operacao; referenciaTipo?: ReferenciaTipo; referencia?: string; descricao?: string };
  valorCentavos?: number;          // pré-preenche; sem valor e com referência, usa a referência do servidor
  valorEditavel?: boolean;         // padrão true
  urlRetorno: string;              // página do hospedeiro que monta <ResultadoDoRetorno/> (allowlist no backend)
  aparelhoRotulo?: string;         // apelido do aparelho (o hospedeiro pode guardar no localStorage)
  aoConcluir: (r: ResultadoCobranca) => void;
  aoFechar?: () => void;
}

export interface ResultadoCobranca {
  uuid: string;
  provedor: 'infinitepay' | 'gopag';
  estado: 'aprovada' | 'informada' | 'recusada' | 'cancelada' | 'expirada' | 'incerta';
  confirmadoNoServidor: boolean;   // true só na GoPag aprovada
  valorCentavos: number;
  forma: 'credito' | 'debito';
  parcelas: number;
  bandeira?: string; nsu?: string; autorizacao?: string;
  mensagem?: string;               // texto curto para o operador
  alerta?: 'aprovada_apos_expirar' | 'valor_divergente';
}

// <ResultadoDoRetorno conexao={...} /> lê ?c=<uuid>, mostra o estado e publica no BroadcastChannel.
// <AssistenteCobrancaPresencial conexao={...} urlRetorno="..." /> só para gerente.
// <LoginCobranca baseUrl="..." aoEntrar={(token, operador) => ...} /> opcional: o hospedeiro guarda o token onde quiser.
```

### 5.3 Estados da tela (`CobrarNoCelular`)

1. **Carregando a config.** Desligada → "Cobrança por aproximação não está ativa nesta loja" (o gerente vê o link para o assistente).
2. **Valor:** campo em reais, pré-preenchido. Com referência, mostra "Conta da mesa 12: R$ 85,90 (sem taxa de serviço)". Aviso suave se passar da referência.
3. **Forma:** Crédito / Débito (só as aceitas).
4. **Parcelas** (só no crédito, se `maxParcelas > 1`): lista calculada por `parcelas.ts`.
5. **GoPag:** "Qual celular vai receber?" (lista de apelidos; o último usado vem pré-selecionado, guardado em `localStorage`).
6. **Confirmar:** resumo e botão **Cobrar**. Gera o `token` (uuid), grava em `persistencia` **antes** do POST, faz o `POST cobrancas`. Erro de rede → repete com o **mesmo** token.
7. **Aguardando:**
   - **InfinitePay:** botão grande "Abrir InfinitePay e aproximar o cartão" (`<a href={link}>`, gesto do usuário; ver o spike S1-c para tentar abrir automático). Depois do toque: "Esperando o resultado do app InfinitePay…", com "Já terminei" (força a consulta) e "Cancelar cobrança".
   - **GoPag:** "Aproxime o cartão no celular **'Caixa 2'**. Se o app GoPag não abrir sozinho, toque na notificação." Contador de tempo e "Cancelar cobrança".
8. **Aprovada** (GoPag): verde, "Pagamento aprovado e confirmado pela GoPag", com bandeira, final, NSU e parcelas.
9. **Informada** (InfinitePay): verde com selo âmbar "**Aprovado no app InfinitePay, ainda não conferido**", com NSU e autorização.
10. **Recusada:** motivo curto e "Tentar de novo" (**token novo**).
11. **Expirada / incerta:** âmbar, "Não recebemos a resposta. **Antes de cobrar de novo, confira no app {empresa}** se a venda passou." Botões "Consultar de novo" (GoPag) e "Cobrar de novo" (com confirmação).
12. **Cancelada.**

Regras:

- Ao montar, se existir `cpw:em-andamento` e a cobrança não estiver em estado final, **retoma** (polling e tela de aguardando). **Nunca** cria uma nova sozinho.
- Resultado tardio (expirada → aprovada) troca a tela para aprovada, com o alerta "esta cobrança passou depois do tempo; não cobre de novo".
- `aoConcluir` é chamado só em estado final. Para `incerta`, só quando o operador fechar.
- Aba que perde o foco (InfinitePay): o Android pode descartar a aba em segundo plano. Ao recarregar, a `persistencia` retoma. Se o navegador abrir o `urlRetorno` numa **aba nova**, o `<ResultadoDoRetorno/>` mostra o resultado, avisa a aba antiga por `BroadcastChannel` e diz "Pronto, pode voltar para a tela anterior ou continuar por aqui" (com "Nova cobrança"). `window.close()` não funciona em aba que não foi aberta por script, então não confiar nele.

### 5.4 Assistente (`AssistenteCobrancaPresencial`): o "jeito fácil"

Só para gerente (`perfilGerencial=1`). O estado fica **no servidor** (`assistente_passos`): dá para parar e continuar depois, em outro aparelho.

- **Passo 0, o que precisa:** celular Android com NFC (InfinitePay também em iPhone XS ou mais novo), conta em uma das empresas, internet. Checklist com "Meu celular tem NFC?" (instrução: Configurações > Conexões > NFC).
- **Passo 1, escolher a empresa:** dois cartões lado a lado, com dados de `GET assistente` (comparativo do servidor e "consultado em 09/12/2026, confirme no site"):

  | | InfinitePay | GoPag |
  |---|---|---|
  | Mensalidade | Não tem | Tem (consulte a GoPag) |
  | Débito / crédito à vista / 12x (até R$ 20 mil/mês) | 1,37% / 3,15% / 12,40% | Não publicado (maquininha: 1,39% / 2,89% / 9,90%) |
  | iPhone | Sim | Em breve |
  | Confirmação automática no sistema | **Não** (você confere no app) | **Sim** |
  | O que você vai precisar | Só o app e a sua InfiniteTag | Token da API, certificado digital (e-CNPJ A1) e o celular cadastrado na GoPag |
  | Celular que cobra | O mesmo que abre a tela | Pode ser outro (a tela manda para ele) |

  Botões "Escolher InfinitePay" / "Escolher GoPag" e links para abrir conta.
- **Passo 2a, InfinitePay:**
  1. Instalar o app InfinitePay no celular que vai cobrar, entrar com a conta da loja e ativar o InfiniteTap (checklist com links).
  2. **InfiniteTag:** campo com dica de onde achar no app; o formato é validado na hora.
  3. **Teste de R$ 1,00:** "Abrir InfinitePay". Volta → "Funcionou! NSU …". O servidor confere se a conta do app é do CNPJ da loja. Depois, "Agora estorne o R$ 1,00 no app InfinitePay" (passo a passo **[confirmar caminho no app]**) e a caixa "Já estornei".
  4. **Limites:** crédito e/ou débito, até quantas parcelas, valor máximo.
  5. **Ativar.**
- **Passo 2b, GoPag:**
  1. Conta GoPag com Tap to Pay contratado (checklist e link).
  2. **Certificado digital (H1):** "Use o mesmo e-CNPJ A1 que a loja usa na nota fiscal (arquivo .pfx)". Upload e senha → mostra titular, CNPJ e validade. CNPJ diferente ou vencido → erro claro.
  3. **Token (H1):** "Portal GoPag > Configurações > API > copiar token". Colar, junto com o ID do marketplace e o ID do vendedor, se a GoPag pedir (H1). Em H2, só o código de vendedor que a Dalcatech passar, ou o cadastro feito pelo próprio assistente, se a GoPag permitir **[confirmar]**.
  4. **Testar conexão** (automático ao concluir os passos 2 e 3), com o erro traduzido (4.8).
  5. **Celulares:** lista vinda da GoPag para dar apelido ("Celular do caixa") ou "Adicionar pelo ID" (com instrução de onde achar no app GoPag **[confirmar]**).
  6. **Teste de R$ 1,00** no celular escolhido: aguarda a confirmação do servidor. Depois, estorno pela API **[confirmar]** ou instrução de estorno no portal.
  7. **Limites.**
  8. **Ativar.**
- **Passo 3, resumo:** empresa, celulares, limites, "Trocar de empresa", "Desativar". Banner de certificado vencendo.
- Reauth (senha de novo) antes dos passos 2b-2 e 2b-3.
- Onde mora: dentro do **mesmo módulo**, montado pelo hospedeiro numa rota de gerente (ex.: `/cobrar/configurar`). Independe do hospedeiro, como o `CobrarNoCelular`.

### 5.5 Como plugar em cada candidato (só o encaixe; decisão do usuário)

- **App novo (PWA "Cobrar", recomendado se a área de equipe for crescer):**
  - Vite + React + o módulo. Rotas `/entrar` (`LoginCobranca`), `/` (botão "Cobrar valor" com operação `avulso`, e depois listas de mesas e pedidos), `/cobrar/resultado`, `/cobrar/configurar`, `/cobrancas`.
  - Instalável nos celulares da equipe.
  - É a base natural do **plano B** (wrapper Capacitor), se o S1 falhar.
- **recepcaoweb:**
  - Já é usado por equipe do restaurante (promoter/gerente) e não tem Tailwind. O CSS próprio do módulo encaixa.
  - Rotas novas `/cobrar`, `/cobrar/resultado`, `/cobrar/configurar` no `react-router-dom`.
  - O token do módulo fica num `sessionStorage` próprio (`cpw:token`), **separado** do `auth` da recepção. O login da recepção **não** serve (C2: token sem `sis`, senha mestra).
  - Base URL: `https://analytics-api.dalcatech.com.br/cobrancapresencial/v1` (mesmo host do `DNS.IP_OR_DNS`).
- **cardapiowebvite** (o menos natural, porque é o app do cliente):
  - Uma rota de equipe lazy (ex.: `/equipe/cobrar`), registrada fora das abas e **fora do `CardapioHeader`** (regra do `CLAUDE.md`), que existe em qualquer operação, sem `if` de operação.
  - O módulo fica fora das pastas de operação para a fronteira do ESLint (`npm run fronteira`) continuar verde.
  - Nenhum código novo pode entrar no bundle inicial do cliente.
  - Valor da mesa pode vir da referência do servidor (`referenciaTipo='mesa'`), sem usar o estado do carrinho do cliente.
  - Rodar `npm run invariantes` e a regressão da mesa e do delivery.

Em todos: origem `mesa` (número da mesa ou comanda-cartão), `delivery` (pedido web ou comanda do PDV), `balcao` (senha, quando o balcão existir) ou `avulso` (digitado). **Nada amarrado a uma operação.**

---

## 6. Arquivos a criar e editar

### Backend (`c:\Users\henri\OneDrive\Documentos\GitHub\AllFoodOnlineAnalytics`)

| Fase | Arquivo | Ação |
|---|---|---|
| 1 | `database/sql/cobranca_presencial.sql` | Criar (4.1). O usuário roda à mão no banco `api` |
| 1 | `app/Models/cobrancapresencial/{ConfigCobrancaPresencial,TerminalCobrancaPresencial,CobrancaPresencial,EventoCobrancaPresencial,Operador,Empresa}.php` | Criar |
| 1 | `app/Http/Middleware/cobrancapresencial/JwtCobranca.php` | Criar (4.4) |
| 1 | `app/Http/Utils/cobrancapresencial/{ProvedorCobranca,ResultadoInicio,TransacaoProvedor,ResultadoTeste,ProvedorFactory,InfinitePayProvedor,GoPagProvedor,CredenciaisGoPag,CertificadoIcpBrasil,MaquinaDeEstados,ValorDeReferencia,ComparativoProvedores}.php` | Criar |
| 1 | `app/Http/Controllers/cobrancapresencial/{authController,configController,cobrancaController,retornoInfinitePayController,webhookGoPagController}.php` | Criar |
| 2 | `app/Http/Controllers/cobrancapresencial/assistenteController.php` | Criar |
| 1 | `app/Console/Commands/{CobrancaPresencialConfigurar,CobrancaPresencialTestar,CobrancaPresencialDesligar,CobrancaPresencialReconciliar}.php` | Criar |
| 1 | `app/Console/Kernel.php` | Editar: agendar a reconciliação (1 min, `withoutOverlapping`, flag) |
| 1 | `config/services.php` | Editar: chave `cobranca_presencial` (4.10) |
| 1 | `config/cobranca_presencial_comparativo.php` | Criar |
| 1 | `routes/api.php` | Editar: **acrescentar** o grupo `cobrancapresencial/v1` (4.5). Nenhuma rota existente muda |
| 1 | `tests/Unit/cobrancapresencial/*`, `tests/Feature/cobrancapresencial/*` | Criar (seção 8) |
| 4 (se aprovado) | `database/sql/cobranca_presencial_historico.sql` (banco `api`) + gravação na transição para estado final + limpeza anual | Criar/editar |

### Front (módulo, `c:\Users\henri\OneDrive\Documentos\GitHub\cobranca-presencial-web`, a criar pelo usuário)

| Fase | Arquivo | Ação |
|---|---|---|
| 1 | `package.json`, `vite.config.ts` (lib), `tsconfig.json`, `eslint.config.js` | Criar |
| 1 | `src/nucleo/{tipos,api,estados,parcelas,persistencia,retorno,plataforma}.ts` | Criar |
| 1 | `src/react/{CobrarNoCelular,ResultadoDoRetorno,LoginCobranca,ListaCobrancasDoDia,useCobranca}.tsx`, `src/react/estilos.css`, `src/index.ts` | Criar |
| 2 | `src/react/AssistenteCobrancaPresencial.tsx` + `src/react/passos/*` | Criar |
| 1 | `demo/` (app de demonstração + backend simulado) | Criar |
| 1 | `teste/unit/*.test.ts`, `teste/e2e/*.spec.ts` | Criar |

**Hospedeiro:** só o encaixe da 5.5, depois que o usuário decidir.

**Não muda:** `GitHub/AllFood`, `deliverywebnovo/*`, fluxo MP, `cardapio/v3/*`, `recepcao/*`, `filasweb/*`, `CardapioHeader`, as tabelas `allfood_lio*` e `JwtMiddleware*`.

---

## 7. Passo a passo e fases

### Fase 0: spikes e comercial (sem código de produção)

- **S1, InfinitePay pelo navegador** (Android Chrome, Samsung Internet, iPhone Safari, Chrome iOS; aba normal e PWA instalada), usando uma página HTML estática de teste com links montados à mão e `result_url` apontando para uma página que mostra a query:
  - a) `infinitepaydash://` abre o app com os valores? Há prompt "Abrir com…"?
  - b) a variante `intent://` com `browser_fallback_url` funciona? Qual o pacote?
  - c) abrir **depois** de um `fetch` (sem segundo toque) é bloqueado? Isso decide se a tela tem um ou dois toques.
  - d) onde a `result_url` abre: mesma aba, aba nova, navegador padrão ou webview do app?
  - e) como os parâmetros são acrescentados, o que vem em recusa, cancelamento e app fechado no meio, e se `order_id` volta igual;
  - f) dá para editar o valor dentro do app?
  - g) `handle` diferente da conta logada: o que acontece?
  - h) no iPhone, os termos da Apple e o `af_force_deeplink`.

  **Critério:** se a) ou d) falhar no Android Chrome → **plano B**: wrapper Capacitor do hospedeiro (WebView com o mesmo módulo; o `abrirLink` vira `App.openUrl` e o retorno chega por App Link ou esquema próprio no `appUrlOpen`), com uma porta `abrirLink` no `nucleo/plataforma.ts` para trocar a implementação. Isso já é app instalado (decisão do usuário).
- **S2, GoPag:**
  - sandbox e modelo de conta (H1 ou H2);
  - qual certificado faz o mTLS;
  - como se obtém o `terminal` (API de listagem?);
  - latência do push;
  - payload e autenticação do webhook, e reenvio;
  - endpoint de detalhes, busca por `reference_id`, cancelamento e estorno por API;
  - expiração da pendente do lado deles;
  - duas pendentes no mesmo terminal;
  - callback deeplink do app;
  - suporte a `CURLOPT_SSLCERT_BLOB` no servidor EB (`php -i | grep -i curl`).
- **Respostas:** I1 a I9 e G1 a G12 (seção 10). Decisões U1 a U13. **Fase 1 só começa** com S1 resolvido (ou plano B aceito) e G1, G3 a G6 respondidas.

### Fase 1: backend e módulo de cobrança (config pelo artisan)

1. `.sql` (não rodar; entregar ao usuário).
2. Models, `Operador` com claims e `JwtCobranca` (com `:gerente` e `:reauth`).
3. `authController` (login, me, reautenticar), no padrão do `filasweb` (`hash_equals`, throttle), com TTL próprio: `JWTAuth::factory()->setTTL(config(...))` antes de `fromUser` **[conferir na versão 2.3]**.
4. Interface, objetos de valor, `ProvedorFactory`, `MaquinaDeEstados` (transições numa tabela só, coberta por teste).
5. `InfinitePayProvedor` (links e nonce), `retornoInfinitePayController` (validações da 2.1, 302 sempre).
6. `CertificadoIcpBrasil`, `CredenciaisGoPag`, `GoPagProvedor` (cliente isolado, mapeamento de status em um método, timeout de 15 s, sem logar corpo).
7. `cobrancaController` (4.6, trava atômica obrigatória na GoPag, 409 de terminal ocupado), `configController`, `ValorDeReferencia`.
8. `webhookGoPagController` (consulta antes de confiar; idempotente).
9. `CobrancaPresencialReconciliar` + `Kernel`. Comandos `configurar`/`testar`/`desligar`.
10. Rotas e `services.php`.
11. PHPUnit (8.1).
12. Módulo: `nucleo/` com Vitest, depois `react/` (`CobrarNoCelular`, `ResultadoDoRetorno`, `LoginCobranca`, `ListaCobrancasDoDia`) e o `demo/` com backend simulado. Playwright no demo.
13. Lint e tipos do módulo (`tsc -b`, `eslint`). No backend, `php artisan test --filter=cobrancapresencial` (o programmer não roda `.sql` nem nada em produção).

### Fase 2: assistente

`assistenteController` e as rotas `assistente/*`, `AssistenteCobrancaPresencial` e passos, banner de certificado, testes.

### Fase 3: piloto

- Loja `00906885654792`: GoPag em sandbox; InfinitePay em conta de teste ou real com R$ 1,00 e estorno, **só com autorização do usuário**, no máximo ~3 cobranças reais por rodada.
- Encaixe no hospedeiro escolhido (5.5).
- Depois, uma loja real escolhida pelo usuário.

### Fase 4 (opcional)

Importar o extrato da InfinitePay (CSV, se existir) para conferir por NSU e `order_id` no painel do gerente. Histórico no `api` (8.3), se aprovado.

---

## 8. Testes, dados e operações

### 8.1 PHPUnit (`Http::fake`, banco de teste/sqlite conforme o projeto já fizer **[conferir `phpunit.xml`]**)

- **Máquina de estados:** transições válidas e inválidas; `expirada → aprovada` grava o alerta; duas transições concorrentes → só uma vence.
- **`POST cobrancas`:**
  - validações (valor < 100, acima do máximo, parcelas no débito, terminal de outra loja, `urlRetorno` fora da allowlist → 422);
  - mesmo token duas vezes → **uma** chamada à GoPag (`Http::assertSentCount(1)`);
  - token de outra empresa → 409;
  - terminal ocupado → 409;
  - timeout → `incerta`;
  - 4xx → `recusada`.
- **Retorno da InfinitePay:**
  - ok → `informada` + `confirmacao='aparelho'`;
  - com `warning` → `recusada`;
  - nonce errado, vencido ou já usado → estado intacto e evento gravado;
  - `order_id`, `handle` ou `merchant_document` diferentes → estado intacto;
  - NSU repetido → recusa;
  - sempre 302 para a origem permitida e nunca para uma URL vinda da query.
- **Webhook GoPag:**
  - corpo forjado com "succeeded" e API dizendo "pending" → continua `aguardando`;
  - `reference_id` de outra empresa → ignora;
  - valor diferente → `alerta='valor_divergente'`;
  - webhook repetido → idempotente;
  - falha na consulta → 500.
- **Reconciliação:** prazos de 3, 10 e 15 min; aprovação tardia; InfinitePay expira sem consultar.
- **Certificado:** `.pfx` de teste autoassinado (fixture gerada no teste): senha errada, vencido, CNPJ diferente, ok. A checagem da cadeia ICP-Brasil pode ser desligada por config no teste.
- **Auth:**
  - token do filasweb, da recepção ou do analytics → 401;
  - operador no assistente → 403;
  - gerente sem reauth nas credenciais → 403;
  - uuid de outra empresa → 404;
  - token sem `exp` → 401.
- **Segredos:** nenhuma resposta e nenhum `detalhe` de evento contém token, PEM ou nonce (asserção por busca de substring).
- **Cliente mTLS:** o método `cliente()` monta as opções `CURLOPT_SSLCERT_BLOB`/`SSLKEY_BLOB` (teste unitário do array de opções).

### 8.2 Vitest (módulo)

Reducer de estados (todas as transições, inclusive tardia); `parcelas.ts` (R$ 5,00 → máx. 5; limite 12; débito = 1); retomada pela `persistencia` (nunca cria cobrança sozinho); `retorno.ts` (para o polling com a aba oculta, consulta ao voltar, BroadcastChannel atualiza); `api.ts` (401 chama `aoExpirarSessao`; repetição usa o mesmo token); escolha do link por plataforma.

### 8.3 Playwright (no `demo/`, backend simulado por `page.route`)

- InfinitePay: botão com `href` certo; simular o retorno navegando para `/resultado?c=` em outra aba → a aba original atualiza; recarregar no meio → retoma.
- GoPag: o status simulado vira aprovada / recusada / expirada → telas certas; cancelar.
- Assistente: cada passo com validação ok e com erro (certificado vencido, token inválido); "Ativar" bloqueado até o teste passar.
- Se o hospedeiro for o cardapiowebvite: spec novo em `CardapioWeb/teste/` + `npm run fronteira`, `npm run invariantes` e a regressão de mesa e delivery (`npm run pagamento`, `npm run leitura-mesa`).

### 8.4 Manual (celular real, loja `00906885654792`)

- Android com NFC (Chrome e Samsung Internet) e iPhone (InfinitePay).
- Mesmo celular e celulares diferentes (GoPag).
- Aba morta no meio, rede caindo depois do toque, push ignorado, cliente desistindo, cartão recusado, débito e crédito parcelado.
- **Cobrança real só com autorização do usuário**, R$ 1,00 com estorno, no máximo ~3 por rodada.

### 8.5 Dados para relatório (skill `guardar-dados`): **sugestão, precisa de aprovação**

- **Para que serve?** Por exemplo: adoção por loja e por empresa, taxa de aprovação, quanto passa pelo celular por operação, quantas "informadas" ficam sem conferência.
- Não existe tabela de histórico de pagamento presencial no `api` (hoje: `painel_senhas_web_historico` e o plano de `cardapio_web_mesa_historico`). Então seria uma tabela nova `cobranca_presencial_historico`, com uma linha por cobrança gravada **ao chegar no estado final**, só por quem venceu a transição, com `try/catch` + `Log::warning`.
- Colunas: `cnpj`, `nome_loja`, `finalizado_em`, `provedor`, `operacao`, `forma`, `parcelas`, `valor`, `resultado` (`aprovada|informada|recusada|cancelada|expirada|incerta`), `confirmado_servidor`, `bandeira`, `segundos_ate_resultado`, `teste`.
- Sem dado pessoal (sem operador, sem NSU).
- Índices `(cnpj, finalizado_em)` e `(finalizado_em)`. 5 anos (homologação 1 ano), limpeza em 1º de janeiro às 4h, em lotes. Relatórios separando `cnpj LIKE '00906885%'`.

### 8.6 Impacto nas operações

- **Mesa:** o garçom cobra a mesa ou a comanda-cartão, inteira ou em parte. O valor de referência vem de `cardapioweb_vendas`. Nada muda no cardápio do cliente.
- **Delivery:** o entregador cobra o "pagar na entrega" (pedido web por `delivery_pedido`, ou comanda do PDV). O fluxo MP e o checkout não mudam.
- **Balcão:** `operacao='balcao'` com referência `senha` quando existir, ou `avulso` até lá. Nada no módulo depende de mesa ou delivery.
- **Header:** não muda.
- **PDV/AllFood:** não muda. Lançamento manual com a lista do dia.

---

## 9. Riscos e pontos de atenção para o QA

1. **InfinitePay pelo navegador pode não funcionar** (S1). Sem isso, a InfinitePay só entra com o plano B (wrapper).
2. **InfinitePay não é confirmada no servidor:** a tela e a lista **nunca** podem mostrar uma `informada` como "confirmada". O nonce protege contra terceiros, não contra o funcionário. Conferência pelo gerente.
3. **Cobrança dupla:** mesmo token, duplo toque, retry depois de timeout, duas abas, terminal ocupado e expirada que aprova depois. Testar concorrência da trava atômica.
4. **Resultado tardio:** a tela e o webhook têm que aceitar `expirada → aprovada` e avisar "não cobre de novo".
5. **Webhook forjado:** só a consulta à API muda estado. Conferir empresa, referência, valor e terminal.
6. **Redirecionamento aberto:** o `urlRetorno` só da allowlist. O 302 nunca usa valor vindo da query da InfinitePay.
7. **Segredos:** token, PEM, senha do `.pfx` e nonce fora de respostas, logs, eventos e front. Reauth para gravar. `$hidden`. A troca da APP_KEY impede decifrar (documentar).
8. **Auth:** não aceitar tokens de outros sistemas (C2). TTL exigido. IDOR por uuid. Operador ≠ gerente.
9. **Valor:** limites no servidor. Referência sem taxa de serviço nem parciais (C5). `acima_da_referencia` só marca, não bloqueia (até U3).
10. **Certificado ICP-Brasil:** vencimento (A1 dura 1 ano), CNPJ diferente, cadeia, suporte do curl a BLOB.
11. **Aba descartada pelo Android:** a retomada pela `persistencia` nunca cria cobrança nova.
12. **Hospedeiro:** se for o cardapiowebvite, fronteira do ESLint, bundle inicial do cliente sem o módulo, header intacto e invariantes verdes.
13. **Lojas `00906885%`:** gravam normalmente e ficam separadas em relatório.
14. **Risco que já existe (fora do escopo, avisar o usuário):** senha mestra fixa nos logins do analytics e da recepção, credenciais de banco no código do `usuarioController` e middleware da recepção que devolve 200 com token inválido.

---

## 10. Perguntas em aberto

### Ao usuário

- **U1.** Login da equipe: usar a tabela central `promoters` (como o Filas Web, senha em texto puro, gerente = `perfilGerencial`) ou criar usuários próprios do módulo (com hash, mais trabalho de cadastro)?
- **U2.** Todo operador logado pode cobrar, ou só alguns? É preciso cadastrar ou limitar aparelhos?
- **U3.** Pode cobrar **acima** do valor da conta (taxa de serviço, gorjeta)? Só avisar (proposta) ou bloquear? Qual o valor máximo padrão por cobrança (proposta: R$ 5.000)?
- **U4.** Parcelado: liberar? Até quantas vezes por padrão?
- **U5.** InfinitePay "informada, não conferida": aceita como resultado final para o operador seguir? Exige conferência do gerente no fim do dia?
- **U6.** O teste de **R$ 1,00 real** no assistente (com estorno pela própria loja) é aceitável? O suporte pode pular o teste?
- **U7.** GoPag: a Dalcatech quer ser **marketplace** (H2: contrato, responsabilidades e talvez regulação) ou cada restaurante com conta própria (H1)?
- **U8.** Quer a lista "Cobranças de hoje" (para lançar e conferir no PDV) já na fase 1 ou 2?
- **U9.** Histórico no `api` (8.5): quer? Para quê?
- **U10.** A Dalcatech vai cobrar pelo recurso? (Pode exigir dado na config.)
- **U11.** Hospedeiro (pendente): só afeta a fase 3. Prefere já um app novo como base do plano B?
- **U12.** Gorjeta separada na cobrança? (Fora do plano.)
- **U13.** Uma loja pode usar **as duas** empresas ao mesmo tempo (ex.: InfinitePay no iPhone, GoPag no Android)? O plano assume uma só.

### À InfinitePay

- **I1.** Contrato completo do retorno: campo de status, formato quando a `result_url` já tem query, o que vem em recusa, cancelamento e app fechado.
- **I2.** O retorno pode trazer o **valor**, a forma e as parcelas?
- **I3.** O deeplink é suportado a partir do navegador (Chrome, Safari, PWA)? Existe universal link https? Qual o pacote Android para `intent://`?
- **I4.** Existe API, webhook ou **extrato exportável** (CSV) com NSU e `order_id` para conciliação?
- **I5.** Estorno: só pelo app ou também por API?
- **I6.** O `handle` precisa bater com a conta logada no app? O que acontece se não bater?
- **I7.** Limites: valor máximo, parcelas, senha na tela (PIN on glass).
- **I8.** Precisa cadastrar o `app_client_referrer` ou aceitar algum termo de integrador?
- **I9.** O `merchant_document` é sempre o CNPJ? E no MEI ou CPF?

### À GoPag

- **G1.** Modelo de conta: cada restaurante com credencial própria ou subconta de um marketplace da Dalcatech? Qual certificado ICP-Brasil faz o mTLS em cada caso?
- **G2.** Sandbox com cartões ou cenários de aprovado e recusado no Tap?
- **G3.** Como obter o `terminal` (API de listagem? onde aparece no app?) e como cadastrar um celular novo?
- **G4.** Webhook: cadastro por API ou portal, por marketplace ou por vendedor? Assinatura? Política de reenvio? Lista de eventos?
- **G5.** Endpoint de detalhes da transação e **busca por `reference_id`**.
- **G6.** Cancelar transação pendente e estornar aprovada por API.
- **G7.** A pendente expira do lado de vocês? Em quanto tempo? Duas pendentes no mesmo terminal são permitidas?
- **G8.** Esquema do callback por deeplink do app GoPag.
- **G9.** iPhone: quando, e com qual iOS mínimo?
- **G10.** Taxas do Tap, mensalidade, adesão e custo da API.
- **G11.** Limite de parcelas e de valor.
- **G12.** Lista de `error_code` e `error_message`, para traduzir na tela.

---

## Fontes

- **Código backend:**
  - `routes/api.php` (grupos `analytics`, `cardapio/v3`, `recepcao/v1`, `filasweb/v1`, `deliverywebnovo`)
  - `app/Http/Controllers/filasweb/authController.php`, `app/Http/Middleware/filasweb/JwtFilasweb.php`, `app/Models/filasweb/{promoters,empresa}.php`
  - `app/Http/Controllers/api/usuarioController.php`, `app/Models/api/usuario.php`
  - `app/Http/Controllers/recepcao/promotersController.php`, `app/Models/recepcao/promoters.php`, `app/Http/Middleware/JwtMiddlewarePromoter.php`
  - `app/Http/Controllers/cardapio/v3/buscarMesaController.php`
  - `app/Http/Utils/deliverywebnovo/EmpresaConexao.php`, `app/Models/deliverywebnovo/DeliveryPedidoNovo.php`
  - `config/jwt.php`, `composer.json`, `database/`
- **recepcaoweb:** `src/api/{dns,apiPromoter}.ts`, `src/store/session.ts`, `src/features/promoters/login/authSlice.ts`, `package.json`.
- **cardapiowebvite:** `src/operacao/tipos.ts`, `src/api/mesa.ts`.
- **Banco de teste (MCP `banco-teste`):** `listar_tabelas` (filtros "cardapio" e "delivery_ped"), `descrever_tabela cardapioweb_vendas` e as duas consultas de agrupamento citadas em C5.
- **Planos:** `.claude/planos/pagamento-google-apple-pay/receber-por-aproximacao.md` e `plano-tecnico.md`. Skill `guardar-dados`.
- **Web** (pesquisa da sessão principal, não lida por mim): https://www.infinitepay.io/checkout-tap · https://gopag.com.br/solucoes-de-pagamento/integracao-api/ · https://docs.gopag.com.br/developers/transacoes/criar-transacao-maquininhas-e-celular/tap-to-pay.md

---

**Nota à sessão principal (fora do plano):** na investigação da autenticação achei um problema de segurança que já existe e não é deste escopo. `app/Http/Controllers/api/usuarioController.php` (linhas 39 a 78) tem senha mestra e credenciais de banco (usuário root) fixas no código. `app/Http/Controllers/recepcao/promotersController.php:31` aceita senha mestra. `app/Http/Middleware/JwtMiddlewarePromoter.php` devolve 200 com token inválido. Vale avisar o usuário separadamente. Não copiei os valores para este plano.
