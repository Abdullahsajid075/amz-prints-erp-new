import { preparePaymentChime } from '@/utils/paymentSound';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { settingsAPI, vendorsAPI } from '@/services/api';
import { clearGasCache } from '@/services/gasClient';
import { formatCurrency, formatDate } from '@/utils/helpers';
import { useBrand } from '@/context/BrandContext';
import { allocateVendorPayment, toPaymentCents, vendorPaymentRequestId } from '@/utils/vendorPaymentAllocation';
import { openBlankWhatsAppTab } from '@/services/notifications';
import { openVendorPaymentWhatsApp } from '@/utils/vendorPaymentMessage';

const DEFAULT_METHODS = ['Cash', 'Bank Transfer', 'Cheque', 'Card'];
const money = (cents) => formatCurrency(cents / 100);

export default function VendorPaymentDialog({ vendor, onClose, onPayment }) {
  const { company } = useBrand();
  const [purchases, setPurchases] = useState([]);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState(DEFAULT_METHODS[0]);
  const [date, setDate] = useState(() => new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [methods, setMethods] = useState(DEFAULT_METHODS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const activeRequest = useRef(null);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState(null);
  const totalCents = purchases.reduce((sum, purchase) => sum + purchase.dueCents, 0);
  const amountCents = toPaymentCents(amount);
  const validAmount = amountCents > 0 && amountCents <= totalCents;
  const allocations = useMemo(() => validAmount ? allocateVendorPayment(purchases, amountCents) : [],
    [amountCents, purchases, validAmount]);
  const preview = useMemo(() => new Map(allocations.map((entry) => [entry.id, entry.amountCents])), [allocations]);

  const loadPayables = useCallback(async (fillAmount) => {
    setLoading(true);
    try {
      const { data } = await vendorsAPI.getPayables(vendor.id);
      if (!Array.isArray(data?.purchases)) throw new Error('The bills of this vendor are unavailable.');
      setPurchases(data.purchases);
      const balance = data.purchases.reduce((sum, row) => sum + row.dueCents, 0) / 100;
      if (fillAmount) setAmount(balance.toFixed(2));
      return balance;
    } catch (err) {
      setPurchases([]);
      setError(err.response?.data?.message || 'Could not load the vendor balance. Try again.');
    } finally {
      setLoading(false);
    }
  }, [vendor.id]);

  useEffect(() => {
    clearGasCache();
    loadPayables(true);
    settingsAPI.get().then(({ data }) => {
      const enabled = (data?.payments?.methods || []).filter((item) => item.enabled).map((item) => item.name);
      if (enabled.length) {
        setMethods(enabled);
        setMethod((current) => enabled.includes(current) ? current : enabled[0]);
      }
    }).catch(() => {});
  }, [loadPayables]);

  const handleSave = async (event) => {
    event.preventDefault();
    if (saving || loading || (!activeRequest.current && (!validAmount || !date || !method))) return;
    let pendingWindow = null;
    setError('');
    setSaving(true);
    try {
      const request = activeRequest.current || {
        requestId: vendorPaymentRequestId(), amountCents, date, method, notes, allocations,
      };
      activeRequest.current = request;
      if (vendor.phone) pendingWindow = openBlankWhatsAppTab();
      const playChime = preparePaymentChime();
      const { data } = await vendorsAPI.pay(vendor.id, request);
      if (!data?.payment?.id || !Array.isArray(data.allocations)) throw new Error('Payment confirmation is unavailable.');
      playChime?.();
      activeRequest.current = null;
      setUncertain(false);
      setAmount('');
      setNotes('');
      setReceipt({
        amount: request.amountCents,
        cleared: data.allocations.filter((entry) => entry.amountCents === entry.beforeCents).length,
        payment: data.payment,
        whatsapp: data.whatsapp?.status || (data.payment.partyPhone ? 'manual' : 'missing_phone'),
      });
      if ((data.whatsapp?.status || 'manual') === 'manual' && data.payment.partyPhone) {
        openVendorPaymentWhatsApp(data.payment, company, { pendingWindow });
        pendingWindow = null;
      }
      clearGasCache();
      toast.success('Vendor payment recorded');
      onPayment((await loadPayables(false)) ?? data.payment.balanceDue);
    } catch (err) {
      const status = err.response?.status;
      if (status === 409 || status === 400 || status === 403 || status === 404) {
        activeRequest.current = null;
        setUncertain(false);
        setError(err.response?.data?.message || 'Could not record the vendor payment.');
        if (status === 409) {
          clearGasCache();
          setAmount('');
          await loadPayables(false);
        }
      } else {
        setUncertain(true);
        setError('Payment confirmation is unavailable. Retry the same payment to check its status.');
      }
    } finally {
      if (pendingWindow && !pendingWindow.closed) pendingWindow.close();
      setSaving(false);
    }
  };

  const locked = saving || uncertain;
  // A recorded payment empties the boxes, which is not something left to save.
  const typedNext = !receipt || Boolean(amount || notes);
  return (
    <Dialog open guard={typedNext} onOpenChange={(open) => { if (!open && !locked) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Pay vendor · {vendor.name}</DialogTitle>
          <DialogDescription>Exact balances are cleared first, then the oldest bills. Orders still to come are not included.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSave} className="min-w-0 space-y-4">
          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-800">{error}</p>}
          {receipt && (
            <div className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
              <p role="status">
                {money(receipt.amount)} recorded. {receipt.cleared} {receipt.cleared === 1 ? 'bill cleared' : 'bills cleared'}.
              </p>
              {receipt.whatsapp === 'accepted' && <p className="mt-1 text-xs">Confirmation submitted to WhatsApp.</p>}
              {receipt.whatsapp === 'missing_phone' && <p className="mt-1 text-xs">Add a WhatsApp number to the vendor account.</p>}
              {receipt.whatsapp === 'disabled' && <p className="mt-1 text-xs">WhatsApp is disabled in Settings.</p>}
              {['sending', 'uncertain'].includes(receipt.whatsapp) && <p className="mt-1 text-xs">WhatsApp confirmation is pending.</p>}
              {receipt.whatsapp === 'manual' && receipt.payment.partyPhone && (
                <Button type="button" size="sm" variant="outline" className="mt-2"
                  onClick={() => openVendorPaymentWhatsApp(receipt.payment, company)}>
                  Open WhatsApp to send receipt
                </Button>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2">
            <span className="text-sm">Total pending</span>
            <strong data-testid="vendor-payment-total">{loading ? 'Loading…' : money(totalCents)}</strong>
          </div>
          {!loading && purchases.length === 0 && !error && <p className="text-sm text-muted-foreground">No unpaid bills.</p>}
          {purchases.length > 0 && (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label htmlFor="vendor-payment-amount">Payment amount</Label>
                  <Input id="vendor-payment-amount" value={amount} onChange={(e) => setAmount(e.target.value)}
                    inputMode="decimal" required disabled={locked} />
                </div>
                <div>
                  <Label htmlFor="vendor-payment-date">Payment date</Label>
                  <Input id="vendor-payment-date" type="date" value={date} onChange={(e) => setDate(e.target.value)}
                    required disabled={locked} />
                </div>
                <div>
                  <Label htmlFor="vendor-payment-method">Method</Label>
                  <Select value={method} onValueChange={setMethod} disabled={locked}>
                    <SelectTrigger id="vendor-payment-method"><SelectValue placeholder="Select method" /></SelectTrigger>
                    <SelectContent>{methods.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
              {amountCents > totalCents && <p className="text-sm text-red-700">Payment cannot exceed the total pending.</p>}
              <div>
                <Label htmlFor="vendor-payment-notes">Notes or transfer reference</Label>
                <Textarea id="vendor-payment-notes" rows={2} maxLength={2000} value={notes}
                  onChange={(e) => setNotes(e.target.value)} disabled={locked} />
              </div>
              <div className="overflow-x-auto rounded-lg border" role="region" aria-label="Purchase allocation" tabIndex={0}>
                <table className="w-full min-w-[360px] text-left text-sm">
                  <thead className="bg-muted text-xs font-semibold text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-2.5 py-2">Bill</th>
                      <th scope="col" className="px-2.5 py-2 text-right">Pending</th>
                      <th scope="col" className="px-2.5 py-2 text-right">Applying</th>
                      <th scope="col" className="px-2.5 py-2 text-right">Remaining</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {purchases.map((purchase) => {
                      const applying = preview.get(purchase.id) || 0;
                      return (
                        <tr key={purchase.id} data-testid={`vendor-payable-${purchase.id}`}>
                          <th scope="row" className="px-2.5 py-2 font-medium">
                            {purchase.number}
                            {purchase.date && <span className="block text-xs font-normal text-muted-foreground">{formatDate(purchase.date)}</span>}
                          </th>
                          <td className="whitespace-nowrap px-2.5 py-2 text-right">{money(purchase.dueCents)}</td>
                          <td className="whitespace-nowrap px-2.5 py-2 text-right">{applying ? money(applying) : '—'}</td>
                          <td className="whitespace-nowrap px-2.5 py-2 text-right">{money(purchase.dueCents - applying)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline" disabled={locked}>Close</Button></DialogClose>
            {!purchases.length && error && !uncertain && (
              <Button type="button" variant="outline" disabled={loading} onClick={() => { setError(''); loadPayables(true); }}>Reload balance</Button>
            )}
            {(purchases.length > 0 || uncertain) && (
              <Button type="submit" disabled={saving || loading || (!uncertain && (!validAmount || !date || !method))}>
                {saving ? 'Saving…' : uncertain ? 'Retry payment' : 'Record payment'}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
