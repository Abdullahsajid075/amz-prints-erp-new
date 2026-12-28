import React, { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowLeft, CreditCard, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import AppLoader from '@/components/shared/AppLoader';
import { useAuth } from '@/context/AuthContext';
import { useBrand } from '@/context/BrandContext';
import { vendorsAPI } from '@/services/api';
import { clearGasCache } from '@/services/gasClient';
import { buildDocumentFilename } from '@/utils/documentFilename';
import { formatCurrency, formatDate } from '@/utils/helpers';
import { printIsolatedNode } from '@/utils/printHelpers';
import { todayKey } from '@/utils/today';
import { canManageVendors } from '@/utils/vendorPayables';
import { statementBetween } from '@/utils/vendorStatement';
import VendorPaymentDialog from './VendorPaymentDialog';

const balanceText = (amount) => (amount < 0 ? `${formatCurrency(-amount)} advance` : formatCurrency(amount));

const amountText = (amount) => amount.toLocaleString('en-PK', { maximumFractionDigits: 2 });

/** A vendor's account like a bank statement: bills add to the balance, payments take it down. */
export default function VendorStatement() {
  const { vendorId } = useParams();
  const { user, canAccessModule, canAccessVendors } = useAuth();
  const allowed = canAccessVendors || canAccessModule('purchases');
  const { company } = useBrand();
  const [account, setAccount] = useState(null);
  const [problem, setProblem] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [paying, setPaying] = useState(false);

  const load = useCallback(() => {
    clearGasCache();
    return vendorsAPI.getStatement(vendorId)
      .then(({ data }) => { setAccount(data); setProblem(''); })
      .catch((err) => setProblem(err.response?.data?.message || 'The statement could not be loaded. Check the internet and try again.'));
  }, [vendorId]);
  useEffect(() => { if (allowed) load(); }, [allowed, load]);

  if (!allowed) return <Navigate to="/overview" replace />;
  if (problem) return <div className="erp-panel p-6 text-center"><p role="alert" className="mb-3 text-sm">{problem}</p><Button onClick={load}>Try again</Button></div>;
  if (!account) return <AppLoader label="Loading statement" />;

  const { vendor } = account;
  const { opening, lines, billed, paid, closing } = statementBetween(account.statement, from, to);
  const period = from || to ? `${from ? formatDate(from) : 'Start'} to ${formatDate(to || todayKey())}` : `Until ${formatDate(todayKey())}`;
  const print = () => printIsolatedNode('vendor-statement', buildDocumentFilename('Vendor Statement', [vendor.name, todayKey()]), { footer: vendor.name });

  return (
    <div className="space-y-4" data-testid="vendor-statement-page">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Button asChild variant="outline"><Link to="/purchases/vendors"><ArrowLeft className="h-4 w-4" />Vendors</Link></Button>
        <div className="flex flex-wrap items-end gap-2">
          <div><Label htmlFor="statement-from" className="text-xs">From</Label><Input id="statement-from" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></div>
          <div><Label htmlFor="statement-to" className="text-xs">To</Label><Input id="statement-to" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></div>
          <Button variant="outline" onClick={print}><Printer className="h-4 w-4" />Print / PDF</Button>
          {canManageVendors(user) && account.accountPaymentsEnabled && account.payable > 0 && (
            <Button onClick={() => setPaying(true)} data-testid="statement-pay"><CreditCard className="h-4 w-4" />Pay</Button>
          )}
        </div>
      </div>

      {account.upcomingOrders > 0 && (
        <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900">
          {account.upcomingOrders} {account.upcomingOrders === 1 ? 'order' : 'orders'} worth {formatCurrency(account.upcomingValue)} still to come, added here when received.
          {account.advance > 0 && ` ${formatCurrency(account.advance)} is already paid on them as advance.`}
        </p>
      )}

      <article id="vendor-statement" className="erp-panel bg-white p-4 text-ink sm:p-6">
        <div className="flex flex-wrap justify-between gap-4 border-b pb-3">
          <div>
            <h1 className="font-display text-xl font-bold">{vendor.name}</h1>
            <p className="text-sm text-gray-600">{[vendor.phone, vendor.address].filter(Boolean).join(' · ')}</p>
          </div>
          <div className="sm:text-right">
            <p className="font-semibold">Vendor statement</p>
            <p className="text-sm text-gray-600">{company?.name}</p>
            <p className="text-sm text-gray-600">{period}</p>
          </div>
        </div>
        <dl className="my-3 grid grid-cols-3 gap-2 rounded-lg bg-muted px-3 py-2 text-sm">
          <div><dt className="text-xs text-gray-600">Purchases</dt><dd className="break-words font-bold">{formatCurrency(billed)}</dd></div>
          <div><dt className="text-xs text-gray-600">Paid</dt><dd className="break-words font-bold text-emerald-700">{formatCurrency(paid)}</dd></div>
          <div><dt className="text-xs text-gray-600">{closing < 0 ? 'Advance with vendor' : 'Balance to pay'}</dt><dd className={`break-words font-bold ${closing > 0 ? 'text-red-700' : 'text-emerald-700'}`} data-testid="statement-closing">{formatCurrency(Math.abs(closing))}</dd></div>
        </dl>
        <div className="overflow-x-auto" role="region" aria-label="Statement" tabIndex={0}>
          <table className="w-full text-sm tabular-nums max-sm:text-xs">
            <thead>
              <tr className="border-b text-left text-xs text-gray-600">
                <th scope="col" className="py-2 pr-2">Date</th>
                <th scope="col" className="px-2 py-2">Details</th>
                <th scope="col" className="px-2 py-2 text-right max-sm:hidden">Purchase +</th>
                <th scope="col" className="px-2 py-2 text-right max-sm:hidden">Paid −</th>
                <th scope="col" className="px-2 py-2 text-right sm:hidden">Amount</th>
                <th scope="col" className="py-2 pl-2 text-right">Balance</th>
              </tr>
            </thead>
            <tbody>
              {from && (
                <tr className="border-b text-gray-600"><td className="whitespace-nowrap py-2 pr-2">{formatDate(from)}</td><td className="px-2 py-2">Balance before</td><td className="max-sm:hidden" /><td className="max-sm:hidden" /><td className="sm:hidden" /><td className="whitespace-nowrap py-2 pl-2 text-right font-semibold">{balanceText(opening)}</td></tr>
              )}
              {lines.map((line, index) => (
                <tr key={index} className="border-b last:border-0" data-testid={`statement-${line.kind}`}>
                  <td className="whitespace-nowrap py-2 pr-2 align-top text-gray-600">{formatDate(line.date)}</td>
                  <td className="px-2 py-2 align-top">
                    {line.purchaseId ? <Link to={`/purchases?view=${encodeURIComponent(line.purchaseId)}`} className="font-medium underline decoration-gray-300 underline-offset-2">{line.particular}</Link> : <span className="font-medium">{line.particular}</span>}
                    {line.reference && <span className="block text-xs text-gray-600">{line.kind === 'bill' ? `Vendor's bill ${line.reference}` : line.reference}</span>}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-right align-top max-sm:hidden">{line.billed ? formatCurrency(line.billed) : ''}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-right align-top text-emerald-700 max-sm:hidden">{line.paid ? formatCurrency(line.paid) : ''}</td>
                  <td className={`whitespace-nowrap px-1 py-2 text-right align-top sm:hidden ${line.billed ? '' : 'text-emerald-700'}`}>{line.billed ? `+ ${amountText(line.billed)}` : `− ${amountText(line.paid)}`}</td>
                  <td className="whitespace-nowrap py-2 pl-2 text-right align-top font-semibold"><span className="max-sm:hidden">{balanceText(line.balance)}</span><span className="sm:hidden">{amountText(line.balance)}</span></td>
                </tr>
              ))}
              {!lines.length && <tr><td colSpan={6} className="py-8 text-center text-gray-600">{from || to ? 'Nothing in these dates.' : 'No bills or payments yet. A purchase order shows here once it is received.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </article>

      {paying && <VendorPaymentDialog vendor={vendor} onClose={() => setPaying(false)} onPayment={load} />}
    </div>
  );
}
