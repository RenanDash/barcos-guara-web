import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import BrandFooter from '../components/BrandFooter';
import ManagementError from '../components/ManagementError';
import ManagerTopBar from '../components/ManagerTopBar';
import ManagerSidebar from '../components/ManagerSidebar';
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
  getManagerCustomerCounts,
  getPaidBookingsToRealize,
  getPaidPaymentFeeHistory,
  getPaidPaymentsByDateRange,
  getUpcomingBookings,
} from '../data/dashboardStorage';
import { getManagerCancellationRequests } from '../data/cancellationStorage';
import { MANAGER_SESSION_KEY } from '../data/managerAuth';
import { signOutManager } from '../data/supabaseData';
import {
  summarizePaidPayments,
  summarizePaidTripsToRealize,
  summarizePaymentsByType,
  summarizeUpcomingRevenue,
  getAvailableMercadoPagoFeeSummary,
  summarizeMercadoPagoFees,
  sumMercadoPagoFeeCents,
} from '../data/dashboardSummary';
import { summarizeMonthlyProfits } from '../data/monthlySales';
import {
  buildDashboardTrend,
  getDashboardPeriod,
  summarizeDashboardCancellations,
} from '../data/dashboardMetrics';

const currency = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});
const compactNumber = new Intl.NumberFormat('pt-BR', {
  notation: 'compact',
  maximumSignificantDigits: 2,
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

function formatCompactCents(cents) {
  return compactNumber.format(cents / 100);
}

function sumExpenseCents(expenses) {
  return expenses.reduce((total, expense) => (
    total + Math.round(Number(expense.amount) * 100)
  ), 0);
}

function countBookingsWithAmount(bookings) {
  return bookings.filter((booking) => (
    booking.payment_amount !== null
    && booking.payment_amount !== undefined
    && Number.isFinite(Number(booking.payment_amount))
  )).length;
}

function getMetricComparison(current, previous, mode = 'currency', higherIsBetter = true) {
  const difference = current - previous;
  const isPositive = difference > 0;
  const isNegative = difference < 0;
  const tone = isPositive
    ? (higherIsBetter ? 'positive' : 'negative')
    : isNegative
      ? (higherIsBetter ? 'negative' : 'positive')
      : 'neutral';
  if (previous === 0 && current !== 0) {
    return { label: 'Sem base no período anterior', tone: 'neutral', arrow: '•' };
  }
  const arrow = isPositive ? '↑' : isNegative ? '↓' : '→';
  let label;
  if (mode === 'count') {
    const change = previous > 0 ? ` (${((difference / previous) * 100).toFixed(1)}%)` : '';
    label = `${difference > 0 ? '+' : ''}${difference}${change} vs período anterior`;
  } else if (mode === 'percentage') {
    label = `${difference > 0 ? '+' : ''}${difference.toFixed(1)} p.p. vs período anterior`;
  } else if (previous < 0) {
    const sign = difference > 0 ? '+' : difference < 0 ? '−' : '';
    label = `${sign}${currency.format(Math.abs(difference) / 100)} vs período anterior (base negativa)`;
  } else {
    const change = previous === 0 ? 0 : (difference / previous) * 100;
    label = `${change > 0 ? '+' : ''}${change.toFixed(1)}% vs período anterior`;
  }
  return { label, tone, arrow };
}

function DashboardMetric({ label, value, detail, comparison, variant = 'neutral', icon }) {
  return (
    <article className={`dashboard-metric dashboard-metric--${variant}`}>
      <div className="dashboard-metric__top">
        <span className="dashboard-metric__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none">
            {icon}
          </svg>
        </span>
        <span>{label}</span>
      </div>
      <strong>{value}</strong>
      {detail && <small>{detail}</small>}
      {comparison && (
        <small className={`dashboard-metric__comparison dashboard-metric__comparison--${comparison.tone}`}>
          <span aria-hidden="true">{comparison.arrow}</span> {comparison.label}
        </small>
      )}
    </article>
  );
}

function DashboardBarChart({ items, series, formatValue, emptyLabel }) {
  const maxValue = Math.max(
    ...items.flatMap((item) => series.map((entry) => Math.abs(item[entry.key] ?? 0))),
    0,
  );
  if (items.length === 0) return <p className="dashboard-empty">{emptyLabel}</p>;

  return (
    <div className="dashboard-bar-chart" role="group" aria-label={emptyLabel}>
      {items.map((item) => (
        <div className="dashboard-bar-chart__group" key={item.key}>
          <div className="dashboard-bar-chart__bars">
            {series.map((entry) => {
              const value = item[entry.key] ?? 0;
              const height = maxValue > 0 ? Math.max((Math.abs(value) / maxValue) * 100, 2) : 2;
              return (
                <span
                  className={`dashboard-bar ${entry.className}${value < 0 ? ' is-negative' : ''}`}
                  key={entry.key}
                  style={{ height: `${height}%` }}
                  title={`${item.label} · ${entry.label}: ${formatValue(value)}`}
                  aria-label={`${item.label}, ${entry.label}: ${formatValue(value)}`}
                />
              );
            })}
          </div>
          <span>{item.label}</span>
        </div>
      ))}
    </div>
  );
}

function DashboardMarginChart({ items }) {
  const availableItems = items.filter((item) => item.marginPercentage !== null);
  if (availableItems.length === 0) {
    return <p className="dashboard-empty">Sem receita líquida para calcular a margem neste período.</p>;
  }

  const minimum = Math.min(...availableItems.map((item) => item.marginPercentage), 0);
  const maximum = Math.max(...availableItems.map((item) => item.marginPercentage), 0);
  const span = Math.max(maximum - minimum, 1);
  const points = availableItems.map((item, index) => ({
    ...item,
    x: availableItems.length === 1 ? 350 : 20 + (index / (availableItems.length - 1)) * 660,
    y: 145 - ((item.marginPercentage - minimum) / span) * 120,
  }));
  const pointList = points.map((point) => `${point.x},${point.y}`).join(' ');

  return (
    <div className="dashboard-margin-chart">
      <svg viewBox="0 0 700 170" role="img" aria-label="Evolução da margem de lucro">
        <line x1="20" y1="145" x2="680" y2="145" />
        <polyline points={pointList} />
        {points.map((point) => (
          <circle cx={point.x} cy={point.y} r="4" key={point.key}>
            <title>{point.label}: {point.marginPercentage.toFixed(1)}% de margem</title>
          </circle>
        ))}
      </svg>
      <div className="dashboard-margin-chart__labels">
        {points.filter((_, index) => (
          points.length <= 8
          || index === 0
          || index === points.length - 1
          || index % Math.ceil(points.length / 6) === 0
        )).map((point) => (
          <span key={point.key}>
            {point.label}<strong>{point.marginPercentage.toFixed(1)}%</strong>
          </span>
        ))}
      </div>
    </div>
  );
}

function BreakdownChart({ items, maxValue, formatValue, orientation = 'horizontal' }) {
  const isVertical = orientation === 'vertical';

  return (
    <div className={`dashboard-breakdown${isVertical ? ' dashboard-breakdown--vertical' : ''}`}>
      {items.map((item) => {
        const percentage = maxValue > 0 ? (item.value / maxValue) * 100 : 0;
        const displayValue = item.displayValue ?? formatValue(item.value);

        if (isVertical) {
          return (
            <div className="dashboard-breakdown__column" key={item.label}>
              <strong>{displayValue}</strong>
              <div
                className="dashboard-breakdown__track"
                role="progressbar"
                aria-label={item.label}
                aria-valuemin={0}
                aria-valuemax={maxValue}
                aria-valuenow={item.value}
              >
                <span style={{ height: `${percentage}%` }} />
              </div>
              <span className="dashboard-breakdown__column-label">{item.label}</span>
            </div>
          );
        }

        return (
          <div className="dashboard-breakdown__item" key={item.label}>
            <div className="dashboard-breakdown__label">
              <span>{item.label}</span>
              <strong>{displayValue}</strong>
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

function MonthlyProfitPanel({ state }) {
  const itemsWithFinancialData = state.items.filter((item) => (
    item.passengers > 0
    || item.revenueCents !== 0
    || item.totalExpenseCents !== 0
    || item.feeUnavailableTransactions > 0
  ));
  const maxAbsProfit = Math.max(...itemsWithFinancialData.map((item) => Math.abs(item.profitCents)), 0);

  return (
    <section className="report-panel">
      <div className="section-head">
        <SectionHeading
          label="Lucro operacional por mês (estimado)"
          info="Receita confirmada líquida das devoluções registradas, menos despesas pontuais, recorrências estimadas e tarifas do Mercado Pago nos últimos 12 meses."
        >
          Lucro por mês
        </SectionHeading>
      </div>
      <p className="dashboard-payment-report__period">
        Últimos 12 meses · mês atual até hoje · valores em reais
      </p>
      {state.error ? (
        <ManagementError message={`Não foi possível calcular o lucro mensal: ${state.error}`} />
      ) : state.loading ? (
        <p className="dashboard-empty" role="status">Calculando lucro mensal...</p>
      ) : itemsWithFinancialData.length === 0 ? (
        <p className="dashboard-empty">Nenhum dado financeiro nos últimos 12 meses.</p>
      ) : (
        <div className="dashboard-monthly-chart" role="group" aria-label="Lucro estimado por mês">
          {itemsWithFinancialData.map((item) => {
            const profit = formatCents(item.profitCents);
            const revenue = formatCents(item.revenueCents);
            const expenses = formatCents(item.totalExpenseCents);
            const details = `${item.label}: lucro ${profit}; receita ${revenue}; despesas e taxas ${expenses}`;
            const monthLabel = new Intl.DateTimeFormat('pt-BR', {
              month: 'short',
              timeZone: 'UTC',
            }).format(new Date(`${item.month}-15T12:00:00Z`)).replace('.', '');

            return (
              <div
                className="dashboard-monthly-chart__item"
                key={item.month}
                role="img"
                title={details}
                aria-label={details}
              >
                <strong className={item.profitCents < 0 ? 'is-negative' : undefined}>
                  {formatCompactCents(item.profitCents)}
                </strong>
                <div className="dashboard-monthly-chart__plot" aria-hidden="true">
                  <span
                    className={`dashboard-monthly-chart__bar${item.profitCents < 0 ? ' is-negative' : ''}`}
                    style={{
                      height: `${maxAbsProfit ? (Math.abs(item.profitCents) / maxAbsProfit) * 100 : 0}%`,
                    }}
                  />
                </div>
                <span className="dashboard-monthly-chart__label" title={item.label}>
                  {monthLabel}
                </span>
              </div>
            );
          })}
        </div>
      )}
      {!state.loading && !state.error && (
        <>
          <p className="dashboard-chart-note">
            Verde indica lucro e vermelho, prejuízo. Meses sem dados são ocultados. Devoluções confirmadas reduzem a receita no mês da devolução. Pagamentos sem data não são atribuídos; impostos e custos não cadastrados ficam de fora.
          </p>
          {state.items.some((item) => item.passengersWithoutAmount > 0) && (
            <p className="dashboard-chart-note">
              Pagamentos sem valor registrado não entram na receita mensal.
            </p>
          )}
          {state.items.some((item) => item.feeUnavailableTransactions > 0) && (
            <p className="dashboard-chart-note">
              Alguns pagamentos não têm dados suficientes para calcular a tarifa.
            </p>
          )}
        </>
      )}
    </section>
  );
}

function exportDashboardCsv(trend, dateRange) {
  const rows = [
    ['Data/período', 'Receita líquida', 'Despesas e taxas', 'Lucro líquido', 'Vendas', 'Cancelamentos', 'Reembolsos', 'Margem'],
    ...trend.map((item) => [
      item.label,
      (item.netRevenueCents / 100).toFixed(2),
      (item.totalExpenses / 100).toFixed(2),
      (item.profitCents / 100).toFixed(2),
      item.sales,
      item.cancellations,
      (item.refundCents / 100).toFixed(2),
      item.marginPercentage === null ? '' : `${item.marginPercentage.toFixed(2)}%`,
    ]),
  ];
  const csv = `\uFEFF${rows.map((row) => row.map((value) => (
    `"${String(value).replaceAll('"', '""')}"`
  )).join(';')).join('\r\n')}`;
  const file = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = `dashboard-${dateRange.startDate}-${dateRange.endDate}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function DashboardPage({ client, onLogout }) {
  const navigate = useNavigate();
  const [logoutError, setLogoutError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const today = useMemo(() => getSaoPauloDateKey(), []);
  const [preset, setPreset] = useState('current-month');
  const [dateRange, setDateRange] = useState(() => getDashboardPeriod('current-month', today));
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
  const [forecastDays, setForecastDays] = useState(30);
  const [upcomingRevenueState, setUpcomingRevenueState] = useState({
    bookings: [],
    error: '',
    loading: true,
  });
  const [feeHistoryState, setFeeHistoryState] = useState({
    summary: null,
    error: '',
    loading: true,
  });
  const feeHistorySummary = getAvailableMercadoPagoFeeSummary(feeHistoryState);
  const feeHistoryUnavailable = !feeHistoryState.loading && !feeHistorySummary;
  const [expenseState, setExpenseState] = useState({
    expenses: [],
    error: '',
    loading: true,
  });
  const [monthlyState, setMonthlyState] = useState({
    items: [],
    error: '',
    loading: true,
  });
  const [cancellationState, setCancellationState] = useState({
    items: [],
    error: '',
    loading: true,
  });
  const [customerState, setCustomerState] = useState({
    current: null,
    previous: null,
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
    refreshKey,
  ]);

  useEffect(() => {
    let active = true;
    setCustomerState((current) => ({ ...current, loading: true, error: '' }));
    Promise.all([
      getManagerCustomerCounts(client.slug, dateRange.startDate, dateRange.endDate),
      getManagerCustomerCounts(client.slug, previousRange.startDate, previousRange.endDate),
    ])
      .then(([current, previous]) => {
        if (active) setCustomerState({ current, previous, error: '', loading: false });
      })
      .catch((error) => {
        if (active) {
          setCustomerState({
            current: null,
            previous: null,
            error: error.message,
            loading: false,
          });
        }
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
    refreshKey,
  ]);

  useEffect(() => {
    let active = true;
    getPaidPaymentFeeHistory(client.slug)
      .then((bookings) => {
        if (active) {
          setFeeHistoryState({
            summary: summarizeMercadoPagoFees(bookings),
            error: '',
            loading: false,
          });
        }
      })
      .catch((error) => {
        if (active) {
          setFeeHistoryState({
            summary: null,
            error: error instanceof Error && error.message
              ? error.message
              : 'Não foi possível consultar as taxas do Mercado Pago.',
            loading: false,
          });
        }
      });

    return () => {
      active = false;
    };
  }, [client.slug, refreshKey]);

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
  }, [client.slug, today, refreshKey]);

  useEffect(() => {
    let active = true;
    setUpcomingRevenueState((current) => ({ ...current, loading: true, error: '' }));
    getUpcomingBookings(client.slug, today, forecastDays - 1)
      .then((bookings) => {
        if (active) setUpcomingRevenueState({ bookings, error: '', loading: false });
      })
      .catch((error) => {
        if (active) {
          setUpcomingRevenueState({ bookings: [], error: error.message, loading: false });
        }
      });

    return () => {
      active = false;
    };
  }, [client.slug, today, forecastDays, refreshKey]);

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
  }, [client.slug, refreshKey]);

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
  }, [client.slug, refreshKey]);

  useEffect(() => {
    let active = true;
    getManagerCancellationRequests(client.slug)
      .then((items) => {
        if (active) setCancellationState({ items, error: '', loading: false });
      })
      .catch((error) => {
        if (active) {
          setCancellationState({ items: [], error: error.message, loading: false });
        }
      });

    return () => {
      active = false;
    };
  }, [client.slug, refreshKey]);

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
  const recordedExpenseTotal = sumExpenseCents(expenseOccurrences);
  const previousRecordedExpenseTotal = sumExpenseCents(previousExpenseOccurrences);
  const mercadoPagoFeeTotal = sumMercadoPagoFeeCents(paymentState.current);
  const previousMercadoPagoFeeTotal = sumMercadoPagoFeeCents(paymentState.previous);
  const expenseTotal = recordedExpenseTotal + mercadoPagoFeeTotal;
  const previousExpenseTotal = previousRecordedExpenseTotal + previousMercadoPagoFeeTotal;
  const paymentSummary = summarizePaidPayments(paymentState.current);
  const previousPaymentSummary = summarizePaidPayments(paymentState.previous);
  const cancellationSummary = summarizeDashboardCancellations(
    cancellationState.items,
    dateRange.startDate,
    dateRange.endDate,
  );
  const previousCancellationSummary = summarizeDashboardCancellations(
    cancellationState.items,
    previousRange.startDate,
    previousRange.endDate,
  );
  const previousRefundCents = previousCancellationSummary.refundedCents;
  const currentNetRevenueCents = paymentSummary.amountCents - cancellationSummary.refundedCents;
  const previousNetRevenueCents = previousPaymentSummary.amountCents - previousRefundCents;
  const currentNetProfitCents = currentNetRevenueCents - expenseTotal;
  const previousNetProfitCents = previousNetRevenueCents - previousExpenseTotal;
  const currentBookingsWithAmount = countBookingsWithAmount(paymentState.current);
  const previousBookingsWithAmount = countBookingsWithAmount(paymentState.previous);
  const currentAverageTicketCents = currentBookingsWithAmount
    ? Math.round(paymentSummary.amountCents / currentBookingsWithAmount)
    : 0;
  const previousAverageTicketCents = previousBookingsWithAmount
    ? Math.round(previousPaymentSummary.amountCents / previousBookingsWithAmount)
    : 0;
  const currentMargin = currentNetRevenueCents > 0
    ? (currentNetProfitCents / currentNetRevenueCents) * 100
    : null;
  const previousMargin = previousNetRevenueCents > 0
    ? (previousNetProfitCents / previousNetRevenueCents) * 100
    : null;
  const trendItems = buildDashboardTrend({
    payments: paymentState.current,
    expenses: expenseOccurrences,
    cancellations: cancellationState.items,
    startDate: dateRange.startDate,
    endDate: dateRange.endDate,
  });
  const datedPaymentsByType = summarizePaymentsByType(paymentState.current);
  const paidTripsToRealize = summarizePaidTripsToRealize(paidTripsToRealizeState.bookings);
  const upcomingRevenue = summarizeUpcomingRevenue(upcomingRevenueState.bookings);
  const paidBookingsToday = paidTripsToRealizeState.bookings.filter(
    (booking) => booking.travel_date === today && booking.payment_status === 'paid',
  );
  const paidTripsToday = new Set(paidBookingsToday.map((booking) => [
    booking.trip_kind,
    booking.trip_id,
    booking.travel_date,
    booking.departure,
    booking.route,
  ].join('|'))).size;
  const paidPassengersToday = paidBookingsToday.reduce(
    (total, booking) => total + (Number(booking.passengers) || 0),
    0,
  );
  const expenseByCategory = EXPENSE_CATEGORIES.map((category) => {
    const recordedExpenses = sumExpenseCents(
      expenseOccurrences.filter((expense) => expense.category === category.value),
    );
    return {
      label: category.label,
      value: recordedExpenses + (category.value === 'taxas' ? mercadoPagoFeeTotal : 0),
    };
  }).filter((category) => category.value > 0);
  const maxPaymentAmount = Math.max(...datedPaymentsByType.map((item) => item.amountCents), 0);
  const maxExpenseAmount = Math.max(...expenseByCategory.map((item) => item.value), 0);
  const monthlyProfitItems = useMemo(() => {
    if (monthlyState.items.length === 0) return [];

    const firstDate = `${monthlyState.items[0].month}-01`;
    const lastMonth = monthlyState.items[monthlyState.items.length - 1].month;
    const [lastYearNumber, lastMonthNumber] = lastMonth.split('-').map(Number);
    const lastMonthEnd = new Date(Date.UTC(lastYearNumber, lastMonthNumber, 0))
      .toISOString()
      .slice(0, 10);
    const lastDate = today < lastMonthEnd ? today : lastMonthEnd;
    const expensesByMonth = new Map();
    getExpenseOccurrences(expenseState.expenses, firstDate, lastDate).forEach((expense) => {
      const month = expense.occurrenceDate.slice(0, 7);
      expensesByMonth.set(
        month,
        (expensesByMonth.get(month) ?? 0) + Math.round(Number(expense.amount) * 100),
      );
    });

    const monthlySalesAfterRefunds = monthlyState.items.map((item) => {
      const monthStart = `${item.month}-01`;
      const [year, month] = item.month.split('-').map(Number);
      const monthEnd = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
      const monthLastDate = today < monthEnd ? today : monthEnd;
      const refundCents = summarizeDashboardCancellations(
        cancellationState.items,
        monthStart,
        monthLastDate,
      ).refundedCents;
      return { ...item, revenueCents: item.revenueCents - refundCents };
    });

    return summarizeMonthlyProfits(monthlySalesAfterRefunds, expensesByMonth);
  }, [monthlyState.items, expenseState.expenses, cancellationState.items, today]);
  const hasIncompleteMonthlyRefunds = monthlyState.items.some((item) => {
    const monthStart = `${item.month}-01`;
    const [year, month] = item.month.split('-').map(Number);
    const monthEnd = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
    const monthLastDate = today < monthEnd ? today : monthEnd;
    return summarizeDashboardCancellations(
      cancellationState.items,
      monthStart,
      monthLastDate,
    ).refundAmountsUnavailable > 0;
  });
  const monthlyProfitState = {
    items: monthlyProfitItems,
    loading: monthlyState.loading || expenseState.loading || cancellationState.loading,
    error: monthlyState.error
      || expenseState.error
      || cancellationState.error
      || (hasIncompleteMonthlyRefunds
        ? 'Há devoluções concluídas sem valor efetivamente registrado.'
        : ''),
  };
  const netResult = currentNetProfitCents;
  const customRange = preset === 'custom';

  const selectPreset = (nextPreset) => {
    setPreset(nextPreset);
    if (nextPreset !== 'custom') setDateRange(getDashboardPeriod(nextPreset, today));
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

  const dateRangeValid = Boolean(
    dateRange.startDate
    && dateRange.endDate
    && dateRange.startDate <= dateRange.endDate,
  );
  const dataReady = dateRangeValid
    && !paymentState.loading
    && !paymentState.error
    && !expenseState.loading
    && !expenseState.error
    && !cancellationState.loading
    && !cancellationState.error
    && cancellationSummary.refundAmountsUnavailable === 0
    && previousCancellationSummary.refundAmountsUnavailable === 0;
  const loadingDashboard = paymentState.loading || expenseState.loading || cancellationState.loading;
  const unavailableDashboard = Boolean(
    !dateRangeValid
    || paymentState.error
    || expenseState.error
    || cancellationState.error
    || cancellationSummary.refundAmountsUnavailable > 0
    || previousCancellationSummary.refundAmountsUnavailable > 0,
  );
  const metricValue = (value) => (
    loadingDashboard ? 'Carregando' : unavailableDashboard ? 'Indisponível' : value
  );
  const comparisonFor = (current, previous, mode, higherIsBetter) => (
    dataReady && current !== null && previous !== null
      ? getMetricComparison(current, previous, mode, higherIsBetter)
      : null
  );
  const dateRangeLabel = dateRange.startDate && dateRange.endDate
    ? formatPeriod(dateRange)
    : 'Selecione as duas datas';
  const handleLogout = async () => {
    setLogoutError('');
    try {
      await signOutManager();
      sessionStorage.removeItem(MANAGER_SESSION_KEY);
      onLogout();
      navigate('/login', { replace: true });
    } catch (error) {
      setLogoutError(error.message);
    }
  };
  const dashboardMetrics = [
    {
      label: 'Operação',
      value: paidTripsToRealizeState.loading
        ? 'Carregando'
        : paidTripsToRealizeState.error
          ? 'Indisponível'
          : `${paidTripsToRealize.trips} ${paidTripsToRealize.trips === 1 ? 'viagem' : 'viagens'}`,
      detail: paidTripsToRealizeState.error
        ? 'Não foi possível consultar as viagens.'
        : `${paidTripsToRealize.passengers} passagens pagas a realizar · ${formatCents(paidTripsToRealize.amountCents)}`,
      variant: 'operation',
      icon: <><path d="M3 16h18l-2.5 4h-13L3 16Z" /><path d="M12 16V4l7 7h-7" /><path d="M5 13h3" /></>,
    },
    {
      label: 'Viagens de hoje',
      value: paidTripsToRealizeState.loading
        ? 'Carregando'
        : paidTripsToRealizeState.error
          ? 'Indisponível'
          : String(paidTripsToday),
      detail: paidTripsToRealizeState.error
        ? 'Não foi possível consultar as reservas pagas.'
        : `${paidPassengersToday} passageiros com pagamento confirmado`,
      variant: 'sales',
      icon: <><path d="m3 16 2.2 4h13.6l2.2-4-9-5-9 5Z" /><path d="M12 11V4m-3 3 3-3 3 3" /></>,
    },
    {
      label: 'Taxas acumuladas MP',
      value: feeHistoryState.loading
        ? 'Carregando'
        : feeHistoryUnavailable
          ? 'Indisponível'
          : formatCents(feeHistorySummary.reportedCents + feeHistorySummary.estimatedCents),
      detail: feeHistoryState.loading
        ? 'Consultando taxas...'
        : feeHistoryUnavailable
          ? 'Não foi possível consultar as taxas.'
          : `${formatCents(feeHistorySummary.reportedCents)} informadas · ${formatCents(feeHistorySummary.estimatedCents)} estimadas`,
      variant: 'fees',
      icon: <><circle cx="12" cy="12" r="9" /><path d="M12 7v10" /><path d="M15 9.5c0-1-1.3-1.8-3-1.8S9 8.5 9 9.5s1.3 1.7 3 2 3 1 3 2-1.3 1.8-3 1.8-3-.8-3-1.8" /></>,
    },
    {
      label: 'Receita líquida',
      value: metricValue(formatCents(currentNetRevenueCents)),
      detail: metricValue(`Recebida ${formatCents(paymentSummary.amountCents)} · devolvida ${formatCents(cancellationSummary.refundedCents)}`),
      comparison: comparisonFor(
        currentNetRevenueCents,
        previousNetRevenueCents,
        'currency',
        true,
      ),
      variant: 'revenue',
      icon: <><path d="M12 2v20M17 6.5c0-1.4-1.8-2.5-4-2.5s-4 1.1-4 2.5 1.4 2.2 4 2.7 4 1.3 4 2.8-1.8 2.5-4 2.5-4-1.1-4-2.5" /></>,
    },
    {
      label: 'Lucro líquido estimado',
      value: metricValue(formatCents(netResult)),
      detail: metricValue('Receita líquida menos despesas e taxas cadastradas.'),
      comparison: comparisonFor(currentNetProfitCents, previousNetProfitCents, 'currency', true),
      variant: currentNetProfitCents < 0 ? 'loss' : 'profit',
      icon: <><path d="M4 19V5m0 14h16" /><path d="m7 15 4-4 3 2 5-6" /></>,
    },
    {
      label: 'Despesas',
      value: metricValue(formatCents(recordedExpenseTotal)),
      detail: metricValue('Despesas cadastradas no período'),
      comparison: comparisonFor(recordedExpenseTotal, previousRecordedExpenseTotal, 'currency', false),
      variant: 'expenses',
      icon: <><path d="M5 12h14" /><path d="M12 5v14" /></>,
    },
    {
      label: 'Reservas confirmadas',
      value: metricValue(String(paymentSummary.bookings)),
      detail: metricValue(`${paymentSummary.passengers} passagens pagas no período`),
      comparison: comparisonFor(paymentSummary.bookings, previousPaymentSummary.bookings, 'count', true),
      variant: 'sales',
      icon: <><path d="M4 5h16v14H4z" /><path d="M8 9h8M8 13h5" /></>,
    },
    {
      label: 'Cancelamentos',
      value: metricValue(String(cancellationSummary.completed)),
      detail: metricValue(`${formatCents(cancellationSummary.refundedCents)} devolvidos · ${cancellationSummary.pending} pendentes`),
      comparison: comparisonFor(
        cancellationSummary.completed,
        previousCancellationSummary.completed,
        'count',
        false,
      ),
      variant: 'cancellations',
      icon: <><path d="M4 12a8 8 0 1 0 2.3-5.7L4 8.5" /><path d="M4 4v4.5h4.5" /><path d="m9 9 6 6m0-6-6 6" /></>,
    },
    {
      label: 'Reembolsos realizados',
      value: metricValue(formatCents(cancellationSummary.refundedCents)),
      detail: metricValue(`${cancellationSummary.completed} cancelamentos concluídos no período.`),
      comparison: comparisonFor(
        cancellationSummary.refundedCents,
        previousCancellationSummary.refundedCents,
        'currency',
        false,
      ),
      variant: 'cancellations',
      icon: <><path d="M4 12a8 8 0 1 0 2.3-5.7L4 8.5" /><path d="M4 4v4.5h4.5M12 8v8m-3-3 3 3 3-3" /></>,
    },
    {
      label: 'Ticket médio',
      value: metricValue(formatCents(currentAverageTicketCents)),
      detail: metricValue('Valor médio por venda confirmada.'),
      comparison: comparisonFor(
        currentAverageTicketCents,
        previousAverageTicketCents,
        'currency',
        true,
      ),
      variant: 'ticket',
      icon: <><path d="M4 5h16v14H4z" /><path d="M8 9h8M8 13h8M8 16h4" /></>,
    },
    {
      label: 'Margem de lucro',
      value: metricValue(currentMargin === null ? '—' : `${currentMargin.toFixed(1)}%`),
      detail: metricValue('Lucro líquido estimado ÷ receita líquida.'),
      comparison: comparisonFor(currentMargin, previousMargin, 'percentage', true),
      variant: 'margin',
      icon: <><path d="M4 18 18 4" /><circle cx="7" cy="7" r="3" /><circle cx="17" cy="17" r="3" /></>,
    },
    {
      label: 'Clientes novos',
      value: customerState.loading
        ? 'Carregando'
        : customerState.error
          ? 'Indisponível'
          : String(customerState.current.newCustomers),
      detail: customerState.error
        ? 'Não foi possível calcular os clientes novos.'
        : 'Primeiro pagamento confirmado no período (por email).',
      comparison: !customerState.loading
        && !customerState.error
        && customerState.current
        && customerState.previous
        ? getMetricComparison(
          customerState.current.newCustomers,
          customerState.previous.newCustomers,
          'count',
          true,
        )
        : null,
      variant: 'customers',
      icon: <><circle cx="9" cy="8" r="3" /><path d="M3 20v-1a6 6 0 0 1 12 0v1" /><path d="M16 5.2a3 3 0 0 1 0 5.6M18 14a5 5 0 0 1 3 4.6V20" /></>,
    },
    {
      label: 'Clientes recorrentes',
      value: customerState.loading
        ? 'Carregando'
        : customerState.error
          ? 'Indisponível'
          : String(customerState.current.returningCustomers),
      detail: customerState.error
        ? 'Não foi possível calcular os clientes recorrentes.'
        : 'Já tinham pago antes e voltaram a pagar no período (por email).',
      comparison: !customerState.loading
        && !customerState.error
        && customerState.current
        && customerState.previous
        ? getMetricComparison(
          customerState.current.returningCustomers,
          customerState.previous.returningCustomers,
          'count',
          true,
        )
        : null,
      variant: 'customers',
      icon: <><path d="M17 2l4 4-4 4" /><path d="M3 11V9a3 3 0 0 1 3-3h15" /><path d="M7 22l-4-4 4-4" /><path d="M21 13v2a3 3 0 0 1-3 3H3" /></>,
    },
  ];
  const attentionItems = [
    !cancellationState.loading
      && !cancellationState.error
      && cancellationSummary.pending > 0
      ? {
        key: 'pending-refunds',
        label: `${cancellationSummary.pending} solicitações de cancelamento ou reembolso aguardam ação no período selecionado.`,
        to: '/gerenciamento?section=cancellation',
        action: 'Revisar solicitações',
      }
      : null,
    !paidTripsToRealizeState.loading
      && !paidTripsToRealizeState.error
      && paidTripsToRealize.trips > 0
      ? {
        key: 'upcoming-trips',
        label: `${paidTripsToRealize.trips} viagens futuras têm pagamentos confirmados.`,
        to: '/gerenciamento?section=trips',
        action: 'Ver viagens',
      }
      : null,
  ].filter(Boolean);

  return (
    <div className="app-shell manager-app-shell">
      <ManagerTopBar client={client} onLogout={handleLogout} />
      <div className="manager-shell manager-shell--dashboard">
          <ManagerSidebar client={client} onLogout={handleLogout} />
          <main className="container reports-page dashboard-page manager-content">
          {logoutError && <ManagementError message={`Não foi possível sair da conta: ${logoutError}`} />}
          <div className="reports-page__title" id="dashboard-overview">
            <div>
              <span className="dashboard-eyebrow">{client.name}</span>
              <SectionHeading
                as="h1"
                label={`Visão geral de ${client.name}`}
                info="Indicadores financeiros e operacionais calculados a partir dos pagamentos confirmados, despesas cadastradas e devoluções registradas."
              >
                Visão geral
              </SectionHeading>
              <p>{dateRangeLabel}</p>
            </div>
            <div className="dashboard-actions">
              <button
                className="button button--secondary"
                type="button"
                onClick={() => setRefreshKey((current) => current + 1)}
                disabled={
                  paymentState.loading
                  || expenseState.loading
                  || cancellationState.loading
                  || customerState.loading
                  || feeHistoryState.loading
                  || paidTripsToRealizeState.loading
                  || upcomingRevenueState.loading
                  || monthlyState.loading
                }
              >
                Atualizar
              </button>
              <button
                className="button button--secondary"
                type="button"
                disabled={!dataReady}
                onClick={() => exportDashboardCsv(trendItems, dateRange)}
              >
                Exportar CSV
              </button>
              <button
                className="button button--secondary dashboard-print-button"
                type="button"
                onClick={() => window.print()}
              >
                Salvar PDF
              </button>
            </div>
          </div>

        <section className="report-panel dashboard-filters" aria-label="Período do dashboard">
          <div className="dashboard-period-presets" role="group" aria-label="Períodos rápidos">
            {[
              { value: 'today', label: 'Hoje' },
              { value: 'last-7-days', label: 'Últimos 7 dias' },
              { value: 'last-30-days', label: 'Últimos 30 dias' },
              { value: 'current-month', label: 'Este mês' },
              { value: 'previous-month', label: 'Mês anterior' },
              { value: 'current-year', label: 'Este ano' },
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
                  required
                  onChange={(event) => updateDate('startDate', event.target.value)}
                />
              </label>
              <label>
                Data final
                <input
                  type="date"
                  value={dateRange.endDate}
                  min={dateRange.startDate || undefined}
                  required
                  onChange={(event) => updateDate('endDate', event.target.value)}
                />
              </label>
            </div>
          )}
          <p className="dashboard-period">
            Comparação: período imediatamente anterior de mesma duração.
          </p>
        </section>
        {!dateRangeValid && (
          <p className="dashboard-data-notice" role="status">
            Selecione uma data inicial e final válida para carregar o dashboard.
          </p>
        )}

        {(paymentState.error || expenseState.error || feeHistoryUnavailable || paidTripsToRealizeState.error
          || monthlyState.error || cancellationState.error) && (
          <div className="dashboard-errors">
            {paymentState.error && (
              <ManagementError message={`Não foi possível carregar os pagamentos: ${paymentState.error}`} />
            )}
            {feeHistoryUnavailable && (
              <ManagementError message={`Não foi possível carregar o acumulado das taxas do Mercado Pago: ${feeHistoryState.error || 'dados indisponíveis'}`} />
            )}
            {expenseState.error && (
              <ManagementError message={`Não foi possível carregar as despesas: ${expenseState.error}`} />
            )}
            {paidTripsToRealizeState.error && (
              <ManagementError message={`Não foi possível carregar as viagens pagas a realizar: ${paidTripsToRealizeState.error}`} />
            )}
            {monthlyState.error && (
              <ManagementError message={`Não foi possível carregar o histórico mensal: ${monthlyState.error}`} />
            )}
            {cancellationState.error && (
              <ManagementError message={`Não foi possível carregar os cancelamentos: ${cancellationState.error}`} />
            )}
            {!cancellationState.loading
              && !cancellationState.error
              && (cancellationSummary.refundAmountsUnavailable > 0
                || previousCancellationSummary.refundAmountsUnavailable > 0) && (
                <ManagementError message="Há reembolsos concluídos sem valor efetivamente registrado. Os indicadores financeiros foram suspensos para evitar totais incorretos." />
            )}
          </div>
        )}

        <section className="dashboard-summary-grid" aria-label="Resumo do dashboard">
          {dashboardMetrics.map((metric) => (
            <DashboardMetric {...metric} key={metric.label} />
          ))}
        </section>

        <section className="manager-attention-panel" aria-labelledby="manager-attention-title">
          <div className="manager-attention-panel__heading">
            <div>
              <span className="manager-eyebrow">OPERAÇÃO</span>
              <h2 id="manager-attention-title">Atenção necessária</h2>
            </div>
            <p>Alertas baseados nos registros disponíveis para a empresa.</p>
          </div>
          {cancellationState.loading || paidTripsToRealizeState.loading ? (
            <p role="status">Verificando solicitações e próximas viagens...</p>
          ) : attentionItems.length > 0 ? (
            <ul className="manager-attention-list">
              {attentionItems.map((item) => (
                <li key={item.key}>
                  <span>{item.label}</span>
                  <Link to={item.to}>{item.action} <span aria-hidden="true">→</span></Link>
                </li>
              ))}
            </ul>
          ) : cancellationState.error || paidTripsToRealizeState.error ? (
            <p>Não foi possível verificar todas as fontes de atenção. Consulte os erros de carregamento abaixo.</p>
          ) : (
            <p>Nenhum item de atenção foi identificado nas fontes consultadas para este período.</p>
          )}
        </section>

        <section className="manager-forecast-panel" aria-labelledby="manager-forecast-title">
          <div className="manager-forecast-panel__heading">
            <div>
              <span className="manager-eyebrow">PREVISÃO</span>
              <h2 id="manager-forecast-title">Faturamento das viagens futuras</h2>
              <p>Valores de reservas futuras; pagamentos pendentes não entram como receita recebida.</p>
            </div>
            <label>
              Horizonte
              <select
                value={forecastDays}
                onChange={(event) => setForecastDays(Number(event.target.value))}
              >
                <option value={30}>Próximos 30 dias</option>
                <option value={90}>Próximos 90 dias</option>
                <option value={365}>Próximos 12 meses</option>
              </select>
            </label>
          </div>
          {upcomingRevenueState.loading ? (
            <p role="status">Calculando reservas futuras...</p>
          ) : upcomingRevenueState.error ? (
            <ManagementError message={`Não foi possível calcular a previsão: ${upcomingRevenueState.error}`} />
          ) : (
            <>
              <div className="manager-forecast-metrics">
                <article>
                  <span>Já recebido</span>
                  <strong>{formatCents(upcomingRevenue.paidCents)}</strong>
                  <small>{upcomingRevenue.paidBookings} reservas pagas</small>
                </article>
                <article>
                  <span>Pendente de pagamento</span>
                  <strong>{formatCents(upcomingRevenue.pendingCents)}</strong>
                  <small>{upcomingRevenue.pendingBookings} reservas ativas aguardando pagamento</small>
                </article>
                <article>
                  <span>Projeção registrada</span>
                  <strong>{formatCents(upcomingRevenue.paidCents + upcomingRevenue.pendingCents)}</strong>
                  <small>Recebido + pendente ativo neste horizonte</small>
                </article>
              </div>
              {(upcomingRevenue.paidAmountsUnavailable > 0
                || upcomingRevenue.pendingAmountsUnavailable > 0) && (
                <p className="manager-forecast-panel__notice" role="status">
                  Há reservas sem valor informado. A projeção mostra apenas valores conhecidos (
                  {upcomingRevenue.paidAmountsUnavailable} pagas e{' '}
                  {upcomingRevenue.pendingAmountsUnavailable} pendentes sem valor).
                </p>
              )}
              <p className="manager-forecast-panel__footnote">
                A projeção não é garantia de recebimento: pagamentos pendentes podem expirar ou ser cancelados.
              </p>
            </>
          )}
        </section>

        {customerState.error && (
          <ManagementError
            message={`Não foi possível carregar o resumo de clientes: ${customerState.error}`}
          />
        )}

        {!paymentState.loading && !paymentState.error && paymentSummary.passengersWithoutAmount > 0 && (
          <p className="dashboard-data-notice" role="status">
            {paymentSummary.passengersWithoutAmount} passagens pagas no período não têm valor registrado;
            {' '}elas contam na quantidade, mas não na receita nem no ticket médio.
          </p>
        )}

        <section className="report-panel dashboard-finance-panel" id="dashboard-finance">
          <div className="section-head">
            <SectionHeading
              label="Receita, despesas e lucro"
              info="A receita líquida desconta devoluções confirmadas. O lucro estimado também desconta despesas cadastradas e tarifas do Mercado Pago."
            >
              Evolução financeira
            </SectionHeading>
          </div>
          <div className="dashboard-legend" aria-label="Legenda do gráfico financeiro">
            <span><i className="dashboard-legend__revenue" /> Receita líquida</span>
            <span><i className="dashboard-legend__expenses" /> Despesas e taxas</span>
            <span><i className="dashboard-legend__profit" /> Lucro líquido</span>
          </div>
          {loadingDashboard ? (
            <p className="dashboard-empty" role="status">Carregando evolução financeira...</p>
          ) : unavailableDashboard ? (
            <p className="dashboard-empty">Não foi possível compor o gráfico com todos os dados financeiros.</p>
          ) : (
            <DashboardBarChart
              items={trendItems}
              series={[
                { key: 'netRevenueCents', label: 'Receita líquida', className: 'dashboard-bar--revenue' },
                { key: 'totalExpenses', label: 'Despesas e taxas', className: 'dashboard-bar--expenses' },
                { key: 'profitCents', label: 'Lucro líquido', className: 'dashboard-bar--profit' },
              ]}
              formatValue={formatCents}
              emptyLabel="Evolução financeira do período"
            />
          )}
          <p className="dashboard-chart-note">
            Valores negativos aparecem em vermelho. Passe o cursor sobre as barras para consultar os valores.
          </p>
        </section>

        <div className="reports-grid">
          <section className="report-panel" id="dashboard-sales">
            <div className="section-head">
              <SectionHeading
                label="Vendas e solicitações de cancelamento"
                info="Vendas contam reservas com pagamento confirmado; cancelamentos contam solicitações concluídas, e pendentes são exibidos separadamente."
              >
                Vendas e cancelamentos
              </SectionHeading>
            </div>
            {loadingDashboard ? (
              <p className="dashboard-empty" role="status">Carregando vendas e cancelamentos...</p>
            ) : unavailableDashboard ? (
              <p className="dashboard-empty">Dados indisponíveis.</p>
            ) : (
              <DashboardBarChart
                items={trendItems}
                series={[
                  { key: 'sales', label: 'Vendas', className: 'dashboard-bar--revenue' },
                  { key: 'cancellations', label: 'Cancelamentos concluídos', className: 'dashboard-bar--cancelled' },
                  { key: 'pendingCancellations', label: 'Devoluções pendentes', className: 'dashboard-bar--pending' },
                ]}
                formatValue={(value) => `${value} ${value === 1 ? 'registro' : 'registros'}`}
                emptyLabel="Vendas e cancelamentos do período"
              />
            )}
          </section>

          <section className="report-panel" id="dashboard-expenses">
            <div className="section-head">
              <SectionHeading
                label="Despesas por categoria"
                info="Despesas cadastradas no período e tarifas reais ou estimadas do Mercado Pago."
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
              Quando o provedor não informa a tarifa, a estimativa é calculada e armazenada na confirmação. Parcelamentos podem alterar a tarifa.
            </p>
          </section>

          <section className="report-panel" id="dashboard-cancellations">
            <div className="section-head">
              <SectionHeading
                label="Cancelamentos concluídos e devoluções"
                info="Somente cancelamentos concluídos são contados como cancelamentos realizados. Valores pendentes não entram em reembolsos efetuados."
              >
                Acompanhamento de cancelamentos
              </SectionHeading>
            </div>
            {cancellationState.loading ? (
              <p className="dashboard-empty" role="status">Carregando cancelamentos...</p>
            ) : cancellationState.error ? (
              <p className="dashboard-empty">Dados indisponíveis.</p>
            ) : (
              <div className="dashboard-cancellation-summary">
                <div><span>Concluídos</span><strong>{cancellationSummary.completed}</strong></div>
                <div><span>Devolvido</span><strong>{formatCents(cancellationSummary.refundedCents)}</strong></div>
                <div><span>Aguardando ação</span><strong>{cancellationSummary.pending}</strong></div>
                <div><span>Valor esperado pendente</span><strong>{formatCents(cancellationSummary.pendingRefundCents)}</strong></div>
              </div>
            )}
            {!cancellationState.loading
              && !cancellationState.error
              && (cancellationSummary.refundAmountsUnavailable > 0
                || cancellationSummary.pendingRefundAmountsUnavailable > 0) && (
                <ManagementError message="Alguns pedidos não têm valor de reembolso disponível; os totais podem estar incompletos." />
            )}
            <p className="dashboard-chart-note">
              Os dados disponíveis não incluem motivo de cancelamento; devoluções aguardando confirmação não são tratadas como realizadas.
            </p>
          </section>

          <section className="report-panel" id="dashboard-reports">
            <div className="section-head">
              <SectionHeading
                label="Evolução da margem sobre a receita líquida"
                info="Margem é o lucro operacional estimado dividido pela receita líquida, por período."
              >
                Margem de lucro
              </SectionHeading>
            </div>
            {loadingDashboard ? (
              <p className="dashboard-empty" role="status">Calculando margem...</p>
            ) : unavailableDashboard ? (
              <p className="dashboard-empty">Dados indisponíveis.</p>
            ) : (
              <DashboardMarginChart items={trendItems} />
            )}
          </section>

          <div className="dashboard-receipts-profit-grid">
            <section className="report-panel">
              <div className="section-head">
                <SectionHeading
                  label="Recebimentos confirmados por tipo"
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
                  orientation="vertical"
                />
              )}
              {!paymentState.loading && !paymentState.error && datedPaymentsByType.some(
                (item) => item.passengersWithoutAmount > 0,
              ) && (
                <p className="dashboard-chart-note">
                  Passagens sem valor aparecem na quantidade, mas não alteram a receita ou o ticket médio.
                </p>
              )}
            </section>

            <MonthlyProfitPanel state={monthlyProfitState} />
          </div>

        </div>

        </main>
      </div>

      <BrandFooter above="management" />
    </div>
  );
}

export default DashboardPage;
