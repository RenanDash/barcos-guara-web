# Plano: login com Apple e consulta de passagens

**Criado em:** 13/12/2026  
**Status:** planejamento; nenhuma implementação iniciada.

## Objetivo e escopo

Adicionar **Entrar com a Apple** aos dois fluxos existentes:

1. No formulário de reserva, para autenticar e preencher o e-mail do passageiro, preservando a viagem escolhida durante o redirecionamento.
2. Em **Minhas passagens**, para autenticar e consultar as reservas vinculadas à conta.

Este plano considera o site atual aberto no Safari do iPhone ou em outro navegador. Não inclui aplicativo iOS nativo nem integração com Apple Wallet.

## Viabilidade

**Viável com porte moderado.** O site já usa OAuth do Supabase com Google nesses dois fluxos. O Supabase oferece provedor Apple para web, então a implementação pode seguir o padrão existente.

Arquivos relevantes:

- [`src/data/customerAuth.js`](../src/data/customerAuth.js): autenticação do passageiro e leitura de reservas.
- [`src/pages/ClientPage.jsx`](../src/pages/ClientPage.jsx): autenticação iniciada durante a reserva e restauração da viagem após o retorno.
- [`src/pages/CustomerPortalPage.jsx`](../src/pages/CustomerPortalPage.jsx): login e visualização de passagens.
- [`supabase/migrations/20261106000000_customer_portal.sql`](../supabase/migrations/20261106000000_customer_portal.sql): política que limita a leitura às reservas do e-mail confirmado.
- [`README.md`](../README.md): configuração atual do login Google.

## Etapas

### 1. Preparar o provedor Apple

- Confirmar acesso a uma conta Apple Developer.
- Configurar o identificador e os dados de autenticação web exigidos pela Apple para o domínio publicado.
- Habilitar o provedor Apple no painel Supabase.
- Cadastrar os domínios e URLs de retorno de teste e produção na Apple e no Supabase.
- Guardar as credenciais privadas somente nos painéis apropriados; não incluí-las no código, no `.env` do front-end ou no repositório.
- Registrar a renovação periódica da chave OAuth Apple: a documentação do Supabase indica rotação a cada seis meses para esse fluxo web.

### 2. Integrar os dois pontos de entrada

- Adicionar a chamada de autenticação Apple junto às funções existentes em `customerAuth.js`.
- Exibir **Entrar com Apple** no formulário de reserva e em **Minhas passagens**.
- Preservar a viagem e o cliente selecionados ao retornar da autenticação.
- Exibir a identidade autenticada e continuar exigindo um e-mail válido para concluir a reserva.
- Manter o e-mail digitado manualmente como alternativa quando o login for cancelado, falhar ou não fornecer um e-mail utilizável.
- Evitar que a implementação fique dependente de estado ou textos exclusivos do Google quando a lógica servir para ambos os provedores.

### 3. Resolver associação com reservas anteriores

A política atual autoriza a leitura quando o e-mail confirmado da conta corresponde ao e-mail registrado na reserva. Esse controle deve permanecer.

O passageiro pode usar **Ocultar Meu E-mail** ou uma conta Apple cujo endereço seja diferente do usado na compra. Nesse caso, o login Apple pode funcionar, mas as reservas antigas não serão encontradas pelo e-mail Apple.

Antes de implementar, definir uma forma segura de associar a conta Apple ao e-mail da compra, por exemplo, comprovar acesso ao e-mail usado na reserva e então vincular os endereços. Não liberar reservas apenas por nome, nem enfraquecer a política de acesso. Reservas feitas depois da autenticação devem usar consistentemente o e-mail associado à identidade do passageiro.

### 4. Testar e publicar

Testar primeiro em ambiente de teste, incluindo:

- Login Apple na reserva e retorno à viagem correta.
- Login Apple em **Minhas passagens** e carregamento das reservas permitidas.
- Primeiro login, logins posteriores, cancelamento e falhas de configuração.
- Cenário com endereço Apple privado e cenário em que o e-mail Apple difere do e-mail da compra.
- Confirmação de que outra conta não consegue consultar as reservas.
- Fluxo manual com e-mail continua disponível.
- Verificação no Safari do iPhone e em navegador desktop.

Depois dos testes, publicar a aplicação e validar os redirecionamentos no domínio de produção.

## Critérios para considerar pronto

- O provedor Apple está habilitado e redireciona corretamente nos domínios de teste e produção.
- O passageiro consegue usar Apple tanto ao reservar quanto em **Minhas passagens**.
- A viagem selecionada é preservada após a autenticação.
- As reservas só aparecem para uma identidade com e-mail confirmado e autorizado.
- Existe tratamento definido e testado para o e-mail Apple diferente do e-mail da compra.
- O login Google e o acesso por e-mail/senha continuam funcionando.

## Dependências e riscos

- **Dependência externa:** acesso à conta Apple Developer e ao painel Supabase para cadastrar e manter as credenciais.
- **Risco principal:** divergência entre o e-mail Apple (inclusive endereço privado) e o e-mail já armazenado nas reservas.
- **Manutenção:** renovar a chave OAuth conforme a periodicidade indicada pela documentação do Supabase.
- O teste ponta a ponta depende da configuração real do provedor; o código sozinho não habilita o login.

## Referências

- [Supabase: Sign in with Apple](https://supabase.com/docs/guides/auth/social-login/auth-apple)
- [Apple: configurar Sign in with Apple para uma página web](https://developer.apple.com/documentation/signinwithapple/configuring-your-webpage-for-sign-in-with-apple)
