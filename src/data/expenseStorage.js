import { fetchAllSupabaseRows, formatSupabaseError, getSupabase } from './supabase.js';

export const EXPENSE_CATEGORIES = [
  { value: 'combustivel', label: 'Combustível' },
  { value: 'marinheiro', label: 'Marinheiro' },
  { value: 'manutencao', label: 'Manutenção' },
  { value: 'taxas', label: 'Taxas' },
  { value: 'outros', label: 'Outros' },
];

export async function getExpenses(clientSlug) {
  const data = await fetchAllSupabaseRows(() => getSupabase()
    .from('expenses')
    .select('id, expense_date, category, description, amount, recurring, amount_adjustments')
    .eq('client_slug', clientSlug)
    .order('expense_date', { ascending: false })
    .order('id'));
  return data.map((expense) => ({
    id: expense.id,
    date: expense.expense_date,
    category: expense.category,
    description: expense.description,
    amount: Number(expense.amount),
    recurring: expense.recurring,
    amountAdjustments: Array.isArray(expense.amount_adjustments)
      ? expense.amount_adjustments
      : [],
  }));
}

export async function saveExpenses(clientSlug, expenses) {
  const { error } = await getSupabase().rpc('save_manager_expenses', {
    p_client_slug: clientSlug,
    p_expenses: expenses,
  });
  if (error) throw new Error(formatSupabaseError(error));
}

export async function scheduleExpenseAmountAdjustment(
  clientSlug,
  expenseId,
  effectiveDate,
  amount,
) {
  const { error } = await getSupabase().rpc('schedule_expense_amount_adjustment', {
    p_client_slug: clientSlug,
    p_expense_id: expenseId,
    p_effective_date: effectiveDate,
    p_amount: amount,
  });
  if (error) throw new Error(formatSupabaseError(error));
}

export function getNextMonthStartDate(date) {
  const [year, month] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}

export function getExpenseAmountForDate(expense, date) {
  const adjustments = Array.isArray(expense.amountAdjustments)
    ? expense.amountAdjustments
      .filter((adjustment) => (
        typeof adjustment?.effectiveDate === 'string'
        && adjustment.effectiveDate <= date
        && Number.isFinite(Number(adjustment.amount))
      ))
      .sort((first, second) => first.effectiveDate.localeCompare(second.effectiveDate))
    : [];

  return adjustments.reduce(
    (amount, adjustment) => Number(adjustment.amount),
    Number(expense.amount),
  );
}

function monthlyOccurrenceDate(startDate, year, month) {
  const day = Number(startDate.slice(8, 10));
  const lastDay = new Date(year, month, 0).getDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
}

export function getExpenseOccurrences(expenses, startDate, endDate) {
  if (!startDate || !endDate || startDate > endDate) {
    return [];
  }

  return expenses.flatMap((expense) => {
    if (!expense.recurring) {
      return expense.date >= startDate && expense.date <= endDate
        ? [{ ...expense, occurrenceDate: expense.date }]
        : [];
    }

    const occurrences = [];
    const startYear = Number(expense.date.slice(0, 4));
    const startMonth = Number(expense.date.slice(5, 7));
    const rangeStartYear = Number(startDate.slice(0, 4));
    const rangeStartMonth = Number(startDate.slice(5, 7));
    const rangeEndYear = Number(endDate.slice(0, 4));
    const rangeEndMonth = Number(endDate.slice(5, 7));
    const firstMonth = Math.max(startYear * 12 + startMonth - 1, rangeStartYear * 12 + rangeStartMonth - 1);
    const lastMonth = rangeEndYear * 12 + rangeEndMonth - 1;

    for (let monthIndex = firstMonth; monthIndex <= lastMonth; monthIndex += 1) {
      const year = Math.floor(monthIndex / 12);
      const month = (monthIndex % 12) + 1;
      const occurrenceDate = monthlyOccurrenceDate(expense.date, year, month);

      if (occurrenceDate >= startDate && occurrenceDate <= endDate) {
        occurrences.push({
          ...expense,
          amount: getExpenseAmountForDate(expense, occurrenceDate),
          occurrenceDate,
        });
      }
    }

    return occurrences;
  });
}
