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
} from '../data/bookingStorage';
import {
  getBookingsByTravelDate,
  getPaidBookingsToRealize,
  getPaidPaymentsByDateRange,
  getUpcomingBookings,
} from '../data/dashboardStorage';
import {
  summarizeBookingStatuses,
  summarizePaidOperations,
  summarizePaidPayments,
  summarizePaidTripsToRealize,
  summarizePaymentsByType,
  summarizeUpcomingTrips,
  sumMercadoPagoFeeCents,
} from '../data/dashboardSummary';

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

const TRIP_TYPE_LABELS = {
  weekly: 'Horário fixo',
  tour: 'Passeio',
  special: 'Data especial',
};

function getSaoPauloDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function addDays(date, amount) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}

function getMonthRange(date, offset = 0, throughToday = false) {
  const [year, month] = date.split('-').map(Number);
  const firstDay = new Date(Date.UTC(year, month - 1 + offset, 1));
  const lastDay = new Date(Date.UTC(year, month + offset, 0));
  const startDate = firstDay.toISOString().slice(0, 10);
  const endDate = throughToday && offset === 0
    ? date
    : lastDay.toISOString().slice(0, 10);
  return { startDate, endDate };
}

function getPresetRange(preset, today) {
  if (preset === 'previous-month') return getMonthRange(today, -1);
  if (preset === 'last-30-days') {
    return { startDate: addDays(today, -29), endDate: today };
  }
  return getMonthRange(today, 0, true);
}

function getPreviousRange({ startDate, endDate }) {
  if (!startDate || !endDate || startDate > endDate) {
    return { startDate: '', endDate: '' };
  }

  const duration = Math.round(
    (new Date(`${endDate}T00:00:00Z`) - new Date(`${startDate}T00:00:00Z`))
      / 86400000,
  ) + 1;
  const previousEnd = addDays(startDate, -1);
  return {
    startDate: addDays(previousEnd, -(duration - 1)),
    endDate: previousEnd,
  };
}

function formatDate(date) {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`));
}

function formatPeriod({ startDate, endDate }) {
  return `${formatDate(startDate)} a ${formatDate(endDate)}`;
}

function formatCents(cents) {
  return currency.format(cents / 100);
}

function sumExpenseCents(expenses) {
  return expenses.reduce((total, expense) => (
    total + Math.round(Number(expense.amount) * 100)
  ), 0);
}

function getComparisonLabel(current, previous) {
  const difference = current - previous;
  const sign = difference > 0 ? '+' : difference < 0 ? '−' : '';
  const amount = currency.format(Math.abs(difference) / 100);
  const percentage = previous > 0
    ? ` (${difference > 0 ? '+' : ''}${((difference / previous) * 100).toFixed(1)}%)`
    : '';
  return `vs período anterior: ${sign}${amount}${percentage}`;
}

function BreakdownChart({ items, maxValue, formatValue }) {
  return (
    <div className="dashboard-breakdown">
      {items.map((item) => {
        const percentage = maxValue > 0 ? (item.value / maxValue) * 100 : 0;
        return (
          <div className="dashboard-breakdown__item" key={item.label}>
            <div className="dashboard-breakdown__label">
              <span>{item.label}</span>
              <strong>{item.displayValue ?? formatValue(item.value)}</strong>
            </div>
            <div
              className="dashboard-breakdown__track"
              role="progressbar"
              aria-label={item.label}
              aria-valuemin={0}
              aria-valuemax={maxValue}
              aria-valuenow={item.value}
            >
              <span style={{ width: `${percentage}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MonthlySalesPanel({ state }) {
  const maxRevenue = Math.max(...state.items.map((item) => item.revenueCents), 0);
  const hasSales = state.items.some((item) => item.passengers > 0);

  return (
    <section className="report-panel">
      <div className="section-head">
        <SectionHeading
          label="Recebimentos e passagens por mês"
          info="Agrupados pelo momento de confirmação do pagamento. Pagamentos antigos sem essa data não são atribuídos a um mês."
        >
          Recebimentos e passagens por mês
        </SectionHeading>
      </div>
      <p className="dashboard-payment-report__period">Últimos 12 meses · data de confirmação</p>
      {state.error ? (
        <ManagementError message={`Não foi possível carregar o histórico mensal: ${state.error}`} />
      ) : state.loading ? (
        <p className="dashboard-empty" role="status">Carregando histórico financeiro...</p>
      ) : !hasSales ? (
        <p className="dashboard-empty">Nenhum pagamento confirmado com data nos últimos 12 meses.</p>
      ) : (
        <div className="dashboard-monthly-list">
          {state.items.map((item) => (
            <div className="dashboard-monthly-row" key={item.month}>
              <div className="dashboard-monthly-row__month">
                <span>{item.label}</span>
                <small>
                  {item.passengers} passagens
                  {item.passengersWithoutAmount > 0
                    ? ` · ${item.passengersWithoutAmount} sem valor`
                    : ''}
                </small>
              </div>
              <div className="dashboard-monthly-row__track">
                <span
                  style={{
                    width: `${maxRevenue ? (item.revenueCents / maxRevenue) * 100 : 0}%`,
                  }}
                />
              </div>
              <strong>
                {item.passengers > 0 && item.passengersWithoutAmount === item.passengers
                  ? 'Sem valor'
                  : formatCents(item.revenueCents)}
              </strong>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function DashboardBottomNavigation() {
  const items = [
    {
      label: 'Início',
      to: '/gerenciamento',
      icon: <><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-6v-7h-4v7H4a1 1 0 0 1-1-1V10Z" /></>,
    },
    {
      label: 'Viagens',
      to: '/gerenciamento?section=trips',
      icon: <><path d="m3 16 2.2 4h13.6l2.2-4-9-5-9 5Z" /><path d="M12 11V4m-3 3 3-3 3 3M5 16h14M8 20l-1 2m9-2 1 2" /></>,
    },
    {
      label: 'Pesquisar',
      to: '/gerenciamento?section=search',
      icon: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></>,
    },
    {
      label: 'Dashboard',
      to: '/gerenciamento/dashboard',
      active: true,
      icon: <><path d="M4 19V5m0 14h17" /><path d="m7 15 4-4 3 2 5-6" /></>,
    },
  ];

  return (
    <nav className="management-shortcuts dashboard-bottom-nav" aria-label="Seções do gerenciamento">
      {items.map((item) => (
        <Link
          className={`management-shortcut${item.active ? ' dashboard-bottom-nav__active' : ''}`}
          to={item.to}
          key={item.label}
          aria-current={item.active ? 'page' : undefined}
        >
          <span className="management-shortcut__icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">{item.icon}</svg>
          </span>
          <span className="management-shortcut__title">{item.label}</span>
        </Link>
      ))}
    </nav>
  );
}

function DashboardPage({ client }) {
  const today = useMemo(() => getSaoPauloDateKey(), []);
  const [preset, setPreset] = useState('current-month');
  const [dateRange, setDateRange] = useState(() => getPresetRange('current-month', today));
  const previousRange = useMemo(() => getPreviousRange(dateRange), [dateRange]);
  const [paymentState, setPaymentState] = useState({
    current: [],
    previous: [],
    error: '',
    loading: true,
  });
  const [paidTripsToRealizeState, setPaidTripsToRealizeState] = useState({
    bookings: [],
    error: '',
    loading: true,
  });
  const [expenseState, setExpenseState] = useState({
    expenses: [],
    error: '',
    loading: true,
  });
  const [operationState, setOperationState] = useState({
    bookings: [],
    upcoming: [],
    error: '',
    loading: true,
  });
  const [monthlyState, setMonthlyState] = useState({
    items: [],
    error: '',
    loading: true,
  });

  useEffect(() => {
    let active = true;
    setPaymentState((current) => ({ ...current, loading: true, error: '' }));
    Promise.all([
      getPaidPaymentsByDateRange(client.slug, dateRange.startDate, dateRange.endDate),
      getPaidPaymentsByDateRange(client.slug, previousRange.startDate, previousRange.endDate),
    ])
      .then(([current, previous]) => {
        if (active) setPaymentState({ current, previous, error: '', loading: false });
      })
      .catch((error) => {
        if (active) setPaymentState({
          current: [],
          previous: [],
          error: error.message,
          loading: false,
        });
      });

    return () => {
      active = false;
    };
  }, [
    client.slug,
    dateRange.startDate,
    dateRange.endDate,
    previousRange.startDate,
    previousRange.endDate,
  ]);

  useEffect(() => {
    let active = true;
    getPaidBookingsToRealize(client.slug, today)
      .then((bookings) => {
        if (active) setPaidTripsToRealizeState({ bookings, error: '', loading: false });
      })
      .catch((error) => {
        if (active) setPaidTripsToRealizeState({
          bookings: [],
          error: error.message,
          loading: false,
        });
      });

    return () => {
      active = false;
    };
  }, [client.slug, today]);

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
    setOperationState((current) => ({ ...current, loading: true, error: '' }));
    Promise.all([
      getBookingsByTravelDate(client.slug, dateRange.startDate, dateRange.endDate),
      getUpcomingBookings(client.slug, today),
    ])
      .then(([bookings, upcoming]) => {
        if (active) setOperationState({ bookings, upcoming, error: '', loading: false });
      })
      .catch((error) => {
        if (active) setOperationState({
          bookings: [],
          upcoming: [],
          error: error.message,
          loading: false,
        });
      });

    return () => {
      active = false;
    };
  }, [client.slug, dateRange.startDate, dateRange.endDate, today]);

  useEffect(() => {
    let active = true;
    getMonthlySalesSummary(client.slug)
      .then((items) => {
        if (active) {
          setMonthlyState({
            items: items.map((item) => ({
              ...item,
              label: new Intl.DateTimeFormat('pt-BR', {
                month: 'short',
                year: '2-digit',
                timeZone: 'UTC',
              }).format(new Date(`${item.month}-15T12:00:00Z`)),
              revenueCents: item.revenueCents,
            })),
            error: '',
            loading: false,
          });
        }
      })
      .catch((error) => {
        if (active) setMonthlyState({ items: [], error: error.message, loading: false });
      });

    return () => {
      active = false;
    };
  }, [client.slug]);

  const expenseOccurrences = useMemo(
    () => getExpenseOccurrences(expenseState.expenses, dateRange.startDate, dateRange.endDate),
    [expenseState.expenses, dateRange.startDate, dateRange.endDate],
  );
  const previousExpenseOccurrences = useMemo(
    () => getExpenseOccurrences(
      expenseState.expenses,
      previousRange.startDate,
      previousRange.endDate,
    ),
    [expenseState.expenses, previousRange.startDate, previousRange.endDate],
  );
  const mercadoPagoFeeTotal = sumMercadoPagoFeeCents(paymentState.current);
  const previousMercadoPagoFeeTotal = sumMercadoPagoFeeCents(paymentState.previous);
  const expenseTotal = sumExpenseCents(expenseOccurrences) + mercadoPagoFeeTotal;
  const recurringExpenseTotal = sumExpenseCents(
    expenseOccurrences.filter((expense) => expense.recurring),
  );
  const previousExpenseTotal = sumExpenseCents(previousExpenseOccurrences)
    + previousMercadoPagoFeeTotal;
  const paymentSummary = summarizePaidPayments(paymentState.current);
  const previousPaymentSummary = summarizePaidPayments(paymentState.previous);
  const datedPaymentsByType = summarizePaymentsByType(paymentState.current);
  const paidTripsToRealize = summarizePaidTripsToRealize(paidTripsToRealizeState.bookings);
  const expenseByCategory = EXPENSE_CATEGORIES.map((category) => {
    const recordedExpenses = sumExpenseCents(
      expenseOccurrences.filter((expense) => expense.category === category.value),
    );
    return {
      label: category.label,
      value: recordedExpenses + (category.value === 'taxas' ? mercadoPagoFeeTotal : 0),
    };
  }).filter((category) => category.value > 0);
  const paidOperations = summarizePaidOperations(operationState.bookings);
  const bookingStatuses = summarizeBookingStatuses(operationState.bookings);
  const upcomingTrips = summarizeUpcomingTrips(operationState.upcoming);
  const maxPaymentAmount = Math.max(...datedPaymentsByType.map((item) => item.amountCents), 0);
  const maxPaymentPassengers = Math.max(...datedPaymentsByType.map((item) => item.passengers), 0);
  const maxExpenseAmount = Math.max(...expenseByCategory.map((item) => item.value), 0);
  const maxTripTypeAmount = Math.max(...paidOperations.tripTypes.map((item) => item.amountCents), 0);
  const maxRouteAmount = Math.max(...paidOperations.routes.map((item) => item.amountCents), 0);
  const maxStatusPassengers = Math.max(...bookingStatuses.map((item) => item.passengers), 0);
  const netResult = paymentSummary.amountCents - expenseTotal;
  const customRange = preset === 'custom';

  const selectPreset = (nextPreset) => {
    setPreset(nextPreset);
    if (nextPreset !== 'custom') setDateRange(getPresetRange(nextPreset, today));
  };

  const updateDate = (key, value) => {
    setPreset('custom');
    setDateRange((current) => {
      const nextRange = { ...current, [key]: value };
      if (nextRange.startDate && nextRange.endDate && nextRange.startDate > nextRange.endDate) {
        nextRange[key === 'startDate' ? 'endDate' : 'startDate'] = value;
      }
      return nextRange;
    });
  };

  const dataReady = !paymentState.loading
    && !paymentState.error
    && !expenseState.loading
    && !expenseState.error;
  const paymentValue = paymentState.loading
    ? 'Carregando'
    : paymentState.error
      ? 'Indisponível'
      : formatCents(paymentSummary.amountCents);
  const expenseValue = expenseState.loading || paymentState.loading
    ? 'Carregando'
    : expenseState.error || paymentState.error
      ? 'Indisponível'
      : formatCents(expenseTotal);
  const resultValue = dataReady ? formatCents(netResult) : 'Indisponível';
  const paidTicketsValue = paymentState.loading
    ? 'Carregando'
    : paymentState.error
      ? 'Indisponível'
      : `${paymentSummary.passengers}`;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="container topbar__inner">
          <Link className="brand" to="/">
            <span className="brand__mark">⚓︎</span>
            <span>Táxi Náutico</span>
          </Link>
        </div>
      </header>

      <main className="container reports-page dashboard-page">
        <div className="reports-page__title">
          <div>
            <SectionHeading
              as="h1"
              label={`Dashboard de ${client.name}`}
              info="Resumo financeiro e operacional da empresa autenticada."
            >
              Dashboard · {client.name}
            </SectionHeading>
          </div>
        </div>

        <section className="report-panel dashboard-filters" aria-label="Período do dashboard">
          <div className="dashboard-period-presets" role="group" aria-label="Períodos rápidos">
            {[
              { value: 'current-month', label: 'Este mês' },
              { value: 'previous-month', label: 'Mês anterior' },
              { value: 'last-30-days', label: 'Últimos 30 dias' },
              { value: 'custom', label: 'Personalizado' },
            ].map((item) => (
              <button
                className="dashboard-period-preset"
                type="button"
                key={item.value}
                aria-pressed={preset === item.value}
                onClick={() => selectPreset(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
          {customRange && (
            <div className="dashboard-date-inputs">
              <label>
                Data inicial
                <input
                  type="date"
                  value={dateRange.startDate}
                  max={dateRange.endDate || undefined}
                  onChange={(event) => updateDate('startDate', event.target.value)}
                />
              </label>
              <label>
                Data final
                <input
                  type="date"
                  value={dateRange.endDate}
                  min={dateRange.startDate || undefined}
                  onChange={(event) => updateDate('endDate', event.target.value)}
                />
              </label>
            </div>
          )}
          <p className="dashboard-period">
            Período: {dateRange.startDate && dateRange.endDate
              ? formatPeriod(dateRange)
              : 'Selecione as duas datas'}
          </p>
        </section>

        {(paymentState.error || expenseState.error || paidTripsToRealizeState.error
          || operationState.error || monthlyState.error) && (
          <div className="dashboard-errors">
            {paymentState.error && (
              <ManagementError message={`Não foi possível carregar os pagamentos: ${paymentState.error}`} />
            )}
            {expenseState.error && (
              <ManagementError message={`Não foi possível carregar as despesas: ${expenseState.error}`} />
            )}
            {paidTripsToRealizeState.error && (
              <ManagementError message={`Não foi possível carregar as viagens pagas a realizar: ${paidTripsToRealizeState.error}`} />
            )}
            {operationState.error && (
              <ManagementError message={`Não foi possível carregar os dados das viagens: ${operationState.error}`} />
            )}
            {monthlyState.error && (
              <ManagementError message={`Não foi possível carregar o histórico mensal: ${monthlyState.error}`} />
            )}
          </div>
        )}

        <section className="dashboard-summary-grid" aria-label="Resumo do período">
          <article className="report-metric report-metric--revenue">
            <span>Receita recebida</span>
            <strong>{paymentValue}</strong>
            <small>
              {paymentState.loading || paymentState.error
                ? 'Pagamentos confirmados no período'
                : `${paymentSummary.passengers} passagens pagas`}
            </small>
            {!paymentState.loading && !paymentState.error && (
              <small>{getComparisonLabel(paymentSummary.amountCents, previousPaymentSummary.amountCents)}</small>
            )}
          </article>
          <article className="report-metric report-metric--expenses">
            <span>Despesas e taxas</span>
            <strong>{expenseValue}</strong>
            <small>
              {expenseState.loading || paymentState.loading
                ? 'Despesas do período'
                : expenseState.error || paymentState.error
                  ? 'Dados de despesas indisponíveis'
                : `${formatCents(expenseTotal - recurringExpenseTotal)} pontuais · ${formatCents(recurringExpenseTotal)} recorrentes estimadas`}
            </small>
            {!expenseState.loading && !expenseState.error
              && !paymentState.loading && !paymentState.error && (
              <small>{formatCents(mercadoPagoFeeTotal)} em taxas do Mercado Pago</small>
            )}
            {!expenseState.loading && !expenseState.error
              && !paymentState.loading && !paymentState.error && (
              <small>{getComparisonLabel(expenseTotal, previousExpenseTotal)}</small>
            )}
          </article>
          <article className="report-metric report-metric--profit">
            <span>Resultado operacional estimado</span>
            <strong>{paymentState.loading || expenseState.loading ? 'Carregando' : resultValue}</strong>
            <small>Não inclui outros custos que ainda não foram lançados ou impostos.</small>
          </article>
          <article className="report-metric report-metric--trips">
            <span>Passagens pagas</span>
            <strong>{paidTicketsValue}</strong>
            <small>
              {paymentState.loading || paymentState.error
                ? 'No período selecionado'
                : `Ticket médio ${paymentSummary.passengersWithAmount
                  ? currency.format(paymentSummary.amountCents / paymentSummary.passengersWithAmount / 100)
                  : currency.format(0)}`}
            </small>
          </article>
          <article className="report-metric report-metric--upcoming-paid">
            <span>Viagens pagas a realizar</span>
            <strong>
                {paidTripsToRealizeState.loading
                  ? 'Carregando'
                  : paidTripsToRealizeState.error
                    ? 'Indisponível'
                    : `${paidTripsToRealize.trips} ${paidTripsToRealize.trips === 1 ? 'viagem' : 'viagens'}`}
            </strong>
            <small>
                {paidTripsToRealizeState.loading || paidTripsToRealizeState.error
                  ? 'Passagens já pagas com saída futura'
                  : paidTripsToRealize.trips === 0
                    ? 'Nenhuma passagem paga a realizar'
                    : `${paidTripsToRealize.passengers} passagens · ${formatCents(paidTripsToRealize.amountCents)} recebidos`}
            </small>
            {!paidTripsToRealizeState.loading
                && !paidTripsToRealizeState.error
                && paidTripsToRealize.passengersWithoutAmount > 0 && (
                  <small>
                    {paidTripsToRealize.passengersWithoutAmount} passagens sem valor registrado
                  </small>
                )}
          </article>
        </section>

        {!paymentState.loading && !paymentState.error && paymentSummary.passengersWithoutAmount > 0 && (
          <p className="dashboard-data-notice" role="status">
            {paymentSummary.passengersWithoutAmount} passagens pagas no período não têm valor registrado;
            {' '}elas contam na quantidade, mas não na receita nem no ticket médio.
          </p>
        )}

        <div className="reports-grid">
          <section className="report-panel">
            <div className="section-head">
              <SectionHeading
                label="Recebimentos por tipo"
                info="Pagamentos confirmados no período, agrupados pelo tipo registrado. Valores ausentes não são estimados."
              >
                Recebimentos por tipo
              </SectionHeading>
            </div>
            {paymentState.loading ? (
              <p className="dashboard-empty" role="status">Carregando recebimentos...</p>
            ) : paymentState.error ? (
              <p className="dashboard-empty">Dados indisponíveis.</p>
            ) : datedPaymentsByType.length === 0 ? (
              <p className="dashboard-empty">Nenhum pagamento confirmado com data neste período.</p>
            ) : (
              <BreakdownChart
                items={datedPaymentsByType.map((item) => ({
                  label: `${PAYMENT_TYPE_LABELS[item.paymentType] ?? item.paymentType} · ${item.passengers} passagens`,
                  value: item.amountCents,
                  displayValue: item.passengers > 0
                    && item.passengersWithoutAmount === item.passengers
                    ? 'Sem valor'
                    : formatCents(item.amountCents),
                }))}
                maxValue={maxPaymentAmount}
                formatValue={formatCents}
              />
            )}
            {!paymentState.loading && !paymentState.error && datedPaymentsByType.some(
              (item) => item.passengersWithoutAmount > 0,
            ) && (
              <p className="dashboard-chart-note">
                Há passagens sem valor registrado. A quantidade aparece, mas não altera o gráfico de receita.
              </p>
            )}
            {!paymentState.loading && !paymentState.error && datedPaymentsByType.length > 0 && (
              <div className="dashboard-payment-counts">
                {datedPaymentsByType.map((item) => (
                  <span key={item.paymentType}>
                    {PAYMENT_TYPE_LABELS[item.paymentType] ?? item.paymentType}: {item.passengers} passagens
                  </span>
                ))}
              </div>
            )}
          </section>

          <section className="report-panel">
            <div className="section-head">
              <SectionHeading
                label="Despesas por categoria"
                info="Despesas cadastradas no período e tarifas do Mercado Pago informadas para pagamentos aprovados; ocorrências recorrentes são estimativas mensais."
              >
                Despesas por categoria
              </SectionHeading>
            </div>
            {expenseState.loading ? (
              <p className="dashboard-empty" role="status">Carregando despesas...</p>
            ) : expenseState.error ? (
              <p className="dashboard-empty">Dados indisponíveis.</p>
            ) : expenseByCategory.length === 0 ? (
              <p className="dashboard-empty">Nenhuma despesa informada neste período.</p>
            ) : (
              <BreakdownChart
                items={expenseByCategory}
                maxValue={maxExpenseAmount}
                formatValue={formatCents}
              />
            )}
            <p className="dashboard-chart-note">
              A categoria Taxas inclui as tarifas do Mercado Pago informadas para pagamentos aprovados. Despesas recorrentes são projeções a partir dos lançamentos cadastrados.
            </p>
          </section>

          <MonthlySalesPanel state={monthlyState} />

          <section className="report-panel">
            <div className="section-head">
              <SectionHeading
                label="Receita por tipo de viagem"
                info="Pagamentos confirmados agrupados pela data da viagem, não pela data do recebimento."
              >
                Receita por tipo de viagem
              </SectionHeading>
            </div>
            {operationState.loading ? (
              <p className="dashboard-empty" role="status">Carregando viagens...</p>
            ) : operationState.error ? (
              <p className="dashboard-empty">Dados indisponíveis.</p>
            ) : paidOperations.tripTypes.length === 0 ? (
              <p className="dashboard-empty">Nenhuma passagem paga para viagens neste período.</p>
            ) : (
              <BreakdownChart
                items={paidOperations.tripTypes.map((item) => ({
                  label: `${TRIP_TYPE_LABELS[item.kind] ?? item.kind} · ${item.passengers} passagens`,
                  value: item.amountCents,
                  displayValue: item.passengers > 0
                    && item.passengersWithoutAmount === item.passengers
                    ? 'Sem valor'
                    : formatCents(item.amountCents),
                }))}
                maxValue={maxTripTypeAmount}
                formatValue={formatCents}
              />
            )}
          </section>

          <section className="report-panel">
            <div className="section-head">
              <SectionHeading
                label="Rotas com maior receita"
                info="Reservas pagas agrupadas pela rota e data da viagem."
              >
                Rotas com maior receita
              </SectionHeading>
            </div>
            {operationState.loading ? (
              <p className="dashboard-empty" role="status">Carregando rotas...</p>
            ) : operationState.error ? (
              <p className="dashboard-empty">Dados indisponíveis.</p>
            ) : paidOperations.routes.length === 0 ? (
              <p className="dashboard-empty">Nenhuma rota com pagamentos neste período.</p>
            ) : (
              <BreakdownChart
                items={paidOperations.routes.map((item) => ({
                  label: `${item.route} · ${item.passengers} passagens`,
                  value: item.amountCents,
                  displayValue: item.passengers > 0
                    && item.passengersWithoutAmount === item.passengers
                    ? 'Sem valor'
                    : formatCents(item.amountCents),
                }))}
                maxValue={maxRouteAmount}
                formatValue={formatCents}
              />
            )}
          </section>

          <section className="report-panel">
            <div className="section-head">
              <SectionHeading
                label="Situação dos pagamentos"
                info="Passagens agrupadas pelo estado financeiro das reservas com data de viagem no período."
              >
                Situação dos pagamentos
              </SectionHeading>
            </div>
            {operationState.loading ? (
              <p className="dashboard-empty" role="status">Carregando situação das reservas...</p>
            ) : operationState.error ? (
              <p className="dashboard-empty">Dados indisponíveis.</p>
            ) : bookingStatuses.length === 0 ? (
              <p className="dashboard-empty">Nenhuma reserva no período.</p>
            ) : (
              <BreakdownChart
                items={bookingStatuses.map((item) => ({
                  label: item.label,
                  value: item.passengers,
                }))}
                maxValue={maxStatusPassengers}
                formatValue={(value) => `${value} passagens`}
              />
            )}
          </section>
        </div>

        <section className="report-panel dashboard-upcoming">
          <div className="section-head">
            <SectionHeading
              label="Próximas viagens"
              info="Saídas dos próximos 14 dias com vagas ocupadas, capacidade disponível e pagamentos pendentes."
            >
              Próximas viagens
            </SectionHeading>
          </div>
          {operationState.loading ? (
            <p className="dashboard-empty" role="status">Carregando próximas viagens...</p>
          ) : operationState.error ? (
            <p className="dashboard-empty">Dados indisponíveis.</p>
          ) : upcomingTrips.length === 0 ? (
            <p className="dashboard-empty">Não há reservas para as próximas duas semanas.</p>
          ) : (
            <div className="dashboard-upcoming-list">
              {upcomingTrips.map((trip) => (
                <article className="dashboard-upcoming-trip" key={trip.key}>
                  <div>
                    <strong>{formatDate(trip.date)} · {trip.departure.slice(0, 5)}</strong>
                    <span>{trip.route}</span>
                  </div>
                  <div className="dashboard-upcoming-trip__occupancy">
                    <strong>
                      {trip.capacity === null
                        ? `${trip.passengers} lugares ocupados`
                        : `${trip.passengers}/${trip.capacity} lugares`}
                    </strong>
                    {trip.pendingPassengers > 0 && (
                      <span>{trip.pendingPassengers} aguardando pagamento</span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>

      <DashboardBottomNavigation />
      <BrandFooter />
    </div>
  );
}

export default DashboardPage;
