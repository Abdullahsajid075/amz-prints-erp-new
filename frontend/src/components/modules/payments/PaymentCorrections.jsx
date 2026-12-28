import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { customersAPI, invoicesAPI, paymentsAPI } from '@/services/api';
import { formatCardCurrency, formatCurrency, formatDate } from '@/utils/helpers';

const messageOf = (error, fallback) => error?.response?.data?.message || error?.message || fallback;

function CorrectionDialog({ open, title, description, children, reason, setReason, action, busy, onSubmit, onClose }) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-3">
          {children}
          <div>
            <Label htmlFor="correction-reason">Reason *</Label>
            <Textarea id="correction-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={300} />
          </div>
          <DialogFooter className="gap-2">
            <DialogClose asChild><Button type="button" variant="outline" disabled={busy}>Close</Button></DialogClose>
            <Button type="submit" variant="destructive" disabled={busy || reason.trim().length < 3} data-testid="correction-save">{busy ? 'Saving…' : action}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CancelPaymentDialog({ payment, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setReason(''); }, [payment?.id]);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await paymentsAPI.cancel(payment.id, reason.trim());
      toast.success('Payment cancelled. Now enter the correct payment.');
      onClose();
      onDone();
    } catch (error) {
      toast.error(messageOf(error, 'Payment could not be cancelled'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <CorrectionDialog
      open={!!payment}
      title="Cancel payment"
      description={`${payment?.party || ''} · ${formatCurrency(payment?.amount || 0)} · ${formatDate(payment?.date)}`}
      reason={reason}
      setReason={setReason}
      action="Cancel this payment"
      busy={busy}
      onSubmit={submit}
      onClose={onClose}
    >
      <p className="text-sm text-slate-600">{payment?.type === 'outflow' && payment?.category !== 'Customer Refund' ? 'The vendor bill will be due again.' : 'The order and invoice balance will go back up.'} This entry stays in the list with your name and reason.</p>
    </CorrectionDialog>
  );
}

/** Old invoices whose orders show a different paid amount. Nothing changes until an administrator confirms. */
export function PaymentMismatches({ onDone }) {
  const [rows, setRows] = useState([]);
  const [doubled, setDoubled] = useState([]);
  const [repeated, setRepeated] = useState([]);
  const [current, setCurrent] = useState(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await paymentsAPI.getMismatches();
      const list = Array.isArray(data) ? data : [];
      setRows(list.filter((row) => !row.kind));
      setRepeated(list.filter((row) => row.kind === 'duplicate'));
      setDoubled(list.filter((row) => row.kind === 'previous'));
    } catch (error) {
      console.error('payment differences', error);
      toast.error(messageOf(error, 'Payment differences could not be checked'));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const open = (row) => { setCurrent(row); setAmount(''); setReason(''); };
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await invoicesAPI.correctPaid(current.invoiceId, { amount: Number(amount), reason: reason.trim() });
      toast.success(`${current.invoiceNumber} and its orders now agree`);
      setCurrent(null);
      load();
      onDone();
    } catch (error) {
      toast.error(messageOf(error, 'Correction could not be saved'));
    } finally {
      setBusy(false);
    }
  };

  const reload = async () => { await load(); onDone(); };
  const doubleList = (repeated.length > 0 || doubled.length > 0) && (
    <>
      {repeated.length > 0 && <DuplicateInvoices rows={repeated} onDone={reload} />}
      {doubled.length > 0 && <DoubleBalances rows={doubled} onDone={reload} />}
    </>
  );
  if (!rows.length) return doubleList || null;
  return (
    <>
    {doubleList}
    <details className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 space-y-2" data-testid="payment-mismatches">
      <summary className="font-semibold text-rose-900 cursor-pointer">Order and invoice payments that differ ({rows.length})</summary>
      <p className="text-xs text-rose-800">Check your receipts and enter the correct paid amount. Nothing changes by itself.</p>
      <div className="space-y-2 max-h-80 overflow-y-auto">
        {rows.map((row) => (
          <div key={row.invoiceId} className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-white rounded-xl border px-3 py-2 text-sm">
            <div className="flex-1 min-w-[180px]">
              <p className="font-semibold">{row.customerName || 'Customer'}</p>
              <p className="text-xs text-slate-500">
                <Link className="underline" to={`/invoices/${row.invoiceId}`}>{row.invoiceNumber}</Link> · {formatDate(row.date)} · Total {formatCurrency(row.invoiceTotal)}
              </p>
            </div>
            <span>Invoice paid <strong>{formatCurrency(row.invoicePaid)}</strong></span>
            <span>
              {row.orders.map((order) => (
                <span key={order.id} className="block">
                  <Link className="underline" to={`/orders/${order.id}/edit`}>{order.orderId}</Link> paid <strong>{formatCurrency(order.paid)}</strong>
                </span>
              ))}
            </span>
            <Button size="sm" variant="outline" onClick={() => open(row)}>Correct</Button>
          </div>
        ))}
      </div>
      <CorrectionDialog
        open={!!current}
        title={`Correct paid amount · ${current?.invoiceNumber || ''}`}
        description={`${current?.customerName || ''} · Total ${formatCurrency(current?.invoiceTotal || 0)}`}
        reason={reason}
        setReason={setReason}
        action="Save correct amount"
        busy={busy}
        onSubmit={submit}
        onClose={() => setCurrent(null)}
      >
        <div className="flex flex-wrap gap-2">
          {current && [['Invoice amount', current.invoicePaid], ['Order amount', current.ordersPaid]].map(([label, value]) => (
            <Button key={label} type="button" size="sm" variant="outline" onClick={() => setAmount(String(value))}>{label}: {formatCurrency(value)}</Button>
          ))}
        </div>
        <div>
          <Label htmlFor="correct-amount">Total received from customer *</Label>
          <Input id="correct-amount" type="number" min="0" max={current?.invoiceTotal} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </div>
      </CorrectionDialog>
    </details>
    </>
  );
}

/** One order on two invoices: the customer was billed twice. Shows one customer at a time, with one button. */
function DuplicateInvoices({ rows, onDone }) {
  const [params, setParams] = useSearchParams();
  const [step, setStep] = useState(() => (params.get('fix') === 'double' ? 0 : -1));
  const [swapped, setSwapped] = useState(false);
  const [busy, setBusy] = useState(false);
  const row = rows[step];
  const usual = row?.choices[0].problem && !row.choices[1].problem ? 1 : 0;
  const choice = row?.choices[swapped ? 1 - usual : usual];
  const twice = choice ? choice.cancelledPayments.reduce((sum, payment) => sum + payment.amount, 0) : 0;
  const now = choice ? choice.keep.due + choice.cancel.due : 0;

  const goTo = (next) => {
    setSwapped(false);
    setStep(next < rows.length ? next : -1);
    if (params.has('fix')) setParams({}, { replace: true });
  };
  const clear = async () => {
    setBusy(true);
    try {
      await invoicesAPI.clearDuplicate(choice.keep.id, choice.cancel.id);
      toast.success(`${row.customerName || 'Customer'}: account cleared`);
      // The cleared customer leaves the list, so the same step shows the next one.
      await onDone();
      goTo(step < rows.length - 1 ? step : rows.length);
    } catch (error) {
      toast.error(messageOf(error, 'The account could not be cleared'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 flex flex-col sm:flex-row sm:items-center gap-3" data-testid="duplicate-invoices">
      <div className="flex-1">
        <h2 className="font-semibold text-rose-900">{rows.length} {rows.length === 1 ? 'order was' : 'orders were'} billed twice</h2>
        <p className="text-sm text-rose-800">See them one by one and remove the extra bill.</p>
      </div>
      <Button className="h-11 px-6 text-base text-white" style={{ backgroundColor: '#c84208' }} onClick={() => goTo(0)} data-testid="fix-duplicates">Fix now</Button>
      <Dialog open={!!choice} onOpenChange={(open) => { if (!open && !busy) goTo(rows.length); }}>
        <DialogContent className="max-w-md" data-testid="clear-duplicate-dialog">
          {choice && (
            <>
              <DialogHeader>
                <DialogDescription>{step + 1} of {rows.length}</DialogDescription>
                <DialogTitle className="text-xl">{row.customerName || 'Customer'}</DialogTitle>
              </DialogHeader>
              <div className="space-y-3">
                <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3">
                  <p className="text-sm font-semibold text-emerald-800">Right bill, stays</p>
                  <p className="text-base font-semibold">{choice.keep.invoiceNumber} · {formatCardCurrency(choice.keep.total)}</p>
                  <p className="text-sm text-slate-600">Paid {formatCardCurrency(choice.keep.paid)}</p>
                </div>
                <div className="rounded-xl border border-rose-300 bg-rose-50 p-3">
                  <p className="text-sm font-semibold text-rose-800">Extra bill, will be removed</p>
                  <p className="text-base font-semibold">{choice.cancel.invoiceNumber} · {formatCardCurrency(choice.cancel.total)}</p>
                  {twice > 0 && <p className="text-sm text-slate-600">Payment entered twice, also removed: {formatCardCurrency(twice)}</p>}
                  {choice.creditBack > 0 && <p className="text-sm text-slate-600">Back to customer credit: {formatCardCurrency(choice.creditBack)}</p>}
                </div>
                {choice.problem
                  ? <p className="text-sm text-rose-700">{choice.problem}</p>
                  : (
                    <p className="text-center text-base">
                      {now - choice.keep.due > 0.009 && <>Balance <s className="text-slate-500">{formatCardCurrency(now)}</s> → </>}
                      {!(now - choice.keep.due > 0.009) && 'Balance '}
                      <strong className="text-emerald-700">{formatCardCurrency(choice.keep.due)}</strong>
                    </p>
                  )}
                <Button type="button" className="w-full h-12 text-base bg-emerald-700 hover:bg-emerald-800 text-white" disabled={busy || !!choice.problem} onClick={clear} data-testid="clear-duplicate-save">{busy ? 'Saving…' : 'Clear this account'}</Button>
                <Button type="button" variant="outline" className="w-full h-11" disabled={busy} onClick={() => goTo(step + 1)}>{step + 1 < rows.length ? 'Skip to next customer' : 'Close'}</Button>
                <button type="button" className="block w-full text-center text-sm text-slate-600 underline py-1" disabled={busy} onClick={() => setSwapped((on) => !on)}>The other bill is the right one</button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Invoices that carry an older balance which is also still open on its own bill. */
function DoubleBalances({ rows, onDone }) {
  const [busy, setBusy] = useState('');
  const fix = async (row) => {
    if (!window.confirm(`Take ${formatCurrency(row.counted)} old balance off ${row.invoiceNumber}? The same money stays due on ${row.otherBills.join(', ')}.`)) return;
    setBusy(row.invoiceId);
    try {
      await invoicesAPI.update(row.invoiceId, { previousBalance: row.previousBalance - row.counted });
      toast.success(`${row.invoiceNumber} corrected`);
      onDone();
    } catch (error) {
      toast.error(messageOf(error, 'Correction could not be saved'));
    } finally {
      setBusy('');
    }
  };
  return (
    <details className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 space-y-2" data-testid="double-balances">
      <summary className="font-semibold text-amber-900 cursor-pointer">Old balance counted twice ({rows.length})</summary>
      <p className="text-xs text-amber-800">These invoices include an older balance that is still open on its own bill, so the customer looks like they owe it twice. Correct them from the top.</p>
      <div className="space-y-2 max-h-80 overflow-y-auto">
        {rows.map((row) => (
          <div key={row.invoiceId} className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-white rounded-xl border px-3 py-2 text-sm">
            <div className="flex-1 min-w-[180px]">
              <p className="font-semibold">{row.customerName || 'Customer'}</p>
              <p className="text-xs text-slate-500">
                <Link className="underline" to={`/invoices/${row.invoiceId}`}>{row.invoiceNumber}</Link> · {formatDate(row.date)} · Also on {row.otherBills.join(', ')}
              </p>
            </div>
            <span>Counted twice <strong>{formatCurrency(row.counted)}</strong></span>
            <Button size="sm" variant="outline" disabled={!!busy} onClick={() => fix(row)}>{busy === row.invoiceId ? 'Saving…' : 'Correct'}</Button>
          </div>
        ))}
      </div>
    </details>
  );
}

/** Customers holding credit, with a way to hand the money back. */
export function CustomerCredits({ customers, isAdmin, onDone }) {
  const [customer, setCustomer] = useState(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const holders = customers.filter((row) => row.id !== 'cust_walkin' && Number(row.creditBalance) > 0.009);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await customersAPI.refund(customer.id, { amount: Number(amount), notes: reason.trim() });
      toast.success('Money returned and customer credit reduced');
      setCustomer(null);
      onDone();
    } catch (error) {
      toast.error(messageOf(error, 'Refund could not be saved'));
    } finally {
      setBusy(false);
    }
  };

  if (!holders.length) return null;
  return (
    <details className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3" data-testid="customer-credits">
      <summary className="font-semibold text-sky-900 cursor-pointer">Customers with credit ({holders.length})</summary>
      <p className="text-xs text-sky-800 mt-1">This money can be used on their next order, or returned.</p>
      <div className="space-y-2 mt-2 max-h-72 overflow-y-auto">
        {holders.map((row) => (
          <div key={row.id} className="flex flex-wrap items-center gap-2 bg-white rounded-xl border px-3 py-2 text-sm">
            <span className="font-semibold flex-1">{row.name}</span>
            <strong>{formatCurrency(row.creditBalance)}</strong>
            {isAdmin && (
              <Button size="sm" variant="outline" onClick={() => { setCustomer(row); setAmount(String(row.creditBalance)); setReason(''); }}>Return money</Button>
            )}
          </div>
        ))}
      </div>
      <CorrectionDialog
        open={!!customer}
        title="Return customer money"
        description={`${customer?.name || ''} · Credit ${formatCurrency(customer?.creditBalance || 0)}`}
        reason={reason}
        setReason={setReason}
        action="Money returned"
        busy={busy}
        onSubmit={submit}
        onClose={() => setCustomer(null)}
      >
        <div>
          <Label htmlFor="refund-amount">Amount *</Label>
          <Input id="refund-amount" type="number" min="0.01" max={customer?.creditBalance} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </div>
      </CorrectionDialog>
    </details>
  );
}
