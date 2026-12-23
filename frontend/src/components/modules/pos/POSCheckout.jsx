import React from 'react';
import { Banknote, Building2, CreditCard, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { tenderSuggestions } from '@/utils/posSale';
import { slipMoney } from '@/utils/slipMoney';

const METHODS = [
  { key: 'Cash', label: 'Cash', icon: Banknote },
  { key: 'Card', label: 'Card', icon: CreditCard },
  { key: 'Bank Transfer', label: 'Bank', icon: Building2 },
];

/** Bill, payment and the one button that finishes the sale. */
export default function POSCheckout({
  bill, tender, form, onForm, adjusting, onAdjusting, receivedRef, busy, disabled, autoPrint, onPay,
}) {
  const { subtotal, discount, tax, payable } = bill;
  const adjusted = discount > 0 || tax > 0;
  const label = busy ? 'Saving…' : tender.due > 0
    ? `Save sale · Rs ${slipMoney(tender.due)} on account`
    : `Complete sale · Rs ${slipMoney(payable)}`;
  return (
    <div className="shrink-0 space-y-2.5 border-t [@media(max-height:720px)]:space-y-1.5 border-stone-300 bg-white px-3 pb-[max(.75rem,env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-8px_20px_-16px_rgba(60,30,10,.4)]" data-testid="pos-tender-glass">
      <div>
        {adjusting && (
          <div className="mt-1.5 grid grid-cols-[1fr_6rem] gap-2">
            <div className="flex">
              <Input id="pos-discount" type="number" min="0" inputMode="decimal" value={form.discountValue} onChange={(e) => onForm({ discountValue: e.target.value })}
                className="h-9 rounded-r-none border-stone-300" placeholder="Discount" aria-label="Discount" />
              {[['amount', 'Rs'], ['percent', '%']].map(([type, text]) => (
                <button key={type} type="button" aria-pressed={form.discountType === type} onClick={() => onForm({ discountType: type })}
                  className={`h-9 w-10 border border-l-0 border-stone-300 text-xs font-bold last:rounded-r-lg ${form.discountType === type ? 'bg-ink text-white' : 'bg-white text-stone-600'}`}>{text}</button>
              ))}
            </div>
            <Input id="pos-tax" type="number" min="0" inputMode="decimal" value={form.taxPercent} onChange={(e) => onForm({ taxPercent: e.target.value })} className="h-9 border-stone-300" placeholder="Tax %" aria-label="Tax percent" />
          </div>
        )}
        {adjusted && (
          <p className="mt-1 flex justify-end gap-3 text-[13px] tabular-nums text-stone-600">
            <span>Subtotal {slipMoney(subtotal)}</span>
            {discount > 0 && <span>Discount −{slipMoney(discount)}</span>}
            {tax > 0 && <span>Tax +{slipMoney(tax)}</span>}
          </p>
        )}
        <div className="flex items-center justify-between gap-3">
          <div>
            <span className="block text-sm font-semibold leading-tight text-ink">Total</span>
            <button type="button" className="-ml-1 rounded px-1 py-0.5 text-[13px] font-semibold text-primary hover:underline" aria-expanded={adjusting} onClick={() => onAdjusting(!adjusting)} data-testid="pos-adjust">
              {adjusting ? 'Hide discount and tax' : adjusted ? 'Change discount or tax' : 'Add discount or tax'}
            </button>
          </div>
          <span className="font-display text-[32px] font-extrabold leading-tight tabular-nums text-ink" data-testid="pos-payable">Rs {slipMoney(payable)}</span>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-xl bg-stone-100 p-1" role="group" aria-label="Payment method">
        {METHODS.map(({ key, label: text, icon: Icon }) => (
          <button key={key} type="button" aria-pressed={form.paymentMethod === key} data-testid={`pos-method-${text.toLowerCase()}`}
            onClick={() => onForm({ paymentMethod: key, ...(key === 'Cash' ? {} : { receivedAmount: '' }) })}
            className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-[13px] font-bold outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              form.paymentMethod === key ? 'bg-white text-primary shadow-sm' : 'text-stone-600 hover:text-ink'}`}>
            <Icon className="h-4 w-4" aria-hidden="true" />{text}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="rounded-xl border border-stone-300 px-3 py-1.5 focus-within:border-primary focus-within:shadow-[0_0_0_1px_hsl(var(--primary))]">
          <span className="flex justify-between text-xs text-stone-600">Customer paid <kbd className="hidden font-sans text-stone-400 lg:inline">F4</kbd></span>
          <input ref={receivedRef} type="number" min="0" inputMode="decimal" value={form.receivedAmount} onChange={(e) => onForm({ receivedAmount: e.target.value })}
            onFocus={(e) => e.target.select()} onKeyDown={(e) => { if (e.key === 'Enter') onPay(); }}
            className="w-full bg-transparent font-display text-xl font-bold tabular-nums text-ink outline-none placeholder:text-stone-400 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
            placeholder={slipMoney(payable)} data-testid="pos-received" />
        </label>
        <div className={`rounded-xl px-3 py-1.5 ${tender.due > 0 ? 'bg-amber-100 text-amber-950' : tender.change > 0 ? 'bg-emerald-700 text-white' : 'bg-stone-100 text-stone-600'}`} aria-live="polite">
          <span className="block text-xs">{tender.due > 0 ? 'Balance left' : 'Change to give'}</span>
          <span className="block font-display text-xl font-bold tabular-nums" data-testid="pos-change">{slipMoney(tender.due || tender.change)}</span>
        </div>
      </div>
      {form.paymentMethod === 'Cash' && payable > 0 && (
        <div className="flex gap-1.5">
          <Button type="button" variant="outline" className="h-9 flex-1 border-stone-300 px-1 text-[13px]" onClick={() => onForm({ receivedAmount: '' })}>Exact</Button>
          {tenderSuggestions(payable).map((amount) => (
            <Button key={amount} type="button" variant="outline" className="h-9 flex-1 border-stone-300 px-1 text-[13px] tabular-nums" onClick={() => onForm({ receivedAmount: String(amount) })}>{slipMoney(amount)}</Button>
          ))}
        </div>
      )}
      {tender.problem && <p role="alert" className="text-[13px] font-semibold text-red-700" data-testid="pos-tender-problem">{tender.problem}</p>}
      <Button className="h-[52px] w-full rounded-xl text-base [@media(max-height:720px)]:h-11 font-bold tabular-nums" disabled={disabled || busy} onClick={onPay} data-testid="pos-checkout">
        {autoPrint && <Printer className="!size-5" />}{label}
        <kbd className="ml-1 hidden rounded bg-white/20 px-1.5 font-sans text-[11px] font-semibold leading-5 lg:inline">F9</kbd>
      </Button>
    </div>
  );
}
