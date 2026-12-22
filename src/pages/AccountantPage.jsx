import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ManagementError from '../components/ManagementError';
import ManagerSidebar from '../components/ManagerSidebar';
import ManagerTopBar from '../components/ManagerTopBar';
import { getExpenses, getExpenseOccurrences, EXPENSE_CATEGORIES } from '../data/expenseStorage';
import { getPaidPaymentsByDateRange } from '../data/dashboardStorage';
import { MANAGER_SESSION_KEY } from '../data/managerAuth';
import { signOutManager } from '../data/supabaseData';

const currency = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

function todayInSaoPaulo() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function currentMonthRange() {
  const today = todayInSaoPaulo();
  const [year, month] = today.split('-');
  const lastDay = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  return { startDate: `${year}-${month}-01`, endDate: `${year}-${month}-${String(lastDay).padStart(2, '0')}` };
}

function categoryLabel(value) {
  return EXPENSE_CATEGORIES.find((category) => category.value === value)?.label ?? value;
}

const paymentMethodLabels = {
  credit_card: 'Cartão de crédito',
  debit_card: 'Cartão de débito',
  cash: 'Dinheiro',
};

function paymentLabel(value) {
  if (!value) return 'Não informado';
  return paymentMethodLabels[value] ?? value;
}

function feeAmountCents(payment) {
  const amount = Number(payment.mercadopago_fee_amount);
  return Number.isFinite(amount) ? Math.max(Math.round(amount * 100), 0) : 0;
}

function confirmedDate(payment) {
  return payment.payment_confirmed_at
    ? new Date(payment.payment_confirmed_at).toLocaleDateString('pt-BR')
    : 'Não informado';
}

function csvEscape(value) {
  return `"${String(value ?? '').replaceAll('"', '""')}"`;
}

export default function AccountantPage({ client, onLogout }) {
  const navigate = useNavigate();
  const initialRange = currentMonthRange();
  const [startDate, setStartDate] = useState(initialRange.startDate);
  const [endDate, setEndDate] = useState(initialRange.endDate);
  const [payments, setPayments] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      getPaidPaymentsByDateRange(client.slug, startDate, endDate),
      getExpenses(client.slug),
    ]).then(([paidPayments, allExpenses]) => {
      if (!active) return;
      setPayments(paidPayments);
      setExpenses(allExpenses);
    }).catch((loadError) => {
      if (active) setError(loadError?.message || 'Não foi possível carregar os dados contábeis.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [client.slug, startDate, endDate]);

  const expenseOccurrences = useMemo(
    () => getExpenseOccurrences(expenses, startDate, endDate),
    [expenses, startDate, endDate],
  );
  const revenueCents = useMemo(
    () => payments.reduce((total, payment) => total + Math.round(Number(payment.payment_amount || 0) * 100), 0),
    [payments],
  );
  const expenseCents = useMemo(
    () => expenseOccurrences.reduce((total, expense) => total + Math.round(Number(expense.amount || 0) * 100), 0)
      + payments.reduce((total, payment) => total + feeAmountCents(payment), 0),
    [expenseOccurrences, payments],
  );
  const mercadoPagoFees = useMemo(
    () => payments
      .map((payment, index) => ({ payment, index, cents: feeAmountCents(payment) }))
      .filter(({ cents }) => cents > 0),
    [payments],
  );

  const handleLogout = async () => {
    try {
      await signOutManager();
      sessionStorage.removeItem(MANAGER_SESSION_KEY);
      onLogout();
      navigate('/login');
    } catch (logoutError) {
      setError(`Não foi possível sair da conta: ${logoutError?.message || logoutError}`);
    }
  };

  const downloadCsv = () => {
    const rows = [
      ['Tipo', 'Data', 'Descrição/categoria', 'Valor'],
      ...payments.map((payment) => [
        'Receita',
        payment.payment_confirmed_at ? new Date(payment.payment_confirmed_at).toLocaleDateString('pt-BR') : '',
        `Pagamento ${payment.payment_type || payment.payment_method || ''}`,
        Number(payment.payment_amount || 0).toFixed(2).replace('.', ','),
      ]),
      ...expenseOccurrences.map((expense) => [
        'Despesa',
        expense.occurrenceDate,
        `${categoryLabel(expense.category)} - ${expense.description || ''}`,
        (-Number(expense.amount || 0)).toFixed(2).replace('.', ','),
      ]),
      ...mercadoPagoFees.map(({ payment, cents }) => [
        'Despesa',
        confirmedDate(payment),
        'Taxas Mercado Pago',
        (-cents / 100).toFixed(2).replace('.', ','),
      ]),
    ];
    const blob = new Blob(['\uFEFF', rows.map((row) => row.map(csvEscape).join(';')).join('\n')], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `dados-contabeis-${client.slug}-${startDate}-${endDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="app-shell manager-app-shell accountant-page">
      <ManagerTopBar client={client} onLogout={handleLogout} />
      <div className="manager-shell">
        <ManagerSidebar />
        <main className="container manager-content accountant-content">
          <header className="accountant-heading">
            <div>
              <span className="dashboard-eyebrow">ÁREA CONTÁBIL</span>
              <h1>Dados para contabilidade</h1>
              <p>Receitas confirmadas e despesas registradas de {client.name}.</p>
            </div>
            <div className="accountant-actions" aria-label="Ações da área contábil">
              <button type="button" className="button" onClick={downloadCsv}>Baixar CSV</button>
              <button type="button" className="button" onClick={() => window.print()}>Imprimir</button>
            </div>
          </header>

          {error && <ManagementError message={error} />}

          <section className="accountant-period" aria-labelledby="accountant-period-title">
            <h2 id="accountant-period-title">Período contábil</h2>
            <label>Data inicial<input type="date" value={startDate} max={endDate} onChange={(event) => setStartDate(event.target.value)} /></label>
            <label>Data final<input type="date" value={endDate} min={startDate} onChange={(event) => setEndDate(event.target.value)} /></label>
          </section>

          {loading ? (
            <p role="status">Carregando dados contábeis…</p>
          ) : (
            <>
              <section className="accountant-summary" aria-label="Resumo do período">
                <article><span>Receita confirmada</span><strong>{currency.format(revenueCents / 100)}</strong></article>
                <article><span>Despesas registradas</span><strong>{currency.format(expenseCents / 100)}</strong></article>
                <article><span>Resultado antes de impostos e taxas não cadastradas</span><strong>{currency.format((revenueCents - expenseCents) / 100)}</strong></article>
              </section>

              <section className="accountant-table-section">
                <h2>Receitas confirmadas</h2>
                {payments.length ? (
                  <div className="accountant-table-wrap">
                    <table>
                      <thead><tr><th>Confirmação</th><th>Meio</th><th>Tipo</th><th>Valor</th></tr></thead>
                      <tbody>{payments.map((payment, index) => (
                        <tr key={`${payment.payment_confirmed_at}-${index}`}>
                          <td>{payment.payment_confirmed_at ? new Date(payment.payment_confirmed_at).toLocaleString('pt-BR') : 'Não informado'}</td>
                          <td>{paymentLabel(payment.payment_method)}</td>
                          <td>{paymentLabel(payment.payment_type)}</td>
                          <td>{currency.format(Number(payment.payment_amount || 0))}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                ) : <p>Nenhuma receita confirmada no período.</p>}
              </section>

              <section className="accountant-table-section">
                <h2>Despesas</h2>
                {expenseOccurrences.length || mercadoPagoFees.length ? (
                  <div className="accountant-table-wrap">
                    <table>
                      <thead><tr><th>Data</th><th>Categoria</th><th>Descrição</th><th>Valor</th></tr></thead>
                      <tbody>
                        {expenseOccurrences.map((expense) => (
                          <tr key={`${expense.id}-${expense.occurrenceDate}`}>
                            <td>{expense.occurrenceDate}</td>
                            <td>{categoryLabel(expense.category)}</td>
                            <td>{expense.description || 'Sem descrição'}</td>
                            <td>{currency.format(Number(expense.amount || 0))}</td>
                          </tr>
                        ))}
                        {mercadoPagoFees.map(({ payment, index, cents }) => (
                          <tr key={`${payment.payment_confirmed_at}-mercadopago-fee-${index}`}>
                            <td>{confirmedDate(payment)}</td>
                            <td>Taxas</td>
                            <td>Mercado Pago</td>
                            <td>{currency.format(cents / 100)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p>Nenhuma despesa registrada no período.</p>}
              </section>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
