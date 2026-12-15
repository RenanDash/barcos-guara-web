# Táxi Náutico

Site React/Vite com Supabase Auth, PostgreSQL e Edge Functions. O navegador usa
a chave pública do Supabase; políticas RLS isolam os dados dos gerentes, e as
funções no servidor tratam pagamentos sem expor credenciais privadas.

## Configuração do Supabase

1. Crie um projeto no [Supabase](https://supabase.com/).
2. No painel do projeto, abra **SQL Editor**, copie e execute
   [`supabase/migrations/20261028000000_initial_schema.sql`](./supabase/migrations/20261028000000_initial_schema.sql).
   Isso cria as tabelas, políticas RLS e funções SQL.
3. Execute também a migração
   [`supabase/migrations/20261104000000_mercadopago_pix.sql`](./supabase/migrations/20261104000000_mercadopago_pix.sql)
   que adiciona campos de pagamento e e-mail às reservas. Ela é necessária para
   o portal do passageiro, mesmo que o Mercado Pago ainda não esteja configurado.
4. Execute a migração
   [`supabase/migrations/20261105000000_boat_contact_phone.sql`](./supabase/migrations/20261105000000_boat_contact_phone.sql)
   para adicionar o telefone de contato dos barcos existentes. Sem Supabase CLI,
   abra o arquivo no SQL Editor e execute o comando antes de usar a nova tabela
   de embarcações no gerenciamento.
5. Execute
   [`supabase/migrations/20261106000000_customer_portal.sql`](./supabase/migrations/20261106000000_customer_portal.sql)
   para habilitar a consulta segura de passagens por clientes com e-mail verificado.
6. Para habilitar pagamentos com cartão, execute
   [`supabase/migrations/20261107000000_mercadopago_credit_card.sql`](./supabase/migrations/20261107000000_mercadopago_credit_card.sql)
   depois das migrações anteriores.
7. Para permitir que cada gerente escolha a cor principal da página do cliente,
   execute [`supabase/migrations/20261208000000_manager_primary_color.sql`](./supabase/migrations/20261208000000_manager_primary_color.sql).
8. Para reajustar gastos recorrentes a partir do próximo mês, execute
   [`supabase/migrations/20261213061650_recurring_expense_amount_adjustments.sql`](./supabase/migrations/20261213061650_recurring_expense_amount_adjustments.sql).
   O valor atual é preservado neste mês; o reajuste passa a valer no primeiro dia
   do mês seguinte e também é usado nas estimativas do dashboard.
9. Para habilitar promoções e cupons, execute
   [`supabase/migrations/20261213130300_promotions.sql`](./supabase/migrations/20261213130300_promotions.sql).
   Ela cria o cadastro seguro de promoções, registra o desconto nas reservas e
   atualiza o cálculo do pagamento no servidor. O gerente pode limitar cada cupom
   por dias, por quantidade de usos ou pelos dois critérios.
10. Para criar um gerente de demonstração, abra **Authentication → Users → Add user**
   e cadastre o e-mail `teste@manager.barcos-guara.invalid` com uma senha temporária
   de pelo menos 12 caracteres. Depois execute
   [`supabase/seed-renanzinho.sql`](./supabase/seed-renanzinho.sql) no SQL Editor.
   O script cadastra o cliente Renanzinho, uma empresa, um barco, horários diários
   fictícios e vincula o gerente ao cliente. A rota e o preço são apenas para teste;
   substitua-os antes de aceitar reservas reais.
11. Copie `.env.example` para `.env` e preencha:
   - `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` com a URL e a chave pública
     (anon/publishable) do projeto. Esses dois valores são usados pelo front-end.
   - `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` somente para compressão local
     de imagens. A service role é secreta: nunca
     use o prefixo `VITE_`, não a publique e remova-a do `.env` quando terminar
     esse script.

## Compressão de imagens de viagem

Novas imagens originais podem ter até 20 MB. Antes do upload, são convertidas
para WebP e redimensionadas/comprimidas até no máximo 500 KB. GIFs animados
viram uma imagem estática; a transparência é preservada. URLs novas são únicas
e ficam em cache por dez anos, então a imagem só muda quando o gerente envia
outra.

Para otimizar as imagens referenciadas nos cadastros existentes, configure
`SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` no `.env` e primeiro execute a
prévia:

```sh
npm run images:compress-existing:preview
```

Após conferir o resumo, aplique a compressão:

```sh
npm run images:compress-existing
```

O script envia e verifica as novas imagens, atualiza os cadastros e só então
remove os arquivos antigos. Se falhar antes da verificação, as imagens
originais são mantidas.

## Rodar localmente

```sh
npm install
npm run dev
```

Abra o endereço mostrado pelo Vite. O front-end usa Supabase diretamente, sem
servidor de API próprio.

## Publicar o front-end

Publique o projeto em um host estático compatível com Vite (por exemplo,
Vercel ou Netlify), usando `npm run build` como comando de build e `dist` como
diretório de publicação. Configure no painel do host somente
`VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`. Nunca configure a service role
como variável do front-end.

Antes de liberar o site, configure no Supabase Auth a URL do site publicado e
as URLs de redirecionamento. Revise as políticas da migração e teste os logins
de cada gerente, as leituras públicas e a criação de reservas.

## Contas de passageiros e login Google

Passageiros usam **Minhas passagens** para criar uma conta com e-mail e senha,
entrar com Google ou solicitar recuperação de senha. Passagens existentes são
visíveis somente depois que o usuário confirma o mesmo e-mail informado na
reserva; a política RLS valida a confirmação diretamente no Supabase Auth.

Para habilitar Google:

1. Configure um cliente OAuth Web no Google Cloud Console, com a origem local
   `http://localhost:5173` e a origem do site publicado.
2. No Supabase, abra **Authentication → Sign In / Providers → Google**, habilite
   Google e preencha o Client ID e o Client Secret fornecidos pelo Google.
3. No Google Cloud Console, configure como URI de redirecionamento autorizado
   o callback exibido na página do provedor Google do Supabase:
   `https://<project-ref>.supabase.co/auth/v1/callback`.
4. Na configuração de URLs do Supabase Auth, inclua
   `http://localhost:5173/minhas-passagens`, `http://localhost:5173/login` e as
   rotas equivalentes do domínio publicado na lista de URLs de redirecionamento.
5. Para login Google de gerente, entre primeiro com a senha atual e vincule a
   conta em **Gerenciamento → Login com Google**. Habilite o vínculo manual de
   identidades no Supabase Auth, pois a conta Google pode usar um e-mail
   diferente do identificador técnico do gerente.

O projeto oferece login com Google e e-mail/senha. Login direto por passkey
(digital/rosto/PIN do dispositivo) ainda não está integrado; o Supabase Auth
configurado aqui não fornece esse fluxo nativamente. O gerenciador de senhas do
navegador ou sistema pode oferecer biometria para preencher uma senha salva,
mas isso não é uma passkey do site.

## E-mails de autenticação

Os e-mails de confirmação, convite, recuperação de senha, link de acesso,
alteração de e-mail e verificação de identidade usam templates em português com
a identidade visual do Táxi Náutico. Para regenerar os arquivos HTML configurados
no Supabase local e seus acompanhamentos em texto simples, execute:

```sh
npm run emails:generate
```

Os arquivos ficam em `supabase/templates/auth/`; o `supabase/config.toml` aponta
para os HTML. Para conferir os envios sem usar clientes reais, execute o Supabase
localmente e veja as mensagens no painel local de captura de e-mails.

Essa configuração local não altera os templates do projeto hospedado. Para
atualizar os e-mails enviados pelo site de teste ou produção, configure o assunto
e cole o HTML correspondente em **Supabase → Authentication → Email Templates**
para cada tipo de mensagem. Os templates em texto simples são gerados para
referência, mas os templates nativos do Supabase configuram apenas o conteúdo
HTML; não habilitamos um hook ou provedor de envio alternativo.

O repositório não contém um remetente de e-mails transacionais para viagens,
pagamentos ou notificações administrativas. Criar esses envios exigiria novos
gatilhos e lógica de entrega, fora do escopo de apenas reformular os e-mails
existentes.

## Pagamentos via Pix e cartão com Mercado Pago

O cliente pode pagar por Pix ou cartão (crédito ou débito) no Checkout Pro
hospedado pelo Mercado Pago, conforme os meios habilitados para a conta. O site
não recebe nem armazena dados do cartão. O total é
calculado no banco pelo preço por passageiro e pelo desconto de um cupom válido.
Cupons que cobrem o total criam uma reserva sem cobrança. As reservas pagas só
são confirmadas após a aprovação verificada pelo Mercado Pago. O código não processa pagamentos até
que as migrações e funções abaixo sejam implantadas e as contas conectadas.

1. A migração
   [`supabase/migrations/20261104000000_mercadopago_pix.sql`](./supabase/migrations/20261104000000_mercadopago_pix.sql)
   e a migração
   [`supabase/migrations/20261107000000_mercadopago_credit_card.sql`](./supabase/migrations/20261107000000_mercadopago_credit_card.sql)
   e a migração de promoções
   [`supabase/migrations/20261213130300_promotions.sql`](./supabase/migrations/20261213130300_promotions.sql)
   devem estar aplicadas ao projeto Supabase (veja a sequência acima). Se usar
   Supabase CLI, vincule o projeto e execute `supabase db push`; caso contrário,
   execute as migrações em ordem no SQL Editor depois do esquema inicial.
2. Crie uma aplicação na conta de desenvolvedor do Mercado Pago. Cadastre como
   URL de redirecionamento OAuth exatamente
   `https://<project-ref>.supabase.co/functions/v1/mercadopago-oauth-callback`.
   Configure notificações de pagamento para
   `https://<project-ref>.supabase.co/functions/v1/mercadopago-webhook` e use
   a chave secreta de assinatura de webhook fornecida pelo Mercado Pago.
3. Configure como **secrets das Edge Functions** no painel Supabase (ou com
   `supabase secrets set`) os valores `MP_CLIENT_ID`, `MP_CLIENT_SECRET`,
   `MP_REDIRECT_URI` (a URL OAuth acima), `MP_WEBHOOK_SECRET` e `APP_BASE_URL`
   (a origem pública exata do site, sem caminho), usado no retorno do OAuth.
   O Checkout Pro de cartão define os retornos com base na origem da requisição
   e aceita somente `https://taxi-nautico-teste.web.app` e
   `https://taxinautico.com.br`; qualquer outra origem é recusada antes da
   criação da reserva pendente. As funções aceitam chamadas CORS de qualquer
   origem; os endpoints validam os dados e tokens recebidos e não dependem de
   cookies do navegador. As funções também usam as variáveis padrão
   `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` do ambiente Supabase.
   Não coloque credenciais privadas em variáveis `VITE_` nem as envie pelo chat.
4. Implante as funções `mercadopago-oauth-start`,
   `mercadopago-oauth-callback`, `mercadopago-account-status`,
   `create-pix-payment`, `pix-payment-status`, `resume-pix-payment` e
   `mercadopago-webhook`.
   A versão de `create-pix-payment` deste repositório valida o cupom e recebe
   do banco o total final; publique-a junto com a migração de promoções.
   Mantenha `verify_jwt = false` conforme `supabase/config.toml`; as funções
   validam a conta conectada, o estado OAuth, os dados da reserva ou o token de
   checkout conforme o endpoint.
5. Cada gerente deve entrar no gerenciamento do seu cliente e escolher
   **Conectar Mercado Pago**. A autorização OAuth vincula a conta recebedora
   somente àquele cliente. Use credenciais e contas de teste antes de aceitar
   pagamentos reais. Teste o retorno do Checkout Pro, a aprovação e a expiração
   do pagamento, além da confirmação da reserva pelo webhook.

### Diagnóstico de erros de configuração

- Se aparecer `column bookings.payment_status does not exist`, aplique a
  migração `20261104000000_mercadopago_pix.sql` ao mesmo projeto Supabase usado
  por `VITE_SUPABASE_URL`. Sem a CLI, execute o arquivo inteiro no SQL Editor,
  depois das migrações anteriores.
- Se a conta não puder ser verificada ou a reserva falhar com
  `Não foi possível acessar a função`, confirme que a função correspondente
  (`mercadopago-account-status`, `mercadopago-oauth-start` ou
  `create-pix-payment`) está implantada no mesmo projeto informado por
  `VITE_SUPABASE_URL`, com a configuração CORS deste repositório e
  `verify_jwt = false`. `APP_BASE_URL` deve apontar para o site público para
  que o retorno do OAuth funcione. Os retornos de cartão usam a allowlist acima.
  Verifique também os logs das Edge Functions no painel Supabase; erros de
  secrets ou de autenticação aparecem ali.

## Dados do dashboard

Os indicadores do dashboard são calculados com reservas e gastos do Supabase,
limitados à empresa do gerente autenticado. Receitas usam a data de confirmação
do pagamento; registros sem essa data não são atribuídos a um período. Gastos
recorrentes são estimados em cada mês com o valor efetivo naquela data. O dashboard
também mostra as viagens pagas cuja saída ainda não aconteceu.
Para preencher a data automaticamente nos próximos pagamentos, aplique a migration
`supabase/migrations/20261213050000_capture_booking_payment_confirmation.sql`.
Cada pagamento Pix pendente expira em até 5 minutos; pagamentos com cartão
mantêm o prazo de 15 minutos. Se não houver aprovação até o vencimento, a
reserva expira e a vaga volta a ficar disponível.

## Painel administrativo MASTER

O MASTER usa o login administrativo em `/login` e o mesmo Supabase do restante
do sistema. Não existe cadastro público MASTER. O backend valida a identidade
contra o secret `MASTER_ADMIN_EMAIL`, exige e-mail confirmado e executa as
consultas globais somente na Edge Function `master-admin`; a chave service role
nunca deve ser exposta ao navegador.

Antes de habilitar o painel:

1. Confirme que o usuário MASTER foi criado e teve o e-mail confirmado em
   **Supabase → Authentication → Users**. Configure o e-mail autorizado como
   secret da Edge Function; não o inclua em variáveis `VITE_`:

   ```sh
   supabase secrets set MASTER_ADMIN_EMAIL=admin@example.com
   supabase secrets set MASTER_ADMIN_REQUIRE_MFA=true
   ```

   Substitua o exemplo pelo endereço aprovado. Para exigir MFA, habilite TOTP
   na conta MASTER e mantenha `MASTER_ADMIN_REQUIRE_MFA=true`. O primeiro acesso
   solicitará a configuração/verificação do autenticador.
2. Aplique
   [`supabase/migrations/20261214120000_master_admin.sql`](./supabase/migrations/20261214120000_master_admin.sql)
   ao mesmo projeto Supabase usado pelo site. A migração cria o registro de
   auditoria e políticas/guardas para impedir operações nas empresas suspensas.
3. Implante a função:

   ```sh
   supabase functions deploy master-admin
   ```

   A função usa `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` do ambiente
   Supabase. Ela valida o bearer token com Auth em cada chamada; mantenha
   `verify_jwt = false` conforme `supabase/config.toml`.
4. Para login Google, habilite Google em **Authentication → Sign In / Providers**,
   configure as credenciais OAuth e permita `/login` na lista de URLs de
   redirecionamento do Supabase. O e-mail Google precisa corresponder à conta
   autorizada; o login por senha continua disponível.

O painel lê `clients`, `companies`, `manager_profiles`, `bookings`,
`booking_cancellations`, `manager_trip_cancellations`, `expenses` e usuários do
Supabase Auth. O responsável de uma nova empresa recebe um convite de e-mail
do Supabase; nenhuma senha é criada ou armazenada pelo MASTER. A data de
cadastro da empresa é aproximada pela criação da conta responsável, pois o
schema atual de `companies` não possui `created_at`.

O schema registra reservas e saídas relacionadas, não um ciclo operacional com
status de viagem ou motorista. Por isso, o painel informa saídas com reservas e
cancelamentos registrados, mas não inventa viagens “em andamento” ou motoristas.
O lucro só é apresentado quando existem despesas e os dados de taxas de
pagamento necessários; faturamento bruto e reembolsos são mostrados
separadamente. Suspender uma empresa também restringe acesso e novas operações
no banco; o fluxo de cancelamento de reservas continua disponível.
