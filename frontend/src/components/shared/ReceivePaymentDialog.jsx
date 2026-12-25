import React, { useEffect, useState } from 'react';
import { Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { invoicesAPI, ordersAPI } from '@/services/api';
import { useBrand } from '@/context/BrandContext';
import { finishPaymentRecording } from '@/utils/paymentActions';
import { preparePaymentChime } from '@/utils/paymentSound';
import { formatCurrency, invoiceBalanceDue } from '@/utils/helpers';

const METHODS = ['Cash', 'Bank Transfer', 'UPI', 'Card', 'Cheque'];
const localToday = () => new Date().toLocaleDateString('en-CA');

/**
 * The one place to receive money from a customer, opened from an order or an
 * invoice. Pass `order` or `invoice`; `onSaved` gets the server's answer.
 */
export default function ReceivePaymentDialog({ order, invoice, onClose, onSaved }) {
  const { company } = useBrand();
  const [saving, setSaving] = useState(false);
  const [data, setData] = useState({ amount: '', method: 'Cash', notes: '', date: localToday() });
  const target = invoice || order;
  const total = Number(target?.totalAmount || 0) + (invoice ? Number(invoice.previousBalance || 0) : 0);
  const balance = invoice
    ? invoiceBalanceDue(invoice)
    : Math.max(0, Number(order?.balanceAmount ?? (total - Number(order?.advancePayment || 0))));
  const code = invoice ? invoice.invoiceNumber : order?.orderId;
  const targetId = target?.id;

  useEffect(() => {
    if (targetId) setData({ amount: balance > 0 ? balance : '', method: 'Cash', notes: '', date: localToday() });
    // Only a newly opened order or invoice resets what was typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetId]);

  const set = (key) => (value) => setData((current) => ({ ...current, [key]: value }));

  const save = async (event) => {
    event.preventDefault();
    // The dialog can sit inside another form.
    event.stopPropagation();
    const amount = Number(data.amount) || 0;
    if (!(amount > 0)) {
      toast.error('Enter a valid amount');
      return;
    }
    setSaving(true);
    try {
      const playChime = preparePaymentChime();
      const response = invoice
        ? await invoicesAPI.pay(invoice.id, { ...data, amount })
        : await ordersAPI.pay(order.id, { ...data, amount });
      const saved = response.data || {};
      playChime?.();
      const invoiceNumber = saved.invoice?.invoiceNumber;
      toast.success(invoiceNumber ? `Payment saved on invoice ${invoiceNumber}` : `Payment saved on order ${code}`);
      if (Number(saved.extra) > 0) toast.message(`Extra ${formatCurrency(saved.extra)} saved as customer credit`);
      onClose();
      onSaved?.(saved);
      await finishPaymentRecording(saved.payment || saved, {
        company,
        extras: {
          customerName: target.customerName,
          customerPhone: target.customerPhone,
          customerEmail: target.customerEmail,
          reference: code,
          balanceDue: (invoice ? saved.invoice : saved.order)?.balanceAmount,
          totalAmount: total,
        },
        notify: true,
        sendEmail: false,
      });
    } catch (error) {
      toast.error(error?.response?.data?.message || error?.message || 'Payment could not be saved');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!target} onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="max-w-md" data-testid="receive-payment-dialog">
        <DialogHeader>
          <DialogTitle>Receive Payment</DialogTitle>
          <DialogDescription>
            {code} · {target?.customerName}
            {order && !invoice && (order.invoiceNumber
              ? ` · also updates invoice ${order.invoiceNumber}`
              : ' · will move to the invoice when it is made')}
          </DialogDescription>
        </DialogHeader>
        {target && (
          <form onSubmit={save} className="space-y-3">
            <div className="rounded-lg bg-emerald-50 border border-emerald-100 p-3 text-sm space-y-1">
              <div className="flex justify-between"><span>Total</span><strong>{formatCurrency(total)}</strong></div>
              <div className="flex justify-between"><span>Balance due</span><strong className="text-emerald-700">{formatCurrency(balance)}</strong></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="receive-amount">Amount *</Label>
                <Input id="receive-amount" type="number" min="0.01" step="0.01" value={data.amount} onChange={(e) => set('amount')(e.target.value)} required autoFocus />
              </div>
              <div>
                <Label htmlFor="receive-date">Date</Label>
                <Input id="receive-date" type="date" value={data.date} onChange={(e) => set('date')(e.target.value)} required />
              </div>
            </div>
            <div>
              <Label>Payment method</Label>
              <Select value={data.method} onValueChange={set('method')}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{METHODS.map((method) => <SelectItem key={method} value={method}>{method}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="receive-note">Note</Label>
              <Input id="receive-note" value={data.notes} onChange={(e) => set('notes')(e.target.value)} placeholder="Receipt / transfer reference" />
            </div>
            <DialogFooter className="gap-2">
              <DialogClose asChild><Button type="button" variant="outline" disabled={saving}>Close</Button></DialogClose>
              <Button type="submit" className="text-white" style={{ backgroundColor: '#c84208' }} disabled={saving} data-testid="receive-payment-save">
                <Wallet className="h-4 w-4 mr-1" />{saving ? 'Saving…' : 'Save & print receipt'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
