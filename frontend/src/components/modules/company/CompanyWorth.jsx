import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Boxes, Building2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHeader, PagePanel } from '@/components/shared/PageHeader';
import { companyAPI } from '@/services/api';
import { formatCurrency } from '@/utils/helpers';

function Part({ title, icon: Icon, part, total, unit, empty, link, linkLabel, testId, children }) {
  const share = total > 0 ? Math.round((part.value / total) * 100) : 0;
  return (
    <PagePanel testId={testId} title={title} action={<Icon className="h-5 w-5 text-slate-400" aria-hidden="true" />}>
      <p className="font-display text-2xl font-bold tabular-nums text-ink">{formatCurrency(part.value)}</p>
      <p className="mt-0.5 text-xs text-slate-600">{part.count} {part.count === 1 ? unit : `${unit}s`} · {share}% of company worth</p>
      {part.groups.length > 0 ? (
        <ul className="mt-3 divide-y text-sm">
          {part.groups.map((group) => (
            <li key={group.name} className="flex items-baseline justify-between gap-3 py-2">
              <span className="min-w-0 break-words">{group.name} <span className="text-xs text-slate-500">({group.count})</span></span>
              <b className="shrink-0 tabular-nums">{formatCurrency(group.value)}</b>
            </li>
          ))}
        </ul>
      ) : <p className="mt-3 text-sm text-slate-600">{empty}</p>}
      {children}
      <Button asChild variant="outline" size="sm" className="mt-3"><Link to={link}>{linkLabel}</Link></Button>
    </PagePanel>
  );
}

export default function CompanyWorth() {
  const [worth, setWorth] = useState(null);
  const [error, setError] = useState('');
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError('');
    companyAPI.worth()
      .then(({ data }) => { if (!cancelled) setWorth(data); })
      .catch((err) => { if (!cancelled) setError(err?.response?.data?.message || 'Could not load the company worth.'); });
    return () => { cancelled = true; };
  }, [turn]);

  const unpriced = worth?.inventory.unpriced || [];
  return (
    <div className="space-y-4" data-testid="company-worth">
      <PageHeader eyebrow="Company" title="Company Worth" subtitle="Company assets plus the stock on hand, both at purchase price." />
      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-700">
          {error}
          <Button size="sm" variant="outline" onClick={() => setTurn((n) => n + 1)}><RefreshCw className="h-4 w-4" />Try again</Button>
        </div>
      )}
      {!worth && !error && <p>Loading company worth…</p>}
      {worth && (
        <>
          <section className="erp-panel p-5">
            <p className="text-sm font-semibold text-slate-600">Total company worth</p>
            <p className="mt-1 break-words font-display text-3xl font-bold tabular-nums text-ink sm:text-4xl" data-testid="company-worth-total">{formatCurrency(worth.total)}</p>
            <p className="mt-1 text-xs text-slate-600">Cash, customer dues and vendor dues are not included.</p>
          </section>
          <div className="grid items-start gap-4 md:grid-cols-2">
            <Part title="Company assets" icon={Building2} part={worth.assets} total={worth.total} unit="asset" testId="worth-assets"
              empty="No company assets recorded yet." link="/purchases/assets" linkLabel="Open Company Assets" />
            <Part title="Inventory" icon={Boxes} part={worth.inventory} total={worth.total} unit="product" testId="worth-inventory"
              empty="No stock with a purchase price yet." link="/warehouse/inventory" linkLabel="Open Inventory">
              {unpriced.length > 0 && (
                <details className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900" data-testid="worth-unpriced">
                  <summary className="cursor-pointer font-semibold">{unpriced.length} in stock without a purchase price, not counted</summary>
                  <p className="mt-2 break-words">{unpriced.join(', ')}</p>
                  <Link className="mt-2 inline-block font-semibold underline" to="/warehouse/products">Add the prices in Products</Link>
                </details>
              )}
            </Part>
          </div>
        </>
      )}
    </div>
  );
}
