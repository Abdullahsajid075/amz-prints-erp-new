import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { customersAPI, invoicesAPI, paymentsAPI } from '@/services/api';
import { formatCurrency, formatDate } from '@/utils/helpers';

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

  const reload = () => { load(); onDone(); };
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
    <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 space-y-2" data-testid="payment-mismatches">
      <h2 className="font-semibold text-rose-900">Order and invoice payments that differ ({rows.length})</h2>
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
    </div>
    </>
  );
}

/** One order on two invoices: the customer was billed twice, and often the payment was entered on both. */
function DuplicateInvoices({ rows, onDone }) {
  const [current, setCurrent] = useState(null);
  const [picked, setPicked] = useState(0);
  const [busy, setBusy] = useState(false);
  const choice = current?.choices[picked];

  const open = (row) => {
    setCurrent(row);
    setPicked(row.choices[0].problem && !row.choices[1].problem ? 1 : 0);
  };
  const clear = async () => {
    setBusy(true);
    try {
      await invoicesAPI.clearDuplicate(choice.keep.id, choice.cancel.id);
      toast.success(`${current.customerName || 'Customer'}: ${choice.keep.invoiceNumber} stays, ${choice.cancel.invoiceNumber} is cancelled`);
      setCurrent(null);
      onDone();
    } catch (error) {
      toast.error(messageOf(error, 'The extra invoice could not be cleared'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 space-y-2" data-testid="duplicate-invoices">
      <h2 className="font-semibold text-rose-900">Same order on two invoices ({rows.length})</h2>
      <p className="text-xs text-rose-800">These customers were billed twice for one order. Clear the extra invoice, and the payments entered twice go with it.</p>
      <div className="space-y-2 max-h-96 overflow-y-auto">
        {rows.map((row) => (
          <div key={row.choices[0].keep.id + row.choices[0].cancel.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-white rounded-xl border px-3 py-2 text-sm">
            <div className="flex-1 min-w-[180px]">
              <p className="font-semibold">{row.customerName || 'Customer'}</p>
              <p className="text-xs text-slate-500">{row.orderIds.join(', ')} · {formatDate(row.date)}</p>
            </div>
            <div className="text-xs">
              {[row.choices[0].keep, row.choices[0].cancel].map((invoice) => (
                <span key={invoice.id} className="block">
                  <Link className="underline" to={`/invoices/${invoice.id}`}>{invoice.invoiceNumber}</Link> · Total {formatCurrency(invoice.total)} · Paid <strong>{formatCurrency(invoice.paid)}</strong>
                </span>
              ))}
            </div>
            <Button size="sm" variant="outline" onClick={() => open(row)}>Clear</Button>
          </div>
        ))}
      </div>
      <Dialog open={!!current} onOpenChange={(next) => { if (!next && !busy) setCurrent(null); }}>
        <DialogContent className="max-w-md" data-testid="clear-duplicate-dialog">
          <DialogHeader>
            <DialogTitle>Clear extra invoice</DialogTitle>
            <DialogDescription>{current?.customerName} · {current?.orderIds.join(', ')}</DialogDescription>
          </DialogHeader>
          {choice && (
            <div className="space-y-3 text-sm">
              <div>
                <Label>Which invoice is right?</Label>
                <div className="grid grid-cols-2 gap-2 mt-1">
                  {current.choices.map((option, index) => (
                    <button
                      key={option.keep.id}
                      type="button"
                      aria-pressed={index === picked}
                      onClick={() => setPicked(index)}
                      className={`rounded-xl border p-2 text-left ${index === picked ? 'border-emerald-600 bg-emerald-50' : 'bg-white'}`}
                    >
                      <strong className="block">{option.keep.invoiceNumber}</strong>
                      <span className="block text-xs text-slate-600">Total {formatCurrency(option.keep.total)}</span>
                      <span className="block text-xs text-slate-600">Paid {formatCurrency(option.keep.paid)}</span>
                    </button>
                  ))}
                </div>
              </div>
              {choice.problem ? <p className="text-rose-700">{choice.problem}</p> : (
                <ul className="list-disc pl-5 space-y-1 text-slate-700">
                  <li>{choice.cancel.invoiceNumber} is cancelled.</li>
                  {choice.cancelledPayments.length > 0 && (
                    <li>These payments are cancelled as entered twice: {choice.cancelledPayments.map((payment) => `${formatCurrency(payment.amount)} (${formatDate(payment.date)})`).join(', ')}.</li>
                  )}
                  {choice.creditBack > 0 && <li>{formatCurrency(choice.creditBack)} goes back to the customer&apos;s credit.</li>}
                  <li>{choice.keep.due > 0.009 ? `${formatCurrency(choice.keep.due)} stays due on ${choice.keep.invoiceNumber}.` : `${choice.keep.invoiceNumber} is fully paid.`}</li>
                </ul>
              )}
            </div>
          )}
          <DialogFooter className="gap-2">
            <DialogClose asChild><Button type="button" variant="outline" disabled={busy}>Close</Button></DialogClose>
            <Button type="button" variant="destructive" disabled={busy || !!choice?.problem} onClick={clear} data-testid="clear-duplicate-save">{busy ? 'Saving…' : 'Clear extra invoice'}</Button>
          </DialogFooter>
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
    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-2" data-testid="double-balances">
      <h2 className="font-semibold text-amber-900">Old balance counted twice ({rows.length})</h2>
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
    </div>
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
    <details className="rounded-2xl border border-sky-200 bg-sky-50 p-4" data-testid="customer-credits">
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
