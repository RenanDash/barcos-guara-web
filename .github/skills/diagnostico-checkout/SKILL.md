---
name: diagnostico-checkout
description: Diagnostica falhas em reservas, Pix, cartao e confirmacao de pagamento neste repositorio com testes seguros e evidencia verificavel. Use sempre que uma falha de checkout ou pagamento for investigada.
---

# Diagnostico do checkout e pagamentos

Use este procedimento sempre que for preciso explicar por que uma reserva ou pagamento nao esta funcionando. O objetivo e identificar a etapa que falha e apresentar evidencia, nao apenas repetir a mensagem generica da interface.

## Procedimento

1. **Trace o caminho afetado.** Comece na tela e no manipulador de eventos, siga a chamada do cliente ate a Edge Function e identifique a chamada ao provedor. Para este projeto, confira `src/pages/ClientPage.jsx`, `src/data/mercadoPago.js` e a funcao correspondente em `supabase/functions/`.
2. **Separe as etapas do checkout.** Verifique validacao no navegador, requisicao ao Supabase, criacao/atualizacao da reserva, chamada ao provedor e retorno/confirmacao. Compare Pix e cartao apenas onde o fluxo realmente diverge.
3. **Teste CORS sem criar pagamento.** Envie um `OPTIONS` para a URL real da Edge Function usando a origem do site e os cabecalhos de preflight que o navegador solicita. Registre status HTTP e `Access-Control-Allow-Origin`, `Access-Control-Allow-Methods` e `Access-Control-Allow-Headers`. Um preflight `200` confirma somente o CORS; nao prova que a chamada `POST` ou o provedor funcionam.
4. **Leia a evidencia da falha.** Se o preflight passar e a operacao ainda falhar, consulte os logs da Edge Function no mesmo intervalo da tentativa. Correlacione pelo `requestId` quando disponivel e use status HTTP, `error`, `message` e `causes` do provedor para localizar o campo rejeitado. Nao infira a causa a partir de um `502` generico.
5. **Registre erros no navegador quando fizer sentido.** Em operacoes assincronas que exibem um erro ao usuario ou permitem recuperacao, use `try/catch` e `console.error` no console do browser para registrar contexto tecnico sanitizado, como a etapa, o status HTTP e um `requestId`. Nao capture excecoes apenas para ignora-las: propague-as quando nao houver recuperacao local. Mantenha a mensagem ao usuario clara e sem detalhes internos.
6. **Proteja dados e evite efeitos reais.** Nao envie `POST` de pagamento em producao como teste: ele pode criar uma reserva ou iniciar uma cobranca. Prefira preflight, leitura de logs, testes automatizados e ambiente sandbox. So execute um fluxo que crie pagamento com autorizacao explicita e ambiente de teste confirmado. Nunca registre ou solicite tokens, chaves, dados de cartao, dados pessoais, QR Code ou codigo copia-e-cola Pix nos logs/resultados.
7. **Corrija a etapa comprovadamente defeituosa.** Antes de mudar parametros, valide o contrato esperado pelo Supabase e pelo provedor. Mantenha mensagens publicas genericas se necessario, mas preserve detalhes tecnicos sanitizados nos logs. Nao trate CORS, autenticacao, banco de dados e rejeicao do provedor como o mesmo erro.
8. **Repita a verificacao.** Depois da correcao, rode o teste direcionado mais pequeno que cobre a mudanca e repita o mesmo teste de runtime que falhou, se for seguro. Informe o resultado de cada verificacao e o que nao foi possivel testar.

## Relato do diagnostico

Na resposta, apresente de forma concisa:

- etapa que falhou e evidencia observada;
- testes feitos e seus resultados, incluindo status/cabecalhos de CORS quando aplicavel;
- causa confirmada ou, se ainda desconhecida, a proxima evidencia necessaria;
- alteracao feita e validacao repetida;
- qualquer limitacao de acesso a logs, ambiente sandbox ou implantacao.

Nao diga que um pagamento foi validado quando apenas o preflight CORS passou. Nao afirme uma causa sem log, resposta do provedor ou teste que a confirme.
