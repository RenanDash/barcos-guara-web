Crie uma página web de gerenciamento empresarial com um dashboard moderno, profissional, minimalista e extremamente organizado.

O objetivo é ter uma visão geral do desempenho do negócio, permitindo acompanhar receitas, lucros, despesas, vendas, cancelamentos e outros indicadores importantes em um único lugar.

1. Design e identidade visual
Design clean, moderno e sofisticado.
Interface inspirada em dashboards SaaS profissionais.
Fundo em tons claros (branco ou cinza muito suave).
Cards com bordas arredondadas e sombras discretas.
Tipografia moderna e de fácil leitura.
Ícones minimalistas.
Gráficos elegantes e interativos.
Layout responsivo para computador, tablet e celular.
Evitar excesso de informações, cores e elementos visuais.
2. Dashboard principal

Na parte superior, apresentar cards com os principais indicadores:

Receita total: valor total faturado.
Lucro líquido: quanto realmente sobrou após descontar os custos.
Despesas: total de gastos no período.
Vendas realizadas: quantidade de vendas concluídas.
Cancelamentos: quantidade e valor das vendas canceladas.
Ticket médio: valor médio por venda.
Margem de lucro: percentual de lucro sobre a receita.

Cada card deve apresentar:

Valor atualizado.
Comparação percentual com o período anterior.
Indicador visual de crescimento ou queda.
Ícone correspondente.
3. Gráficos e relatórios

Criar uma seção de gráficos com:

Evolução da receita ao longo dos dias, semanas e meses.
Comparativo entre receita, despesas e lucro.
Gráfico de vendas realizadas versus canceladas.
Evolução da margem de lucro.
Distribuição das despesas por categoria.

Os gráficos devem ser interativos e permitir visualizar os valores ao passar o mouse.

4. Gerenciamento de vendas

Criar uma tabela organizada com:

ID da venda.
Nome do cliente.
Produto ou serviço.
Data da venda.
Valor.
Forma de pagamento.
Status da venda.

Permitir:

Pesquisar vendas.
Filtrar por período.
Filtrar por status.
Visualizar detalhes.
Registrar novas vendas.
Editar e cancelar vendas.
5. Gerenciamento de cancelamentos

Criar uma área específica para acompanhar:

Total de cancelamentos.
Valor total cancelado.
Taxa de cancelamento.
Motivos dos cancelamentos.
Histórico de cancelamentos.
Reembolsos realizados e pendentes.
6. Controle financeiro

Adicionar uma seção para:

Registrar receitas.
Registrar despesas.
Categorizar gastos.
Acompanhar saldo.
Calcular lucro líquido automaticamente.
Visualizar fluxo de caixa.
Consultar histórico financeiro.
7. Filtros inteligentes

Adicionar filtros globais para:

Hoje.
Últimos 7 dias.
Últimos 30 dias.
Este mês.
Mês anterior.
Este ano.
Período personalizado.

Todos os indicadores e gráficos devem ser atualizados automaticamente conforme o período selecionado.

8. Navegação

Criar uma sidebar lateral minimalista com:

Visão geral.
Vendas.
Financeiro.
Despesas.
Cancelamentos.
Relatórios.
Configurações.
9. Funcionalidades e experiência
Todos os botões devem funcionar.
Os filtros devem atualizar os dados.
Os cálculos financeiros devem ser reais e consistentes.
Criar estados de carregamento e mensagens de sucesso ou erro.
Permitir exportar relatórios em CSV e PDF.
Utilizar componentes reutilizáveis.
Manter uma estrutura de código organizada.
10. Regras importantes
Não quero uma interface poluída.
Não quero informações desnecessárias.
Priorize a visualização rápida dos resultados.
Destaque receita e lucro como indicadores principais.
Utilize verde para resultados positivos, vermelho para resultados negativos e tons neutros para informações secundárias.
Não confunda faturamento com lucro.
Vendas canceladas não devem ser contabilizadas como receita efetiva.
Reembolsos devem ser considerados nos cálculos financeiros.
Evite dados fictícios na versão de produção.
Resultado esperado

Quero um painel administrativo de alto nível, com aparência de um software financeiro profissional, semelhante a plataformas SaaS premium.

A experiência deve ser simples: ao abrir a página, quero conseguir entender em poucos segundos quanto a empresa faturou, quanto lucrou, quanto gastou, quantas vendas realizou e quantos cancelamentos teve.

Priorize qualidade visual, clareza, organização e funcionalidade real.

## Andamento do dashboard do gerente

- Implementado localmente: layout responsivo com navegação lateral, indicadores com comparação ao período anterior, filtros rápidos e personalizados, gráficos de evolução financeira/vendas/cancelamentos/margem, despesas por categoria, acompanhamento de devoluções e exportação CSV/impressão para PDF.
- O lucro é apresentado como estimativa: usa pagamentos confirmados, despesas cadastradas, tarifas informadas ou estimadas e devoluções confirmadas. Se faltar valor efetivo de um reembolso concluído, os indicadores financeiros são sinalizados como indisponíveis.
- Ainda não estão nesta etapa: taxa e motivos de cancelamento, valor bruto das passagens canceladas e operações CRUD de vendas. Não houve publicação do frontend.