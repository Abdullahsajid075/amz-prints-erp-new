import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calculator, CreditCard, Receipt, RefreshCw, TrendingUp, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/AuthContext';
import { useLiveOrderData } from '@/context/LiveOrdersContext';
import { expensesAPI, invoicesAPI, ordersAPI, purchasesAPI } from '@/services/api';
import { buildFinanceSummary, financeDateRanges } from '@/utils/financeSummary';
import { formatCurrency, formatDate } from '@/utils/helpers';

const money = (amount) => formatCurrency(amount / 100);
const metrics = [
  { key: 'sale', label: 'Sale', icon: TrendingUp, modules: ['orders', 'pos', 'invoices'] },
  { key: 'expenses', label: 'Expenses', icon: Receipt, modules: [] },
  { key: 'receivable', label: 'Receivable', icon: CreditCard, modules: ['customers', 'invoices'] },
  { key: 'net', label: 'Net Position', icon: Calculator, modules: [] },
  { key: 'payable', label: 'Payable', icon: Wallet, modules: ['purchases', 'vendors'] },
];
const periods = [
  { key: 'all', label: 'All dates' },
  { key: 'month', label: 'This month' },
  { key: 'week', label: 'Last 7 days' },
];

const reads = new Map();

function readRecords(cacheKey, request, force) {
  const cached = reads.get(cacheKey);
  if (cached && (!cached.at || !force && Date.now() - cached.at < 15_000)) return cached.promise;
  const entry = { at: null };
  entry.promise = request().then(({ data }) => {
    if (!Array.isArray(data)) throw new Error('An accounting list returned an unexpected response.');
    entry.at = Date.now();
    return data;
  }).catch((error) => {
    if (reads.get(cacheKey) === entry) reads.delete(cacheKey);
    throw error;
  });
  reads.set(cacheKey, entry);
  return entry.promise;
}

export default function FinanceSummary({
  period = 'week', metric = '', onSelection, onPeriodChange, dark = false,
}) {
  const { user, canAccessModule } = useAuth();
  const canSeeAccounts = canAccessModule('accounts');
  const visible = metrics.filter(({ modules }) => canSeeAccounts || modules.some(canAccessModule));
  const enabled = !!user && visible.length > 0;
  const live = useLiveOrderData();
  const useLiveOrders = !!live?.enabled && !live.error;
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const previousReload = useRef(reload);
  const cacheOwner = user?.id || user?.email || user?.username || '';
  const [limit, setLimit] = useState(12);

  useEffect(() => {
    if (!enabled) return undefined;
    let current = true;
    const force = reload !== previousReload.current;
    previousReload.current = reload;
    setFailed(false);
    const read = (name, api) => readRecords(`${cacheOwner}:${name}`, api.getAll, force);
    const orderList = useLiveOrders ? Promise.resolve([]) : read('orders', ordersAPI);
    Promise.all([orderList, read('invoices', invoicesAPI), read('expenses', expensesAPI), read('purchases', purchasesAPI)])
      .then(([orders, invoices, expenses, purchases]) => {
        if (current) setData({ orders, invoices, expenses, purchases });
      })
      .catch(() => {
        if (current) {
          setData(null);
          setFailed(true);
        }
      });
    return () => { current = false; };
  }, [enabled, cacheOwner, reload, useLiveOrders]);

  const range = financeDateRanges()[period] || financeDateRanges().week;
  const orders = useLiveOrders ? live.orders : data?.orders;
  const summary = useMemo(() => (
    data && orders && !(useLiveOrders && live.loading)
      ? buildFinanceSummary({ ...data, orders }, { from: range.from, to: range.to })
      : null
  ), [data, orders, useLiveOrders, live?.loading, range.from, range.to]);
  const selection = visible.find(({ key }) => key === metric);
  const activeRows = useMemo(() => (summary?.entries[metric] || []).slice().sort((a, b) => b.date.localeCompare(a.date)),
    [summary, metric]);
  useEffect(() => { setLimit(12); }, [metric, period]);

  if (!enabled) return null;
  const periodLabel = (periods.find(({ key }) => key === period) || periods[2]).label;

  return (
    <section className={dark ? 'mt-4 space-y-2.5' : 'erp-panel space-y-4 p-4 sm:p-5'}
      aria-label={dark ? `${periodLabel} financial summary` : 'Financial summary'} data-testid="finance-summary">
      {dark && range.from && (
        <p className="text-xs font-semibold text-white/75" data-testid="finance-period">
          {periodLabel}: {formatDate(range.from)} – {formatDate(range.to)}
        </p>
      )}
      {!dark && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-ink">Financial summary</h2>
            {range.from && <p className="text-xs text-muted-foreground" data-testid="finance-period">
              {formatDate(range.from)} – {formatDate(range.to)}
            </p>}
          </div>
          {onPeriodChange && (
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Accounting period" value={period} onChange={(event) => onPeriodChange(event.target.value)}
                className="h-9 rounded-lg border border-border bg-white px-2 text-sm">
                {periods.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
              </select>
              <Button type="button" size="icon" variant="outline" aria-label="Refresh financial summary" onClick={() => setReload((previous) => previous + 1)}>
                <RefreshCw className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      )}

      {failed && (
        <div role="alert" className={`flex flex-wrap items-center gap-2 text-sm ${dark ? 'text-orange-200' : 'text-rose-700'}`}>
          Could not load the accounting records.
          <Button type="button" size="sm" variant="outline" className="bg-white text-ink" onClick={() => setReload((previous) => previous + 1)}>Retry</Button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-5" data-testid="finance-cards">
        {visible.map(({ key, label, icon: Icon }) => {
          const value = summary ? money(summary.totals[key]) : '—';
          const contents = (
            <>
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Icon className={`h-4 w-4 shrink-0 ${dark ? 'text-orange-300' : 'text-primary'}`} aria-hidden="true" />
                {label}
              </div>
              <p className="mt-1 break-words font-display text-lg font-bold tabular-nums" data-testid={`finance-value-${key}`}>{value}</p>
              {key === 'expenses' && <p className={`mt-1 text-[11px] ${dark ? 'text-white/70' : 'text-muted-foreground'}`}>Purchases included</p>}
              {key === 'net' && <p className={`mt-1 text-[11px] ${dark ? 'text-white/70' : 'text-muted-foreground'}`}>Sale − Expenses − Receivable</p>}
            </>
          );
          const classes = `min-w-0 rounded-xl border p-2.5 text-left sm:p-3 ${dark
            ? 'border-white/15 bg-white/[0.08] text-white'
            : `border-border bg-background text-ink ${metric === key ? 'ring-2 ring-primary/50' : ''}`}`;
          if (onSelection) return (
            <button key={key} type="button" onClick={() => onSelection(metric === key ? '' : key)} aria-pressed={metric === key} className={classes}>
              {contents}
            </button>
          );
          if (canSeeAccounts) return (
            <Link key={key} className={classes} to={`/accounts?period=${period}&metric=${key}`}>{contents}</Link>
          );
          return <div key={key} className={classes}>{contents}</div>;
        })}
      </div>

      {selection && summary && (
        <div className="rounded-lg border border-border bg-white">
          <h3 className="border-b px-3 py-2 text-sm font-bold">{selection.label} details</h3>
          {metric === 'net' ? (
            <p className="p-3 text-sm tabular-nums">{money(summary.totals.sale)} − {money(summary.totals.expenses)} − {money(summary.totals.receivable)} = <strong>{money(summary.totals.net)}</strong></p>
          ) : activeRows.length ? (
            <>
              <ul className="divide-y" data-testid="finance-entries">
                {activeRows.slice(0, limit).map((row) => (
                  <li key={`${row.module}:${row.id}`} className="flex items-start justify-between gap-3 px-3 py-2 text-sm">
                    <div className="min-w-0 break-words">
                      {canAccessModule(row.module)
                        ? <Link className="font-semibold text-primary hover:underline" to={row.href}>{row.reference}</Link>
                        : <span className="font-semibold">{row.reference}</span>}
                      <p className="text-xs text-muted-foreground">{[formatDate(row.date), row.party].filter(Boolean).join(' · ')}</p>
                    </div>
                    <strong className="shrink-0 text-right tabular-nums">{money(row.amount)}</strong>
                  </li>
                ))}
              </ul>
              {activeRows.length > limit && (
                <Button type="button" size="sm" variant="ghost" className="m-2" onClick={() => setLimit((previous) => previous + 12)}>Show more</Button>
              )}
            </>
          ) : <p className="p-3 text-sm text-muted-foreground">No entries in this period.</p>}
        </div>
      )}
    </section>
  );
}
