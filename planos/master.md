Quero implementar no meu projeto atual https://taxi-nautico-teste.web.app um sistema completo de LOGIN ADMINISTRATIVO MASTER (SUPER ADMIN).

IMPORTANTE: Não quero criar outro site independente. Quero integrar esse painel ao sistema atual, utilizando o mesmo banco de dados, autenticação e estrutura já existentes.

O objetivo é que eu, como proprietário e administrador principal da plataforma Táxi Náutico, tenha acesso total a tudo que acontece dentro do sistema.

1. LOGIN MASTER

Criar uma página de login exclusiva para o administrador principal.

Características:

Login com e-mail e senha.
Interface moderna, elegante e profissional.
Recuperação de senha.
Autenticação segura.
Proteção contra tentativas excessivas de login.
Autenticação em dois fatores, se disponível.
Sessão protegida.
Botão de sair da conta.

O acesso MASTER deve ser exclusivo e não pode ser criado por meio do cadastro público.

Somente uma conta autorizada previamente como SUPER ADMIN poderá acessar essa área.

2. PAINEL PRINCIPAL MASTER

Após realizar o login, abrir um dashboard administrativo completo.

Exibir os indicadores gerais da plataforma:

Total de empresas cadastradas.
Empresas ativas.
Empresas suspensas.
Total de usuários cadastrados.
Usuários ativos.
Total de viagens realizadas.
Viagens em andamento.
Viagens concluídas.
Viagens canceladas.
Faturamento total da plataforma.
Volume financeiro movimentado.
Receita de cada empresa, quando disponível.
Crescimento de cadastros.
Crescimento de viagens.

Criar gráficos com filtros por dia, semana, mês e ano.

3. GERENCIAMENTO DE EMPRESAS

Criar uma área onde eu possa visualizar e administrar todas as empresas cadastradas.

Permitir:

Criar novas contas de empresas.
Cadastrar nome da empresa.
Cadastrar responsável.
Cadastrar e-mail.
Cadastrar telefone.
Cadastrar CNPJ, quando aplicável.
Definir senha inicial por meio de um fluxo seguro de convite ou recuperação.
Editar informações da empresa.
Ativar e desativar empresas.
Suspender contas.
Visualizar histórico de atividades.
Consultar quantidade de usuários vinculados.
Consultar quantidade de viagens realizadas.
Consultar desempenho financeiro.
Visualizar data de cadastro.

Ao clicar em uma empresa, abrir uma página individual com todas as informações e indicadores daquela empresa.

4. GERENCIAMENTO DE USUÁRIOS

Quero conseguir pesquisar e localizar qualquer usuário cadastrado na plataforma.

Criar uma tabela com:

Nome completo.
E-mail.
Telefone.
Data de cadastro.
Tipo de usuário.
Empresa vinculada, se houver.
Quantidade de viagens.
Última atividade.
Status da conta.

Adicionar:

Busca por nome.
Busca por e-mail.
Busca por telefone.
Filtro por empresa.
Filtro por data de cadastro.
Filtro por status.

Ao abrir um usuário, mostrar seu perfil completo, histórico de viagens e informações disponíveis.

5. GERENCIAMENTO DE VIAGENS

Quero ter acesso a todas as viagens realizadas dentro da plataforma.

Criar uma área com:

Código ou ID da viagem.
Passageiro.
Empresa responsável.
Motorista ou operador, quando aplicável.
Origem.
Destino.
Data.
Horário.
Valor da viagem.
Forma de pagamento.
Status.

Permitir pesquisar viagens por:

Nome do usuário.
Empresa.
ID da viagem.
Data.
Origem e destino.
Status.

Ao clicar em uma viagem, abrir todos os detalhes disponíveis, incluindo histórico de alterações e cancelamentos.

6. VISUALIZAÇÃO INDIVIDUAL DAS EMPRESAS

Cada empresa deve possuir uma página administrativa própria.

Nela quero visualizar:

Dados cadastrais.
Responsáveis.
Usuários vinculados.
Quantidade de viagens.
Viagens concluídas.
Viagens canceladas.
Faturamento.
Desempenho mensal.
Histórico de atividades.

Quero conseguir analisar e comparar o desempenho das empresas.

7. CONTROLE ADMINISTRATIVO

Criar ferramentas para:

Criar empresas.
Editar empresas.
Suspender empresas.
Reativar empresas.
Consultar usuários.
Consultar viagens.
Consultar relatórios.
Visualizar registros de atividades.
Exportar dados em CSV e PDF.

Qualquer alteração administrativa importante deve ficar registrada em um histórico de auditoria.

8. MENU LATERAL MASTER

Criar uma sidebar moderna com as seguintes opções:

Visão geral.
Empresas.
Usuários.
Viagens.
Financeiro.
Cancelamentos.
Relatórios.
Auditoria e atividades.
Configurações.
Sair.
9. SEGURANÇA E PERMISSÕES

Essa parte é extremamente importante.

Criar um nível de acesso SUPER ADMIN.
O SUPER ADMIN pode visualizar todas as empresas, usuários e viagens.
Usuários comuns não podem acessar o painel MASTER.
Empresas só podem visualizar seus próprios dados e os dados autorizados.
Não permitir que uma empresa acesse informações de outra.
Validar permissões no backend, não apenas esconder botões na interface.
Não permitir que alguém se torne administrador alterando dados no navegador.
Não armazenar senhas em texto puro.
Proteger consultas e operações administrativas.
Registrar ações administrativas importantes.
Implementar autenticação e autorização seguras.

O acesso MASTER deve ser concedido somente por uma configuração segura no backend.

10. DESIGN

Quero uma interface com aparência de plataforma SaaS profissional.

Referências de estilo:

Dashboard administrativo premium.
Sidebar escura ou clara e minimalista.
Cards financeiros organizados.
Tabelas modernas.
Gráficos interativos.
Busca rápida.
Filtros avançados.
Ícones discretos.
Layout responsivo.

Priorizar uma interface limpa, sem excesso de informações.

11. INTEGRAÇÃO COM O PROJETO EXISTENTE

Antes de começar a programar:

Analise toda a estrutura atual do projeto.
Identifique o sistema de autenticação utilizado.
Identifique o banco de dados existente.
Identifique como as empresas são cadastradas.
Identifique como os usuários são cadastrados.
Identifique como as viagens são armazenadas.
Entenda os relacionamentos entre empresas, usuários e viagens.

Não crie tabelas ou coleções duplicadas se já existirem estruturas equivalentes.

Não remova funcionalidades existentes.

Não altere o funcionamento das áreas de usuários e empresas.

Reutilize a estrutura atual sempre que possível.

12. RESULTADO FINAL

Quero ter controle administrativo completo sobre a plataforma Táxi Náutico.

Quando eu entrar com meu login MASTER, quero conseguir:

Criar uma empresa.
Ver todas as empresas cadastradas.
Analisar individualmente cada empresa.
Buscar qualquer usuário.
Consultar todas as viagens.
Analisar faturamento e cancelamentos.
Acompanhar o crescimento da plataforma.
Ter uma visão geral de toda a operação.

Implemente as funcionalidades reais, conectadas ao banco de dados existente.

Não quero somente um protótipo visual com números fictícios.

Antes de finalizar, teste as permissões, o login, a criação de empresas, as pesquisas e a integração com os dados existentes.

Adicione ao painel MASTER do Táxi Náutico uma seção completa chamada COMPARATIVO DE EMPRESAS.

O objetivo é permitir que eu, como SUPER ADMIN, consiga comparar todas as empresas cadastradas na plataforma e analisar individualmente o desempenho de cada uma.

1. Ranking de empresas

Criar um ranking automático com as empresas ordenadas por:

Maior faturamento.
Maior lucro, quando os dados permitirem calcular.
Maior quantidade de viagens.
Maior quantidade de clientes.
Maior ticket médio.
Menor taxa de cancelamento.
Maior crescimento no período.

Exibir a posição de cada empresa no ranking.

2. Comparação lado a lado

Criar uma ferramenta para selecionar duas, três ou mais empresas e comparar seus resultados.

Exibir uma tabela com:

Indicador	Empresa A	Empresa B
Faturamento	R$	R$
Lucro	R$	R$
Total de viagens	—	—
Viagens concluídas	—	—
Cancelamentos	—	—
Clientes cadastrados	—	—
Ticket médio	R$	R$
Taxa de cancelamento	%	%
Crescimento	%	%

Destacar visualmente qual empresa apresenta o melhor resultado em cada indicador.

3. Gráficos comparativos

Criar gráficos interativos para comparar:

Faturamento mensal por empresa.
Quantidade de viagens por empresa.
Crescimento de cada empresa.
Cancelamentos por empresa.
Lucro por empresa.
Evolução do desempenho ao longo do tempo.

Utilizar cores diferentes para identificar cada empresa.

4. Filtros

Permitir filtrar os comparativos por:

Hoje.
Últimos 7 dias.
Últimos 30 dias.
Este mês.
Mês anterior.
Últimos 6 meses.
Este ano.
Período personalizado.

Também permitir selecionar empresas específicas e visualizar todas simultaneamente.

5. Análise individual

Ao clicar em uma empresa no ranking, abrir uma análise detalhada contendo:

Histórico de faturamento.
Histórico de viagens.
Quantidade de clientes.
Taxa de cancelamento.
Evolução mensal.
Comparação com a média das demais empresas.
Posição no ranking geral.
6. Indicadores inteligentes

Criar indicadores automáticos que identifiquem:

Empresa com maior faturamento.
Empresa com maior volume de viagens.
Empresa com maior crescimento.
Empresa com mais cancelamentos.
Empresa com melhor taxa de conclusão.
Empresa com melhor ticket médio.

Criar também alertas para empresas que apresentem queda significativa no desempenho.

7. Exportação

Permitir exportar os comparativos em PDF e CSV, incluindo gráficos, tabelas e indicadores.

8. Regras importantes
Todos os dados devem vir do banco de dados real.
Não utilizar números fictícios.
Comparar empresas considerando o mesmo período.
Não misturar faturamento com lucro.
Não contabilizar viagens canceladas como viagens concluídas.
Considerar reembolsos nos indicadores financeiros.
Não exibir dados de empresas sem informações disponíveis como se fossem zero.
Garantir que somente o SUPER ADMIN tenha acesso ao comparativo global.
9. Resultado esperado

Quero uma ferramenta administrativa profissional que me permita entender rapidamente qual empresa está tendo o melhor desempenho, qual está crescendo, qual está faturando mais e qual precisa melhorar.

Quero conseguir selecionar empresas, comparar seus resultados e tomar decisões estratégicas sobre a plataforma Táxi Náutico.

Integrar essa funcionalidade ao painel MASTER existente, sem duplicar dados ou alterar o funcionamento das empresas.