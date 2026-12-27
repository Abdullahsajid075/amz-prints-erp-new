import { buildFinanceSummary } from './financeSummary.js';

const money = (cents) => cents / 100;

/** The start of the day, week (Monday), month, quarter or year a date falls in, as the chart's label. */
export function periodOf(date, period) {
  if (!date) return 'No date';
  if (period === 'yearly') return date.slice(0, 4);
  if (period === 'monthly') return date.slice(0, 7);
  if (period === 'quarterly') return `${date.slice(0, 4)} Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`;
  if (period === 'weekly') {
    const day = new Date(`${date}T00:00:00Z`);
    return new Date(day - ((day.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
  }
  return date;
}

/**
 * The figures and charts of the Reports page, counted the same way as Accounts and the dashboard:
 * sales in full, minus expenses, minus purchases, each once.
 */
export function buildReport(lists, { from = '', to = '', period = 'monthly' } = {}) {
  const { entries } = buildFinanceSummary(lists, { from, to });
  const purchases = entries.expenses.filter((row) => row.module === 'purchases');
  const expenses = entries.expenses.filter((row) => row.module !== 'purchases');
  const sum = (rows) => money(rows.reduce((total, row) => total + row.amount, 0));
  const income = sum(entries.sale);
  const expenseSum = sum(expenses);
  const purchaseSum = sum(purchases);

  const byPeriod = new Map();
  const add = (rows, field) => rows.forEach((row) => {
    const key = periodOf(row.date, period);
    const slot = byPeriod.get(key) || { period: key, income: 0, expenses: 0, purchases: 0, orders: 0 };
    slot[field] += row.amount;
    if (field === 'income') slot.orders += 1;
    byPeriod.set(key, slot);
  });
  add(entries.sale, 'income');
  add(expenses, 'expenses');
  add(purchases, 'purchases');
  const comparison = [...byPeriod.values()].sort((a, b) => a.period.localeCompare(b.period)).map((slot) => ({
    ...slot,
    income: money(slot.income),
    expenses: money(slot.expenses),
    purchases: money(slot.purchases),
    profit: money(slot.income - slot.expenses - slot.purchases),
  }));

  const total = (rows, name) => {
    const groups = new Map();
    rows.forEach((row) => groups.set(name(row), (groups.get(name(row)) || 0) + row.amount));
    return [...groups].map(([label, amount]) => ({ name: label, amount: money(amount) })).sort((a, b) => b.amount - a.amount);
  };

  const sold = new Set(entries.sale.filter((row) => row.module === 'orders').map((row) => row.id));
  const products = new Map();
  lists.orders.filter((order) => sold.has(order.id)).forEach((order) => (order.products || []).forEach((line) => {
    const name = line.name || 'Item';
    const row = products.get(name) || { name, quantity: 0, revenue: 0 };
    const quantity = Number(line.quantity) || 0;
    row.quantity += quantity;
    row.revenue += quantity * (Number(line.rate) || 0);
    products.set(name, row);
  }));

  return {
    profitLoss: { income, expenses: expenseSum, purchases: purchaseSum, profit: Number((income - expenseSum - purchaseSum).toFixed(2)) },
    comparison,
    sales: comparison.map(({ period: label, income: amount, orders }) => ({ period: label, amount, orders })),
    purchases: comparison.map(({ period: label, purchases: amount }) => ({ period: label, amount })),
    expenses: total(expenses, (row) => row.reference).map(({ name, amount }) => ({ category: name, amount })),
    topCustomers: total(entries.sale, (row) => row.party || 'Unknown').slice(0, 10),
    topProducts: [...products.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10),
  };
}

