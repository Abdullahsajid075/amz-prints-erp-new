import React, { useState } from 'react';
import { Lock, Trash2, Unlock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import ProductOptionPicker from '@/components/shared/ProductOptionPicker';
import { defaultChoices, selectionFields } from '@/utils/productOptions';
import { slipMoney } from '@/utils/slipMoney';

const rs = (amount) => `Rs ${slipMoney(amount)}`;

/** Each form mounts when it opens, so it always starts empty. */
function FormDialog({ title, description, onClose, onSubmit, submitLabel, busyLabel, busy, icon, disabled, children }) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-w-md">
        <form onSubmit={(event) => { event.preventDefault(); if (!busy && !disabled) onSubmit(); }} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {children}
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline" disabled={busy}>Cancel</Button></DialogClose>
            <Button type="submit" disabled={busy || disabled}>{icon}{busy ? busyLabel : submitLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({ id, label, ...props }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} autoComplete="off" {...props} onChange={(event) => props.onChange(event.target.value)} />
    </div>
  );
}

export function OpenRegisterDialog({ busy, onClose, onOpen }) {
  const [float, setFloat] = useState('');
  const [note, setNote] = useState('');
  return (
    <FormDialog title="Open register" description="Count the cash already in the drawer before the first sale."
      onClose={onClose} onSubmit={() => onOpen({ openingFloat: Number(float) || 0, note })} submitLabel="Open register" busyLabel="Opening…" busy={busy} icon={<Unlock />}>
      <Field id="pos-float" label="Cash in the drawer now" type="number" min="0" inputMode="decimal" placeholder="0" value={float} onChange={setFloat} autoFocus />
      <Field id="pos-open-note" label="Note (optional)" value={note} onChange={setNote} />
    </FormDialog>
  );
}

export function CloseRegisterDialog({ register, busy, onClose, onSubmit }) {
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const { totals = {}, cashMovements = {}, current } = register;
  const expected = Number(current?.openingFloat || 0) + Number(totals.cashSales || 0) + Number(cashMovements.net || 0);
  const entered = counted.trim() !== '';
  const gap = Math.round((Number(counted) - expected) * 100) / 100;
  return (
    <FormDialog title="Close register" description="Count the cash in the drawer. The closing slip prints when you finish."
      onClose={onClose} onSubmit={() => onSubmit({ countedCash: Number(counted), note })} submitLabel="Close register" busyLabel="Closing…" busy={busy} disabled={!entered || busy} icon={<Lock />}>
      <dl className="space-y-1 rounded-xl bg-stone-100 px-3 py-2.5 text-sm tabular-nums [&>div]:flex [&>div]:justify-between">
        <div><dt>Opening cash</dt><dd>{rs(current?.openingFloat)}</dd></div>
        <div><dt>Cash sales</dt><dd>{rs(totals.cashSales)}</dd></div>
        <div><dt>Cash in</dt><dd>{rs(cashMovements.cashIn)}</dd></div>
        <div><dt>Cash out</dt><dd>−{rs(cashMovements.cashOut)}</dd></div>
        <div className="border-t border-stone-300 pt-1 font-bold"><dt>Should be in the drawer</dt><dd data-testid="pos-expected-cash">{rs(expected)}</dd></div>
      </dl>
      <Field id="pos-counted" label="Cash you counted" type="number" min="0" inputMode="decimal" value={counted} onChange={setCounted} autoFocus />
      {entered && (
        <p className={`text-sm font-bold ${gap ? 'text-red-700' : 'text-emerald-700'}`} aria-live="polite" data-testid="pos-variance">
          {gap === 0 ? 'Matches exactly' : `${gap > 0 ? 'Extra' : 'Short'} by ${rs(Math.abs(gap))}`}
        </p>
      )}
      <Field id="pos-close-note" label="Note (optional)" value={note} onChange={setNote} />
    </FormDialog>
  );
}

export function CashMovementDialog({ type, busy, onClose, onSubmit }) {
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const cashIn = type === 'in';
  return (
    <FormDialog title={cashIn ? 'Cash in' : 'Cash out'}
      description={cashIn ? 'Cash added to the drawer that is not a sale.' : 'Cash taken from the drawer, such as a courier payment.'}
      onClose={onClose} onSubmit={() => onSubmit({ amount: Number(amount), reason: reason.trim(), note })}
      submitLabel={cashIn ? 'Add cash' : 'Take cash out'} busyLabel="Saving…" busy={busy} disabled={!(Number(amount) > 0) || !reason.trim()}>
      <Field id="pos-cash-amount" label="Amount" type="number" min="0" inputMode="decimal" value={amount} onChange={setAmount} autoFocus />
      <Field id="pos-cash-reason" label="Reason" value={reason} onChange={setReason} placeholder={cashIn ? 'Change for the drawer' : 'Courier payment'} />
      <Field id="pos-cash-note" label="Note (optional)" value={note} onChange={setNote} />
    </FormDialog>
  );
}

export function NewCustomerDialog({ initial, busy, onClose, onSubmit }) {
  const typedPhone = /^[\d\s+-]{6,}$/.test(initial.trim());
  const [name, setName] = useState(typedPhone ? '' : initial.trim());
  const [phone, setPhone] = useState(typedPhone ? initial.trim() : '');
  return (
    <FormDialog title="New customer" description="Added to your customer list and selected for this sale."
      onClose={onClose} onSubmit={() => onSubmit({ name: name.trim(), phone: phone.trim() })} submitLabel="Add customer" busyLabel="Adding…" busy={busy} disabled={!name.trim() || !phone.trim()}>
      <Field id="pos-customer-name" label="Name" value={name} onChange={setName} autoFocus />
      <Field id="pos-customer-phone" label="Phone" type="tel" inputMode="tel" value={phone} onChange={setPhone} placeholder="03xx xxxxxxx" />
    </FormDialog>
  );
}

export function VariationDialog({ product, chosen, onClose, onPick, onCloseAutoFocus }) {
  const groups = product.optionGroups;
  const [ids, setIds] = useState(() => chosen || defaultChoices(groups));
  // One thing to choose is one tap. With more, the price follows the choices and Add confirms.
  const single = groups.length === 1 && groups[0].required && groups[0].type !== 'check';
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }} guard={false}>
      <DialogContent className="max-h-[92dvh] max-w-md overflow-y-auto" onCloseAutoFocus={onCloseAutoFocus} data-testid="pos-variation-dialog">
        <DialogHeader>
          <DialogTitle>{product.name}</DialogTitle>
          <DialogDescription>{single ? `Choose the ${groups[0].name}` : 'Choose what the customer wants'}</DialogDescription>
        </DialogHeader>
        {single ? (
          <div className="grid gap-2">
            {groups[0].choices.map((choice) => (
              <Button key={choice.id} type="button" variant="outline" className="h-12 justify-between text-[15px]" onClick={() => onPick([choice.id])}>
                <span>{choice.name}</span>
                <span className="tabular-nums">{rs(selectionFields(product, [choice.id]).rate)}</span>
              </Button>
            ))}
          </div>
        ) : (
          <>
            <ProductOptionPicker groups={groups} value={ids} onChange={setIds} testId="pos-options" />
            <Button type="button" className="h-12 w-full justify-between px-5 text-[15px] font-bold" onClick={() => onPick(ids)} disabled={groups.some((group) => group.required && !group.choices.some((choice) => ids.includes(choice.id)))} data-testid="pos-options-add">
              <span>Add to sale</span>
              <span className="tabular-nums">{rs(selectionFields(product, ids).rate)}</span>
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function HeldSalesDialog({ sales, onClose, onResume, onRemove }) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Sales on hold</DialogTitle>
          <DialogDescription>Kept on this computer. Anything in the cart now is put on hold when you resume one.</DialogDescription>
        </DialogHeader>
        <ul className="max-h-[55vh] divide-y divide-stone-200 overflow-y-auto">
          {sales.map((sale) => (
            <li key={sale.id} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{sale.customerName || 'Walk-in'} · {rs(sale.cart.reduce((sum, i) => sum + i.quantity * i.rate, 0))}</p>
                <p className="truncate text-xs text-stone-600">
                  {new Date(sale.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · {sale.cart.map((i) => i.name).join(', ')}
                </p>
              </div>
              <Button type="button" variant="ghost" size="icon" className="text-stone-500 hover:text-red-700" onClick={() => onRemove(sale)} aria-label={`Remove held sale for ${sale.customerName || 'Walk-in'}`}><Trash2 /></Button>
              <Button type="button" onClick={() => onResume(sale)} data-testid="pos-resume">Resume</Button>
            </li>
          ))}
          {!sales.length && <li className="py-6 text-center text-sm text-stone-600">No sales on hold</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
