# Plano: dashboard gerencial com dados reais

> Status: implementado no código local. A migration que registra a confirmação dos próximos pagamentos ainda precisa ser aplicada ao Supabase; pagamentos históricos sem data continuam identificados como não atribuíveis a um período.

## Objetivo

Transformar o dashboard em uma visão confiável para o gerente acompanhar dinheiro recebido, custos informados e operação. O painel deve mostrar claramente o período, a origem dos dados e qualquer limitação, sem completar lacunas com estimativas apresentadas como fatos.

## Diagnóstico do dashboard atual

- `src/pages/DashboardPage.jsx` mistura dados reais com `src/data/demoReports.json`.
- Faturamento diário, viagens concluídas, ocupação, reservas, receita por tipo de viagem, rotas e situação das reservas exibidos no dashboard são derivados do JSON demonstrativo. Os dias de exemplo são fixos em outubro de 2026 e não representam os dados atuais do banco. O JSON também contém tendências mensais e outros campos demonstrativos que não são atualmente usados como gráficos na tela.
- O resumo calcula o faturamento a partir desses valores fictícios e subtrai despesas reais do Supabase. Portanto, “Faturamento bruto” e “Lucro líquido estimado” podem combinar fontes incompatíveis.
- Há dados reais no painel: pagamentos por tipo consultam reservas pagas pela data da viagem; vendas mensais contam passageiros pagos e somam valores registrados, agrupados atualmente por `created_at`; gastos são carregados da tabela `expenses`. O rótulo global “DADOS FICTÍCIOS” não distingue essas seções reais.
- O gráfico de pagamentos usa `payment_type`, que distingue Pix, crédito, débito, dinheiro e outros. `payment_method` é o método do provedor de pagamento e não deve substituir essa classificação.
- Gastos recorrentes são projetados uma vez por mês a partir do lançamento. O banco não confirma que cada ocorrência foi efetivamente paga.
- A coluna `payment_confirmed_at` existe e é preenchida na confirmação manual, mas os caminhos de liquidação online encontrados nas migrations atualizam o status para pago sem preenchê-la. Não há, portanto, uma data de recebimento confiável para todas as reservas.
- Clientes sem entrada em `demoReports.json` recebem uma tela de dashboard indisponível, embora o gráfico real de vendas mensais ainda possa ser consultado.
- O `README.md` também identifica os indicadores do JSON como demonstrativos.

## Visão recomendada para o gerente

### Resumo no início da página

Exibir cartões para o período selecionado:

1. **Receita recebida**: soma de `payment_amount` das reservas pagas, usando a data de confirmação do pagamento.
2. **Despesas lançadas**: separar despesas pontuais de recorrências estimadas.
3. **Resultado operacional estimado**: receita recebida menos despesas informadas; não chamar de lucro líquido enquanto taxas, impostos e todos os custos não forem registrados.
4. **Passagens pagas**: somar passageiros, não contar reservas.
5. **Ticket médio recebido**: receita com valor registrado dividida pelas passagens correspondentes; não usar reservas sem valor no denominador.
6. **Próximas viagens**: quantidade de saídas próximas e lugares ocupados, quando houver capacidade histórica confiável.

Quando houver dados suficientes, comparar os cartões financeiros com o período imediatamente anterior. Mostrar variação em valor e percentual; não calcular percentual quando o período anterior for zero ou incompleto.

### Filtro de período

- Oferecer mês atual, mês anterior, últimos 30 dias e intervalo personalizado.
- Usar datas e fuso de São Paulo.
- Para indicadores financeiros, filtrar pela confirmação do pagamento.
- Para desempenho de viagens, filtrar pela data da viagem e indicar isso no título ou legenda. Não misturar as duas datas sem deixar explícito.

### Apresentação responsiva: celular primeiro

- Projetar primeiro para telas estreitas, considerando uso com uma mão e consultas rápidas durante a operação. O layout deve funcionar sem rolagem horizontal da página.
- Manter no dashboard o menu superior e o menu inferior usados no gerenciamento, preservando os destinos e a navegação existentes. Em telas pequenas, adaptar sua disposição sem ocultar nenhum dos menus e reservar espaço para que eles não cubram filtros, cartões, gráficos ou ações.
- No celular, priorizar no início: receita recebida, despesas e resultado estimado; organizar os demais cartões em duas colunas quando houver espaço e em uma coluna em telas muito estreitas. Evitar cartões altos com informação secundária.
- Deixar o período fácil de alterar: atalhos compactos para períodos comuns e campos de data que não ocupem a tela inteira. Manter sempre visível qual período está aplicado.
- Exibir gráficos em coluna única, com rótulos e valores legíveis sem depender de hover. Usar barras/listas ordenadas para recebimentos por tipo e categorias de despesas; limitar detalhes secundários sem esconder totais ou categorias relevantes.
- Mostrar próximas viagens como lista compacta, com horário, ocupação e pendências mais importantes. Não exigir abrir um gráfico para encontrar uma ação urgente.
- Garantir alvos de toque confortáveis, contraste, textos que não sejam cortados e estados de carregamento/erro que caibam em telas pequenas.
- Em desktop, expandir para uma grade de cartões de resumo e painéis de gráficos em duas colunas, aproveitando a largura para comparações e detalhes sem alterar as métricas ou sua ordem de prioridade.
- Usar pontos de quebra para reorganizar componentes, não apenas reduzir o tamanho do dashboard desktop. Validar visualmente em um celular estreito, um celular largo e uma tela desktop.

### Gráficos prioritários

**MVP**

- **Recebimentos por tipo**: valor e quantidade de passagens por Pix, crédito, débito, dinheiro e outros. Manter categorias “Cartão — tipo não identificado” e “Não informado”; não inferir a divisão de registros antigos.
- **Receita, despesas e resultado ao longo do tempo**: série mensal baseada em pagamentos confirmados e gastos lançados. Diferenciar visualmente recorrências estimadas de despesas pontuais.
- **Despesas por categoria**: usar os lançamentos reais existentes e indicar quando há recorrências projetadas.
- **Vendas mensais**: manter o gráfico real de passagens pagas e dinheiro recebido, ajustando o agrupamento para a data de confirmação quando ela estiver disponível.

**Evolução**

- **Receita por tipo de viagem e rota**: agregar reservas pagas por `trip_kind` e `route`, usando a data da viagem.
- **Ocupação por viagem**: comparar assentos ocupados com `capacity_snapshot`; separar reservas pagas de reservas pendentes ainda válidas.
- **Acompanhamento de reservas**: mostrar pagas, pendentes e estornos em andamento, sem tratar uma reserva pendente como recebimento.
- **Próximas saídas**: destacar viagens com vagas, alta ocupação ou pagamentos pendentes para facilitar ações do gerente.

O banco não registra se uma viagem foi efetivamente realizada. Até existir esse registro, não apresentar reservas com data passada como “viagens concluídas”; usar uma descrição factual, como “viagens com data passada” ou “passagens vendidas por data da viagem”.

## Regras dos indicadores e qualidade dos dados

- Consultar somente reservas do `client_slug` do gerente autenticado e preservar as políticas RLS existentes.
- Receita recebida considera apenas pagamentos confirmados. Reservas canceladas, expiradas e com estorno concluído ficam fora; estornos pendentes devem aparecer separadamente até a confirmação.
- Quando uma reserva paga não tiver `payment_amount`, contar as passagens, mas não inventar o valor. Exibir um aviso de dados incompletos.
- Preencher `payment_confirmed_at` em todos os caminhos de confirmação online e manual. Para registros antigos sem data, não presumir que `created_at` seja a data do pagamento; identificá-los como históricos sem data de confirmação ou excluí-los de gráficos por data de recebimento.
- Tratar recorrências como estimativas até o sistema registrar o pagamento de cada ocorrência. Não apresentá-las como despesa efetivamente paga.
- “Resultado operacional estimado” deve informar que pode não incluir tarifas do provedor, impostos e custos ainda não cadastrados. Só renomear para “lucro líquido” quando a cobertura contábil estiver definida e completa.
- Diferenciar erro de consulta, carregamento, período sem movimento e dados incompletos. Se uma fonte falhar, não mostrar zero como se fosse um resultado válido.
- Para totais sem risco de truncamento pelo limite de linhas da API, usar agregação segura no banco/RPC ou paginação completa, com filtro por cliente e período.
- Não exibir dados pessoais de passageiros nos cartões e gráficos.

## Etapas de implementação

1. **Definir e corrigir as fontes financeiras**: atualizar as funções de confirmação online para gravar `payment_confirmed_at`; manter a confirmação manual; decidir como sinalizar pagamentos históricos sem data. Validar `payment_type`, estornos e valores ausentes.
2. **Criar agregações reais por cliente e período**: consolidar receita, passageiros, categorias de recebimento, despesas e recorrências. Preferir agregações no banco ou paginação segura para volumes maiores.
3. **Remover a dependência dos dados fictícios**: substituir `DashboardReport`, `DashboardUnavailable` e os cálculos derivados de `demoReports.json`; remover o JSON demonstrativo da tela de produção e atualizar a documentação que o apresenta como fonte do dashboard.
4. **Entregar o MVP visual**: filtro de período, cartões de resumo, comparação com período anterior, gráfico de recebimentos por tipo, evolução financeira e gastos por categoria.
5. **Adicionar operação e ocupação**: receita por viagem/rota, reservas pendentes e próximas saídas, usando capacidade histórica e distinguindo assentos pagos de pendentes.
6. **Validar**: comparar totais do dashboard com agregações do banco por cliente; testar períodos vazios, erros, recorrências, valores nulos, estornos, dados antigos sem confirmação, limites de fuso e isolamento entre empresas.

## Critérios de aceite

- Nenhum cartão, gráfico ou insight financeiro depende de `demoReports.json`.
- Os recebimentos por tipo reconciliam com as reservas pagas e valores registrados no mesmo período.
- Receita e despesas exibem claramente a data usada e o tratamento de recorrências.
- Dados ausentes, erros e falta de movimento têm estados visuais distintos; nenhum valor é inventado ou apresentado como zero válido após falha.
- O gerente de uma empresa não consegue consultar ou agregar dados de outra empresa.
- A tela funciona para clientes sem reservas e não os classifica como indisponíveis.
- Em celular, os cartões e gráficos são legíveis, operáveis por toque e não causam rolagem horizontal; em desktop, os painéis aproveitam a largura sem prejudicar a hierarquia do conteúdo.
- O dashboard mantém os menus superior e inferior em celular e desktop, sem sobreposição ou perda de acesso às ações e seções existentes.
