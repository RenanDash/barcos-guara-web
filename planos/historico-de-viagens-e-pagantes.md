# Plano: histórico de viagens e passageiros pagantes

**Criado em:** 13/12/2026  
**Status:** implementação concluída; migração aplicada ao projeto Supabase `TaxiNautico` em 13/12/2026.

## Objetivo

No atalho **Viagens** do gerenciamento, permitir que o gerente consulte datas anteriores e futuras, abra uma data para ver as viagens registradas nela e abra uma viagem para consultar os lugares ocupados por passagens pagas em uma grade.

## Critérios definidos

- Considerar pagantes somente as reservas com `payment_status = 'paid'`.
- Não tratar `not_required` como pagamento confirmado; esse status significa que não houve cobrança online.
- Exibir o nome de quem fez a compra e a quantidade de passagens daquela reserva.
- Permitir ao gerente confirmar manualmente uma passagem como paga em um lugar livre. Nome e tipo de pagamento são opcionais.
- Opções de tipo de pagamento: Pix, Crédito, Débito, Dinheiro e Outros.
- Adicionar uma busca por nome do comprador que encontre as passagens em todas as datas e viagens do cliente, sem depender da data selecionada.
- No Dashboard, apresentar por tipo de pagamento tanto o total arrecadado quanto a quantidade de passagens. O período será filtrado pela data da viagem (`travel_date`).
- Não exibir como pagantes reservas pendentes, recusadas, expiradas ou estornadas.

## O que existe hoje

- O atalho **Viagens** abre o diálogo **Reservas por viagem**, que mostra uma lista plana agrupada por data e viagem.
- A página de gerenciamento carrega as reservas do cliente atual usando `getBookings(client.slug)`.
- Cada reserva armazena data, viagem, nome do comprador, quantidade de passagens e status do pagamento. A tela atual também mostra telefone e observação.
- A tabela tem estados de pagamento como `paid`, `not_required`, `pending`, `failed`, `expired`, `refunded` e `refund_pending`.
- O gerente pode ler reservas apenas do cliente ao qual está vinculado, por política de banco.
- O Dashboard já tem filtros de data inicial/final, mas seus indicadores atuais vêm de dados fictícios em `demoReports.json`, não das reservas reais.

Arquivos relevantes:

- [`src/pages/ManagementPage.jsx`](../src/pages/ManagementPage.jsx): atalho, carregamento, agrupamento e diálogo atuais.
- [`src/data/bookingStorage.js`](../src/data/bookingStorage.js): consulta das reservas do cliente.
- [`src/pages/DashboardPage.jsx`](../src/pages/DashboardPage.jsx): filtros de período e gráficos atuais.
- [`src/data/demoReports.json`](../src/data/demoReports.json): dados demonstrativos usados no Dashboard atual.
- [`supabase/migrations/20261028000000_initial_schema.sql`](../supabase/migrations/20261028000000_initial_schema.sql): estrutura das reservas e política de leitura do gerente.
- [`supabase/migrations/20261104000000_mercadopago_pix.sql`](../supabase/migrations/20261104000000_mercadopago_pix.sql): estados de pagamento.

## Fluxo proposto

1. Ao abrir **Viagens**, exibir um navegador de datas sem exigir que já existam pagamentos confirmados:
   - Datas futuras com viagens do cadastro, mesmo sem reservas pagas, em ordem da mais próxima para a mais distante.
   - Datas anteriores com viagens/reservas registradas, independentemente do status de pagamento, em ordem da mais recente para a mais antiga.
   - Um seletor que permita procurar datas passadas. Uma data sem histórico de viagem mostra estado vazio, pois o sistema não mantém um calendário histórico de viagens realizadas.
2. Ao selecionar uma data, mostrar as viagens registradas ou programadas para aquele dia, mesmo quando nenhuma tenha pagamento `paid`.
3. No topo do diálogo **Viagens**, perto do seletor de data, incluir **Pesquisar por nome**. A busca é global para o cliente atual e ignora a data selecionada.
   - Aceitar correspondência parcial sem diferenciar maiúsculas/minúsculas.
   - Mostrar todas as reservas/passagens encontradas, agrupadas por viagem/data e com o status de cada uma, inclusive quando não estão pagas.
   - Exibir data, rota, horário, assentos/passagens e tipo de pagamento quando disponível.
4. Ao abrir uma viagem, mostrar uma grade com um card para cada lugar da embarcação:
   - Colocar os cards dentro de uma `div` com silhueta de barco: proa pontuda no topo e base inferior reta.
   - Distribuir os lugares em fileiras centralizadas, estreitas perto da ponta e mais largas em direção à base.
   - Repetir o nome do comprador em tantos cards quanto a quantidade de passagens pagas daquela reserva.
   - Mostrar lugares sem ocupação como livres e permitir ao gerente selecionar um.
   - Identificar lugares em reservas pendentes ou sem cobrança online como indisponíveis, sem apresentá-los como pagamento confirmado.
   - Exibir um resumo de lugares ocupados e capacidade total.
5. Ao clicar em um card livre, abrir o diálogo de confirmação manual de pagamento. O gerente pode preencher nome e tipo de pagamento, mas ambos são opcionais.
6. Ao confirmar, registrar uma passagem paga de um lugar para aquela viagem e atualizar a grade. Se o nome não for informado, identificar o card como pago sem nome; se o tipo não for informado, deixar o método sem preenchimento.
7. No Dashboard, adicionar o gráfico **Pagamentos por tipo** e reutilizar os campos de data inicial/final existentes:
   - Somar o valor pago e a quantidade de passagens por método.
   - Incluir somente reservas `paid` e filtrar pela data da viagem.
   - Definir limites e valores iniciais do período a partir das reservas reais, não das datas do relatório demonstrativo.
   - Exibir método ausente como **Não informado**.
   - Identificar claramente essa seção como dado real; não misturar os valores com os indicadores fictícios que já existem.
8. Manter o X no cabeçalho dos diálogos e as ações principais no rodapé; não adicionar botões Cancelar/Voltar apenas para dispensá-los.

### Wireframe da viagem aberta

```text
Viagens / 21 dez 2026
Volta da Ilha · 08h · Lancha Mar Azul
5 pagos · 1 reservado · 6 de 12 lugares indisponíveis

                         /\
                        /  \
                       / 01 \
                      /  Ana \
                     +--------+
                    /          \
                   /  02    03  \
                  /  Ana  Carlos \

                |                |
                | 04    05    06 |
                |Bruno Maria Res.|
                |                |
                | 07    08    09 |
                |Livre* Livre Liv|
                |                |
                | 10    11    12 |
                |Livre Livre Liv.|
                |                |
                +----------------+
```

O contorno representa a `div` em formato de barco, com a ponta no topo e o fundo reto. As fileiras centralizadas acompanham o casco; cada posição continua sendo um card individual. Neste exemplo, Ana comprou duas passagens, então o nome dela aparece em dois cards. O lugar “Reservado” está indisponível por outra reserva, mas não representa pagamento confirmado. O lugar “Livre*” foi selecionado e abre o diálogo abaixo.

### Wireframe de confirmação manual

```text
+--------------------------------------+
| X  Confirmar pagamento do lugar 07   |
|                                      |
| Nome (opcional)                      |
| [__________________________________] |
|                                      |
| Tipo de pagamento (opcional)         |
| [Selecionar: Pix, Crédito, Débito,   |
|  Dinheiro ou Outros              v]  |
|                                      |
|        [ Confirmar como pago ]       |
+--------------------------------------+
```

O X fecha sem salvar. Somente **Confirmar como pago** ocupa o lugar e registra a passagem.

## Dados e regras

- Usar a data da viagem e a identidade da viagem (`trip_id` e tipo, junto com a data) para agrupar reservas; não agrupar apenas pelo nome da rota, que pode se repetir.
- Filtrar estritamente por `payment_status = 'paid'` para montar a lista de pagantes e excluir estornos.
- Para cada reserva paga, gerar `passengers` cards com o nome de `customer_name`; não deduplicar nomes, pois reservas diferentes podem ter compradores com o mesmo nome.
- A busca por nome consulta todas as datas e viagens do `client_slug` atual, com correspondência parcial sem diferenciar caixa, e mostra o status para cada compra em vez de esconder as não pagas. Não retornar dados de outros clientes.
- O gráfico agrega `payment_amount` (valor) e `passengers` (passagens, não número de reservas) por tipo de pagamento, somente para `payment_status = 'paid'` e `travel_date` dentro do período selecionado no Dashboard.
- Os limites e valores iniciais do filtro usado pelo gráfico vêm do intervalo real de viagens; as datas de `demoReports.json` não podem limitar a consulta real.
- No gráfico, tipos ausentes aparecem em **Não informado**. O método online atualmente gravado como `credit_card` pode representar Crédito ou Débito; novas liquidações devem guardar o tipo efetivo informado pelo Mercado Pago, e registros antigos devem aparecer como **Cartão — tipo não identificado**, sem presumir a divisão.
- Se uma passagem manual paga não tiver valor registrado, incluí-la na quantidade de passagens, mas não inventar um valor arrecadado.
- Ordenar as reservas de forma determinística (por criação) e manter juntos os cards repetidos de cada compra.
- O número total de cards deve corresponder à capacidade da embarcação associada à viagem. A configuração atual tem capacidade, mas a reserva não armazena uma cópia histórica dela; como o gerente pode editar horários e barcos, planejar persistir a capacidade da viagem junto à reserva para que o histórico não mude retroativamente.
- Como o gerente seleciona um lugar específico, cada passagem precisa de uma ocupação persistida por viagem/data/lugar, com restrição única para impedir que duas reservas ocupem o mesmo lugar. Reservas online com várias passagens precisam gerar uma ocupação por passagem; a confirmação de pagamento deve manter essas ocupações, e falhas/expirações devem liberar as ocupações conforme as regras atuais de capacidade.
- Lugares de reservas `pending` ainda válidas e `not_required` devem permanecer indisponíveis para evitar venda duplicada, mesmo que não sejam exibidos como pagos. Reservas `failed`, `expired` ou `refunded` não aparecem como pagas nem ocupam lugar.
- A confirmação manual deve usar uma operação transacional no banco que valide a identidade do gerente, o cliente, a viagem e que o lugar continue livre. Não permitir que o navegador atualize diretamente o estado de pagamento.
- O diálogo manual cria uma passagem com `payment_status = 'paid'`, `passengers = 1`, nome opcional e método opcional, além de registrar que a confirmação foi manual e qual gerente a realizou.
- Como `customer_name` atualmente não aceita `NULL`, salvar nome ausente como texto vazio e apresentar um rótulo claro como “Pago · nome não informado”; não deixar o card parecer livre.
- O banco atualmente aceita `pix` e `credit_card` em `payment_method`. A migração precisa suportar Crédito, Débito, Dinheiro e Outros para confirmações manuais sem quebrar a validação de pagamentos online nem perder o subtipo Crédito/Débito retornado pelo provedor.
- Usar o preço confiável da viagem no valor contábil da passagem manual. Se não houver preço histórico, registrar o assento como pago sem inventar um valor e sinalizar que o total financeiro não foi informado.
- Para reservas antigas sem capacidade registrada, usar a capacidade atual somente quando a viagem ainda puder ser identificada com segurança. Se não for possível, mostrar os lugares ocupados e informar que a capacidade histórica não está disponível, sem inventar lugares vazios.
- Manter as consultas limitadas ao `client_slug` do gerente autenticado e confiar na política de banco existente; não ampliar acesso entre clientes.
- Buscar apenas os campos necessários para datas, viagens, nome do comprador e quantidade de passagens. Telefone, observações e outros dados pessoais não são necessários neste novo fluxo.
- Datas passadas serão inferidas a partir das reservas existentes. O sistema não mantém um registro separado de viagens efetivamente realizadas; portanto, não é possível listar uma saída sem nenhuma reserva registrada nem confirmar que a viagem realmente ocorreu. Se isso for necessário, será preciso planejar um cadastro de execução da viagem.

## Limitação sobre os nomes

A base guarda o nome do comprador (`customer_name`) e a quantidade (`passengers`), mas não os nomes individuais dos passageiros. Portanto, o mesmo nome do comprador será repetido por lugar comprado, conforme solicitado; isso não identifica cada viajante. Para exibir o nome de cada viajante, será necessário alterar o formulário de reserva e o modelo de dados, além de definir como tratar reservas antigas.

## Etapas de implementação

1. Reestruturar o diálogo **Viagens** como navegador de datas, viagens e grade de lugares, preservando o fechamento pelo X.
2. Criar ou adaptar consultas em `bookingStorage.js` para carregar resumos, detalhes e resultados de busca por nome com os campos mínimos e o escopo do cliente atual.
3. Persistir capacidade histórica e ocupação por lugar; adaptar a criação de reservas online para atribuir uma ocupação por passagem e atualizar/liberar lugares conforme o status do pagamento.
4. Criar uma operação transacional restrita ao gerente para registrar uma passagem manual como paga no lugar selecionado, com nome e método opcionais e auditoria do gerente.
5. Ampliar os métodos de pagamento aceitos para incluir Crédito, Débito, Dinheiro e Outros, preservando o fluxo atual do Mercado Pago e registrando o subtipo de cartão quando o provedor o informa.
6. Implementar a navegação por datas sem filtrar por pagamento, a busca global por nome, o agrupamento por viagem e os estados livre/ocupado/reservado.
7. Gerar um card por lugar e repetir o nome do comprador pelo número de passagens pagas.
8. Ligar o gráfico de pagamentos por tipo a reservas reais, aplicar o período existente por `travel_date`, e mostrar valor arrecadado e quantidade de passagens sem misturá-los aos dados demonstrativos.
9. Validar em ambiente de teste antes da publicação.

## Implementação entregue

- O diálogo **Viagens** permite escolher datas passadas e futuras, ver viagens programadas sem pagamentos e pesquisar reservas por nome em todas as datas.
- A viagem selecionada exibe os lugares em uma grade dentro de um casco de barco; pagamentos confirmados repetem o nome do comprador por passagem, enquanto reservas não pagas aparecem apenas como lugares indisponíveis.
- A confirmação manual usa a função transacional `record_manager_paid_seat`, valida o gerente e o lugar livre, e registra o gerente responsável. Nome e tipo de pagamento são opcionais.
- A migração [`20261213042312_trip_history_and_paid_seats.sql`](../supabase/migrations/20261213042312_trip_history_and_paid_seats.sql) adiciona capacidade histórica, ocupações únicas por lugar, classificação do pagamento e controle de acesso. Ela também reserva e libera lugares conforme os estados de pagamento e grava Crédito/Débito informados pelo Mercado Pago.
- O Dashboard inclui uma seção identificada como **Dados reais**, com valor recebido e quantidade de passagens por tipo, filtrados por `travel_date`; o período inicial é ajustado ao histórico pago encontrado.
- A capacidade antiga só é preenchida quando a viagem pode ser identificada no cadastro atual. Quando não há capacidade confiável, a tela não inventa lugares livres.

### Validação local e publicação

- `node --test`: 29 testes aprovados, incluindo casos de histórico passado/futuro, repetição de compradores, reservas pendentes, capacidade desconhecida e excesso de lugares.
- `npm run build`: concluído. O Vite emite um aviso de bundle JavaScript acima de 500 kB.
- A migração foi aplicada ao projeto `TaxiNautico` e consta no histórico do Supabase. Foi confirmado que `booking_seats` existe, tem chave estrangeira para `bookings`, RLS habilitado e quatro ocupações históricas.
- O PostgREST recebeu a notificação para recarregar o cache do schema. Atualize a página do gerenciamento para repetir a consulta; o fluxo visual ainda não foi exercitado com uma sessão de gerente.

## Testes de aceitação

- Datas futuras programadas e datas passadas com viagens registradas podem ser abertas mesmo sem reservas `paid`.
- Uma data passada com várias viagens mostra todos os grupos registrados e permite abrir cada um.
- Uma viagem passada mostra a grade e somente reservas com status `paid`.
- Uma viagem futura programada continua visível mesmo sem reservas pagas; reservas pendentes e `not_required` não são apresentadas como pagas.
- Uma compra de duas passagens gera dois cards consecutivos com o mesmo nome; compras distintas permanecem em cards distintos, mesmo quando os nomes coincidem.
- A `div` do casco tem ponta no topo e base reta, e contém todos os cards sem cortar nomes ou controles.
- O desenho se adapta a celular e desktop; os cards continuam identificáveis e acionáveis em cada tamanho.
- A capacidade conhecida determina o total de cards; lugares restantes aparecem como disponíveis.
- Clicar em um lugar livre abre o diálogo com nome e tipo de pagamento opcionais; o X fecha sem salvar e **Confirmar como pago** ocupa exatamente aquele lugar.
- A confirmação manual aceita Pix, Crédito, Débito, Dinheiro ou Outros, e também funciona quando nome e método ficam vazios.
- Com nome vazio, o card não volta a parecer livre; com método vazio, a passagem continua paga e o método fica sem informação.
- Os métodos manuais novos não alteram a validação de Pix e cartão confirmados pelo Mercado Pago.
- Uma tentativa concorrente de ocupar um lugar já tomado é rejeitada pelo banco e a grade é atualizada sem duplicar a ocupação.
- Um lugar pendente ainda válido ou reservado sem cobrança online não pode ser marcado manualmente como livre.
- Fechar o diálogo pelo X ou por Escape não grava a ocupação; a confirmação só ocorre pelo botão principal.
- Uma passagem manual é auditável como confirmação do gerente, sem aparentar ser uma confirmação do Mercado Pago.
- A busca por nome encontra correspondências parciais em viagens passadas e futuras mesmo quando outra data está selecionada, e mostra status e dados da passagem.
- A busca não mistura dados de outros clientes e apresenta estado vazio quando não há correspondências.
- O gráfico respeita o período por data da viagem e soma corretamente o valor pago e a quantidade de passagens por método.
- O período do gráfico pode incluir datas reais fora do intervalo dos dados demonstrativos.
- Reservas não pagas e estornadas ficam fora dos totais do gráfico; métodos ausentes e tipos antigos de cartão aparecem nas categorias de fallback definidas.
- O método real Crédito/Débito de novos pagamentos online é refletido no gráfico sem alterar validações do Mercado Pago.
- Se a quantidade paga exceder a capacidade registrada, nenhum comprador é omitido silenciosamente: mostrar aviso explícito para revisão do gerente.
- Para viagens antigas sem capacidade histórica confiável, não inventar o total de lugares.
- Datas antigas podem ser encontradas pelo seletor; listas de datas e viagens têm ordenação previsível.
- Datas ou viagens sem resultados mostram uma mensagem vazia, não uma lista incorreta.
- Um gerente não consegue consultar viagens ou compradores de outro cliente.
- O diálogo atual continua fechando pelo X e o gerenciamento existente segue funcionando.

## Dependências e riscos

- O histórico disponível depende das reservas ainda existentes no banco.
- Reservas sem cobrança online (`not_required`) ficam fora da lista de pagantes, conforme critério definido; isso não afirma se foram pagas por outro meio.
- Não há registro de execução da viagem nem nomes individuais dos passageiros.
- A grade editável requer migração para guardar capacidade histórica, ocupações por passagem e novos tipos de pagamento; registros antigos podem não ter assentos persistidos.
- Pagamentos confirmados manualmente são declarações do gerente, não uma confirmação do Mercado Pago; a origem e o gerente responsável precisam ficar auditáveis.
- O preço histórico deve ser confiável para que uma passagem marcada manualmente como paga seja contabilizada corretamente.
- Se não houver preço histórico, a confirmação do assento continua disponível, mas não deve atribuir um valor financeiro inventado.
- O Dashboard atual usa relatórios fictícios; a nova seção deve ser identificada como dado real e separada dos indicadores demonstrativos até que estes também sejam migrados para dados reais.
- Reservas antigas com método `credit_card` não permitem separar retrospectivamente Crédito de Débito; mostrar esse histórico como cartão sem subtipo identificado.
- Capturar todos os nomes de passageiros ou registrar viagens realizadas exigirá escopo adicional.
