import React, { useState } from 'react';
import { PackageCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrency } from '@/utils/helpers';
import { isTypedLine, purchaseLineName, purchaseLinesTotal } from '@/utils/purchaseOrder';
import { todayKey } from '@/utils/today';

/** What really came of an order. `onReceive` gets the changes that turn the order into its bill. */
export default function ReceivePurchaseDialog({ purchase, saving, onClose, onReceive }) {
  const [date, setDate] = useState(todayKey);
  const [billNumber, setBillNumber] = useState(purchase.vendorInvoiceNumber || '');
  const [lines, setLines] = useState(() => purchase.items.map((item) => ({ quantity: String(item.quantity), rate: item.rate ? String(item.rate) : '' })));
  const items = purchase.items.map((item, i) => ({
    ...item, orderedQuantity: item.quantity, quantity: Number(lines[i].quantity) || 0, rate: Number(lines[i].rate) || 0,
  }));
  const total = purchaseLinesTotal(items);
  const advance = Number(purchase.paidAmount) || 0;
  const short = items.some((item) => item.quantity < item.orderedQuantity);
  const change = (index, patch) => setLines(lines.map((line, i) => (i === index ? { ...line, ...patch } : line)));

  const submit = (event) => {
    event.preventDefault();
    if (!items.some((item) => item.quantity > 0)) {
      toast.error('Nothing arrived? Then cancel the order instead.');
      return;
    }
    const unpriced = items.find((item) => item.quantity > 0 && !(item.rate > 0));
    if (unpriced) {
      toast.error(`Enter the final rate of ${purchaseLineName(unpriced)}`);
      return;
    }
    onReceive({ status: 'Received', actualDeliveryDate: date, vendorInvoiceNumber: billNumber.trim(), items });
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="receive-dialog">
        <DialogHeader>
          <DialogTitle>Receive {purchase.poNumber}</DialogTitle>
          <DialogDescription>{purchase.vendorName}. Enter what really came. The bill is made for that.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="min-w-0 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><Label htmlFor="receive-date">Received on</Label><Input id="receive-date" type="date" value={date} max={todayKey()} onChange={(e) => setDate(e.target.value)} required /></div>
            <div><Label htmlFor="receive-bill">Vendor&apos;s bill no.</Label><Input id="receive-bill" value={billNumber} onChange={(e) => setBillNumber(e.target.value)} placeholder="Optional" /></div>
          </div>
          <ul className="space-y-2">
            {items.map((item, i) => (
              <li key={item._key || i} className="rounded-lg border p-2.5">
                <div className="flex items-start justify-between gap-3 text-sm">
                  <p className="min-w-0 break-words font-semibold text-ink">{purchaseLineName(item)}{isTypedLine(item) && <span className="ml-1.5 text-xs font-normal text-gray-600">Service / other</span>}</p>
                  <p className="shrink-0 text-xs text-gray-600">Ordered {item.orderedQuantity}</p>
                </div>
                <div className="mt-1.5 grid grid-cols-3 items-end gap-2">
                  <div>
                    <Label className="text-xs" htmlFor={`receive-qty-${i}`}>Received</Label>
                    <Input id={`receive-qty-${i}`} type="number" min="0" step="any" value={lines[i].quantity} onChange={(e) => change(i, { quantity: e.target.value })} data-testid={`receive-qty-${i}`} />
                  </div>
                  <div>
                    <Label className="text-xs" htmlFor={`receive-rate-${i}`}>Final rate</Label>
                    <Input id={`receive-rate-${i}`} type="number" min="0" step="any" value={lines[i].rate} onChange={(e) => change(i, { rate: e.target.value })} data-testid={`receive-rate-${i}`} />
                  </div>
                  <p className="pb-2 text-right text-sm font-bold text-ink">{formatCurrency(item.quantity * item.rate)}</p>
                </div>
              </li>
            ))}
          </ul>
          <dl className="space-y-1 rounded-lg bg-muted px-3 py-2 text-sm">
            {Math.abs(total - purchase.totalAmount) > 0.009 && <div className="flex justify-between text-gray-600"><dt>Ordered for</dt><dd>{formatCurrency(purchase.totalAmount)}</dd></div>}
            <div className="flex justify-between text-base font-bold text-ink"><dt>Final bill</dt><dd data-testid="receive-total">{formatCurrency(total)}</dd></div>
            {advance > 0 && <div className="flex justify-between text-gray-600"><dt>Advance paid</dt><dd>{formatCurrency(advance)}</dd></div>}
            {advance > 0 && <div className="flex justify-between font-semibold"><dt>Left to pay</dt><dd>{formatCurrency(Math.max(0, total - advance))}</dd></div>}
          </dl>
          {short && <p className="text-xs text-amber-800">The missing quantity is not billed and no longer expected. If it is still coming, make a new order for it.</p>}
          <DialogFooter className="gap-2">
            <DialogClose asChild><Button type="button" variant="outline" disabled={saving}>Back</Button></DialogClose>
            <Button type="submit" disabled={saving} data-testid="receive-save"><PackageCheck className="h-4 w-4" />{saving ? 'Saving…' : 'Receive and make bill'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
