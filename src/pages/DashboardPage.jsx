import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import BrandFooter from '../components/BrandFooter';
import ManagementError from '../components/ManagementError';
import SectionHeading from '../components/SectionHeading';
import {
  EXPENSE_CATEGORIES,
  getExpenses,
  getExpenseOccurrences,
} from '../data/expenseStorage';
import {
  getMonthlySalesSummary,
  getPaymentDateRange,
  getPaymentSummary,
} from '../data/bookingStorage';
import demoReports from '../data/demoReports.json';

const currency = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

const PAYMENT_TYPE_LABELS = {
  pix: 'Pix',
  credit_card: 'Crédito',
  debit_card: 'Débito',
  cash: 'Dinheiro',
  other: 'Outros',
  card_unknown: 'Cartão — tipo não identificado',
  not_reported: 'Não informado',
};

function formatDate(date) {
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'UTC' })
    .format(new Date(`${date}T12:00:00Z`));
}

function BreakdownChart({ items, maxValue, formatValue }) {
  return (
    <div className="dashboard-breakdown">
      {items.map((item) => (
        <div className="dashboard-breakdown__item" key={item.label}>
          <div className="dashboard-breakdown__label">
            <span>{item.label}</span>
            <strong>{formatValue(item.value)}</strong>
          </div>
          <div className="dashboard-breakdown__track">
            <span style={{ width: `${maxValue ? (item.value / maxValue) * 100 : 0}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function formatMonthLabel(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Intl.DateTimeFormat('pt-BR', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, monthNumber - 1, 15)));
}

function MonthlySalesChart({ items, valueKey, maxValue, formatValue, barClassName }) {
  return (
    <div className="dashboard-bar-chart">
      {items.map((item) => {
        const value = item[valueKey];
        const monthLabel = formatMonthLabel(item.month);
        return (
          <div
            className="dashboard-bar-chart__group"
            key={item.month}
            title={`${monthLabel}: ${formatValue(value)}`}
          >
            <div className="dashboard-bar-chart__bars">
              {value > 0 && (
                <span
                  className={`dashboard-bar ${barClassName}`}
                  style={{ height: `${(value / maxValue) * 100}%` }}
                />
              )}
            </div>
            <span>{monthLabel}</span>
            <small>{formatValue(value)}</small>
          </div>
        );
      })}
    </div>
  );
}

function MonthlySalesPanel({ client }) {
  const [state, setState] = useState({ items: [], error: '', loading: true });

  useEffect(() => {
    let active = true;
    getMonthlySalesSummary(client.slug)
      .then((items) => {
        if (active) setState({ items, error: '', loading: false });
      })
      .catch((error) => {
        if (active) setState({ items: [], error: error.message, loading: false });
      });

    return () => {
      active = false;
    };
  }, [client.slug]);

  const hasSales = state.items.some((item) => item.passengers > 0);
  const totalPassengersWithoutAmount = state.items.reduce(
    (total, item) => total + item.passengersWithoutAmount,
    0,
  );
  const maxPassengers = Math.max(...state.items.map((item) => item.passengers), 1);
  const maxRevenue = Math.max(...state.items.map((item) => item.revenue), 1);

  return (
    <section className="report-panel">
      <div className="section-head">
        <div>
          <span className="report-real-label">DADOS REAIS</span>
          <SectionHeading
            label="Vendas mensais"
            info="Reservas pagas agrupadas pelo mês em que foram criadas. O valor considera somente pagamentos registrados."
          >
            Vendas mensais
          </SectionHeading>
        </div>
      </div>
      <p className="dashboard-payment-report__period">
        Últimos 12 meses · mês de criação da reserva
      </p>
      {state.error ? (
        <ManagementError message={`Não foi possível carregar as vendas mensais: ${state.error}`} />
      ) : state.loading ? (
        <p className="dashboard-empty" role="status">Carregando vendas confirmadas...</p>
      ) : !hasSales ? (
        <p className="dashboard-empty">Nenhuma passagem paga nos últimos 12 meses.</p>
      ) : (
        <>
          {totalPassengersWithoutAmount > 0 && (
            <p className="dashboard-payment-report__period">
              {totalPassengersWithoutAmount} passagem(ns) paga(s) sem valor registrado não entram no gráfico de dinheiro recebido.
            </p>
          )}
          <div className="dashboard-payment-report__charts">
            <section>
              <h3>Passagens vendidas</h3>
              <MonthlySalesChart
                items={state.items}
                valueKey="passengers"
                maxValue={maxPassengers}
                formatValue={(value) => `${value} passagens`}
                barClassName="dashboard-bar--revenue"
              />
            </section>
            <section>
              <h3>Dinheiro recebido</h3>
              <MonthlySalesChart
                items={state.items}
                valueKey="revenue"
                maxValue={maxRevenue}
                formatValue={currency.format}
                barClassName="dashboard-bar--profit"
              />
            </section>
          </div>
        </>
      )}
    </section>
  );
}

function DashboardReport({ client, report }) {
  const [startDate, setStartDate] = useState(report.daily[0].date);
  const [endDate, setEndDate] = useState(report.daily.at(-1).date);
  const [expenseState, setExpenseState] = useState({ expenses: [], error: '', loading: true });
  const [paymentState, setPaymentState] = useState({ items: [], error: '', loading: true });
  const [paymentDateRangeError, setPaymentDateRangeError] = useState('');
  const [hasChosenPaymentDateRange, setHasChosenPaymentDateRange] = useState(false);

  useEffect(() => {
    let active = true;
    getExpenses(client.slug)
      .then((expenses) => {
        if (active) setExpenseState({ expenses, error: '', loading: false });
      })
      .catch((error) => {
        if (active) setExpenseState({ expenses: [], error: error.message, loading: false });
      });

    return () => {
      active = false;
    };
  }, [client.slug]);

  useEffect(() => {
    let active = true;
    getPaymentDateRange(client.slug)
      .then(({ startDate: firstDate, endDate: lastDate }) => {
        if (!active || hasChosenPaymentDateRange || !firstDate || !lastDate) return;
        setStartDate(firstDate);
        setEndDate(lastDate);
      })
      .catch((error) => {
        if (active) setPaymentDateRangeError(error.message);
      });

    return () => {
      active = false;
    };
  }, [client.slug, hasChosenPaymentDateRange]);

  useEffect(() => {
    let active = true;
    if (!startDate || !endDate) {
      setPaymentState({ items: [], error: '', loading: false });
      return () => {
        active = false;
      };
    }

    setPaymentState((current) => ({ ...current, loading: true, error: '' }));
    getPaymentSummary(client.slug, startDate, endDate)
      .then((items) => {
        if (active) setPaymentState({ items, error: '', loading: false });
      })
      .catch((error) => {
        if (active) setPaymentState({ items: [], error: error.message, loading: false });
      });

    return () => {
      active = false;
    };
  }, [client.slug, startDate, endDate]);
  const filteredDays = useMemo(
    () => report.daily.filter((day) => day.date >= startDate && day.date <= endDate),
    [report.daily, startDate, endDate],
  );
  const totals = filteredDays.reduce((sum, day) => ({
    grossRevenue: sum.grossRevenue + day.grossRevenue,
    operatingExpenses: sum.operatingExpenses + day.operatingExpenses,
    completedTrips: sum.completedTrips + day.completedTrips,
    reservations: sum.reservations + day.reservations,
    occupancyTotal: sum.occupancyTotal + day.occupancyRate,
  }), {
    grossRevenue: 0,
    operatingExpenses: 0,
    completedTrips: 0,
    reservations: 0,
    occupancyTotal: 0,
  });
  const expenseOccurrences = useMemo(
    () => getExpenseOccurrences(expenseState.expenses, startDate, endDate),
    [expenseState.expenses, startDate, endDate],
  );
  const loggedExpensesTotal = expenseOccurrences.reduce(
    (total, expense) => total + expense.amount,
    0,
  );
  const loggedExpensesByCategory = EXPENSE_CATEGORIES.map((category) => ({
    label: category.label,
    value: expenseOccurrences
      .filter((expense) => expense.category === category.value)
      .reduce((total, expense) => total + expense.amount, 0),
  })).filter((category) => category.value > 0);
  const maxLoggedExpense = Math.max(...loggedExpensesByCategory.map((item) => item.value), 0);
  const netProfit = totals.grossRevenue - loggedExpensesTotal;
  const averageOccupancy = filteredDays.length
    ? totals.occupancyTotal / filteredDays.length
    : 0;
  const demoNetProfit = totals.grossRevenue - totals.operatingExpenses;
  const periodShare = report.currentMonthToDate.netProfit
    ? demoNetProfit / report.currentMonthToDate.netProfit
    : 0;
  const scaled = (amount) => amount * periodShare;
  const tripTypeTotal = report.tripTypes.reduce((total, tripType) => total + tripType.reservations, 0);
  const selectedTripTypes = report.tripTypes.map((tripType) => ({
    label: tripType.category,
    value: scaled(tripType.revenue),
    trips: tripTypeTotal ? Math.round(tripType.reservations * totals.completedTrips / tripTypeTotal) : 0,
  }));
  const selectedRoutes = report.topRoutes.map((route) => ({
    label: `${route.origin} → ${route.destination}`,
    value: scaled(route.revenue),
    trips: Math.round(route.trips * periodShare),
  }));
  const selectedStatuses = report.reservationStatus.map((status) => ({
    label: status.status,
    value: Math.round(status.count * (report.summary.reservations
      ? totals.reservations / report.summary.reservations
      : 0)),
  }));
  const maxExpense = maxLoggedExpense;
  const maxTripType = Math.max(...selectedTripTypes.map((item) => item.value), 0);
  const maxRoute = Math.max(...selectedRoutes.map((item) => item.value), 0);
  const maxStatus = Math.max(...selectedStatuses.map((item) => item.value), 0);
  const expensesForDate = (date) => expenseOccurrences
    .filter((expense) => expense.occurrenceDate === date)
    .reduce((total, expense) => total + expense.amount, 0);
  const chartMax = Math.max(
    ...filteredDays.flatMap((day) => {
      const dailyExpenses = expensesForDate(day.date);
      return [day.grossRevenue, dailyExpenses, day.grossRevenue - dailyExpenses];
    }),
    1,
  );
  const periodLabel = startDate && endDate
    ? `${formatDate(startDate)} a ${formatDate(endDate)}`
    : 'Selecione o período';
  const paymentAmountItems = paymentState.items.map((item) => ({
    label: PAYMENT_TYPE_LABELS[item.paymentType] ?? item.paymentType,
    value: item.amount,
    passengersWithoutAmount: item.passengersWithoutAmount,
  }));
  const paymentPassengerItems = paymentState.items.map((item) => ({
    label: PAYMENT_TYPE_LABELS[item.paymentType] ?? item.paymentType,
    value: item.passengers,
  }));
  const maxPaymentAmount = Math.max(...paymentAmountItems.map((item) => item.value), 0);
  const maxPaymentPassengers = Math.max(...paymentPassengerItems.map((item) => item.value), 0);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="container topbar__inner">
          <Link className="brand" to="/">
            <span className="brand__mark">⚓︎</span>
            <span>Táxi Náutico</span>
          </Link>
          <nav className="nav management-nav">
            <Link to="/gerenciamento">Voltar ao gerenciamento</Link>
            <Link to={`/${client.slug}`}>Página do cliente</Link>
          </nav>
        </div>
      </header>

      <main className="container reports-page">
        <div className="reports-page__title">
          <div>
            <span className="report-demo-label">DADOS FICTÍCIOS PARA DEMONSTRAÇÃO</span>
            <SectionHeading
              as="h1"
              label={`Dashboard de ${client.name}`}
              info="Indicadores e gráficos do período selecionado."
            >
              Dashboard · {client.name}
            </SectionHeading>
          </div>
        </div>

        {expenseState.error && (
          <ManagementError message={`Não foi possível carregar os gastos: ${expenseState.error}`} />
        )}

        <section className="report-panel dashboard-filters">
          <div className="form-row">
            <label>
              Data inicial
              <input
                type="date"
                value={startDate}
                onChange={(event) => {
                  const nextStartDate = event.target.value;
                  setHasChosenPaymentDateRange(true);
                  setStartDate(nextStartDate);
                  if (nextStartDate && endDate && nextStartDate > endDate) setEndDate(nextStartDate);
                }}
              />
            </label>
            <label>
              Data final
              <input
                type="date"
                value={endDate}
                onChange={(event) => {
                  const nextEndDate = event.target.value;
                  setHasChosenPaymentDateRange(true);
                  setEndDate(nextEndDate);
                  if (nextEndDate && startDate && nextEndDate < startDate) setStartDate(nextEndDate);
                }}
              />
            </label>
          </div>
          <p className="dashboard-period">Período: {periodLabel}</p>
          {paymentDateRangeError && (
            <ManagementError message={`Não foi possível definir o período dos pagamentos reais: ${paymentDateRangeError}`} />
          )}
        </section>

        <section className="report-panel dashboard-payment-report">
          <div className="section-head">
            <span className="report-real-label">DADOS REAIS</span>
            <SectionHeading
              label="Pagamentos por tipo"
              info="Reservas pagas agrupadas pelo tipo de pagamento e filtradas pela data da viagem."
            >
              Pagamentos por tipo
            </SectionHeading>
          </div>
          <p className="dashboard-payment-report__period">
            Período pela data da viagem: {periodLabel}
          </p>
          {paymentState.error ? (
            <ManagementError message={`Não foi possível carregar os pagamentos reais: ${paymentState.error}`} />
          ) : paymentState.loading ? (
            <p className="dashboard-empty" role="status">Carregando pagamentos confirmados...</p>
          ) : paymentState.items.length === 0 ? (
            <p className="dashboard-empty">Nenhum pagamento confirmado neste período.</p>
          ) : (
            <div className="dashboard-payment-report__charts">
              <section>
                <h3>Valor recebido</h3>
                <BreakdownChart
                  items={paymentAmountItems.map((item) => ({
                    label: item.passengersWithoutAmount
                      ? `${item.label} · ${item.passengersWithoutAmount} sem valor`
                      : item.label,
                    value: item.value,
                  }))}
                  maxValue={maxPaymentAmount}
                  formatValue={currency.format}
                />
              </section>
              <section>
                <h3>Passagens pagas</h3>
                <BreakdownChart
                  items={paymentPassengerItems}
                  maxValue={maxPaymentPassengers}
                  formatValue={(value) => `${value} passagens`}
                />
              </section>
            </div>
          )}
        </section>

        <MonthlySalesPanel client={client} />

        <section className="report-metrics">
          <article className="report-metric report-metric--revenue">
            <span>Faturamento bruto</span>
            <strong>{currency.format(totals.grossRevenue)}</strong>
            <small>{totals.reservations} reservas registradas no período</small>
          </article>
          <article className="report-metric report-metric--expenses">
            <span>Gastos lançados</span>
            <strong>{currency.format(loggedExpensesTotal)}</strong>
            <small>Inclui ocorrências mensais dos gastos recorrentes</small>
          </article>
          <article className="report-metric report-metric--profit">
            <span>Lucro líquido estimado</span>
            <strong>{currency.format(netProfit)}</strong>
            <small>Faturamento demonstrativo menos gastos lançados</small>
          </article>
          <article className="report-metric report-metric--trips">
            <span>Viagens concluídas</span>
            <strong>{totals.completedTrips}</strong>
            <small>Ocupação média de {averageOccupancy.toFixed(0)}%</small>
          </article>
        </section>

        <section className="report-panel">
          <div className="section-head">
            <SectionHeading
              label="Gastos lançados no período"
              info={(
                <>
                  Gastos registrados no banco de dados: {currency.format(loggedExpensesTotal)}.
                  {' '}Cada gasto recorrente entra uma vez por mês a partir da data cadastrada.
                </>
              )}
            >
              Gastos lançados no período
            </SectionHeading>
          </div>
          {expenseOccurrences.length === 0 ? (
            <p className="dashboard-empty">Nenhum gasto lançado neste período.</p>
          ) : (
            <div className="report-list">
              {expenseOccurrences.map((expense) => (
                <div
                  className="report-list__row"
                  key={`${expense.id}-${expense.occurrenceDate}`}
                >
                  <span>
                    {EXPENSE_CATEGORIES.find((category) => category.value === expense.category)?.label
                      ?? expense.category}
                    {' · '}{expense.description}
                    {' · '}{formatDate(expense.occurrenceDate)}
                    {expense.recurring ? ' · recorrente' : ''}
                  </span>
                  <strong>{currency.format(expense.amount)}</strong>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="report-panel">
          <div className="section-head">
            <SectionHeading
              label="Faturamento, custos e lucro por dia"
              info="Valores diários dentro do período selecionado."
            >
              Faturamento, custos e lucro por dia
            </SectionHeading>
          </div>
          <div className="dashboard-legend">
            <span><i className="dashboard-legend__revenue" />Faturamento</span>
            <span><i className="dashboard-legend__expenses" />Gastos lançados</span>
            <span><i className="dashboard-legend__profit" />Lucro líquido</span>
          </div>
          {filteredDays.length === 0 ? (
            <p className="dashboard-empty">Não há dados de demonstração para este período.</p>
          ) : (
            <div className="dashboard-bar-chart">
              {filteredDays.map((day) => {
                const dailyExpenses = expensesForDate(day.date);
                const dailyProfit = day.grossRevenue - dailyExpenses;
                return (
                  <div className="dashboard-bar-chart__group" key={day.date} title={formatDate(day.date)}>
                    <div className="dashboard-bar-chart__bars">
                      <span className="dashboard-bar dashboard-bar--revenue" style={{ height: `${(day.grossRevenue / chartMax) * 100}%` }} />
                      <span className="dashboard-bar dashboard-bar--expenses" style={{ height: `${(dailyExpenses / chartMax) * 100}%` }} />
                      <span className="dashboard-bar dashboard-bar--profit" style={{ height: `${(dailyProfit / chartMax) * 100}%` }} />
                    </div>
                    <span>{formatDate(day.date)}</span>
                    <small>{currency.format(day.grossRevenue)}</small>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <div className="reports-grid">
          <section className="report-panel">
            <div className="section-head">
              <SectionHeading
                label="Gastos por categoria"
                info={`Gastos lançados no período: ${currency.format(loggedExpensesTotal)}`}
              >
                Gastos por categoria
              </SectionHeading>
            </div>
            {loggedExpensesByCategory.length === 0 ? (
              <p className="dashboard-empty">Nenhum gasto lançado neste período.</p>
            ) : (
              <BreakdownChart
                items={loggedExpensesByCategory}
                maxValue={maxExpense}
                formatValue={currency.format}
              />
            )}
          </section>

          <section className="report-panel">
            <div className="section-head">
              <SectionHeading
                label="Receita por tipo de viagem"
                info="Reservas e faturamento por categoria."
              >
                Receita por tipo de viagem
              </SectionHeading>
            </div>
            <BreakdownChart
              items={selectedTripTypes.map((item) => ({
                label: `${item.label} · ${item.trips} viagens`,
                value: item.value,
              }))}
              maxValue={maxTripType}
              formatValue={currency.format}
            />
          </section>

          <section className="report-panel">
            <div className="section-head">
              <SectionHeading
                label="Rotas com maior faturamento"
                info="Principais trajetos do período."
              >
                Rotas com maior faturamento
              </SectionHeading>
            </div>
            <BreakdownChart
              items={selectedRoutes.map((route) => ({
                label: `${route.label} · ${route.trips} viagens`,
                value: route.value,
              }))}
              maxValue={maxRoute}
              formatValue={currency.format}
            />
          </section>

          <section className="report-panel">
            <div className="section-head">
              <SectionHeading
                label="Situação das reservas"
                info={`${totals.reservations} reservas no total.`}
              >
                Situação das reservas
              </SectionHeading>
            </div>
            <BreakdownChart
              items={selectedStatuses.map((status) => ({
                label: status.label,
                value: status.value,
              }))}
              maxValue={maxStatus}
              formatValue={(value) => `${value} reservas`}
            />
            <div className="report-list">
              <div className="report-list__row">
                <span>Valor médio por reserva</span>
                <strong>{currency.format(totals.reservations ? totals.grossRevenue / totals.reservations : 0)}</strong>
              </div>
            </div>
          </section>
        </div>

        <aside className="report-insight">
          <strong>Análise do período</strong>
          <p>
            No período de {periodLabel}, foram concluídas {totals.completedTrips} viagens,
            com lucro líquido estimado de {currency.format(netProfit)}.
          </p>
          <small>
            O faturamento e os demais indicadores da operação são dados de demonstração.
            Os gastos lançados são registros deste navegador; cada recorrência conta uma vez por mês.
          </small>
        </aside>
      </main>
      <BrandFooter />
    </div>
  );
}

function DashboardUnavailable({ client }) {
  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="container topbar__inner">
          <Link className="brand" to="/">
            <span className="brand__mark">⚓︎</span>
            <span>Táxi Náutico</span>
          </Link>
          <nav className="nav management-nav">
            <Link to="/gerenciamento">Voltar ao gerenciamento</Link>
            <Link to={`/${client.slug}`}>Página do cliente</Link>
          </nav>
        </div>
      </header>

      <main className="container reports-page">
        <section className="report-panel">
          <div className="section-head">
            <h1>Dashboard · {client.name}</h1>
            <p role="status">
              Ainda não há dados demonstrativos configurados para este cliente.
              Volte ao gerenciamento para acessar viagens e configurações.
            </p>
          </div>
          <Link className="button button--primary" to="/gerenciamento">
            Voltar ao gerenciamento
          </Link>
        </section>
        <MonthlySalesPanel client={client} />
      </main>
      <BrandFooter />
    </div>
  );
}

function DashboardPage({ client }) {
  const report = demoReports[client.slug];
  return report
    ? <DashboardReport client={client} report={report} />
    : <DashboardUnavailable client={client} />;
}

export default DashboardPage;
