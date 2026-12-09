import React from 'react';
import { Calculator, Delete, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrency } from '@/utils/helpers';

const DIGITS = ['7', '8', '9', '4', '5', '6', '1', '2', '3'];

export default function POSQuantityPad({ selection, value, onChange, onAdd, inputRef, disabled, error }) {
  const quantity = /^[0-9]+$/.test(value) ? Number(value) : 0;
  const valid = Number.isSafeInteger(quantity) && quantity > 0;
  const locked = disabled || !selection;
  const typeDigit = (digit) => {
    const input = inputRef.current;
    const start = input.selectionStart ?? value.length;
    const end = input.selectionEnd ?? start;
    onChange(value.slice(0, start) + digit + value.slice(end));
    input.focus();
    // Restore the caret after React updates the controlled input.
    requestAnimationFrame(() => input.setSelectionRange(start + 1, start + 1));
  };
  const eraseDigit = () => {
    const input = inputRef.current;
    const end = input.selectionEnd ?? value.length;
    const start = input.selectionStart ?? end;
    const previous = start === end ? Math.max(0, start - 1) : start;
    onChange(value.slice(0, previous) + value.slice(end));
    input.focus();
    requestAnimationFrame(() => input.setSelectionRange(previous, previous));
  };

  return (
    <form
      className="shrink-0 border-b border-stone-200 bg-[#f8f4ef] px-3 py-2"
      aria-labelledby="pos-quantity-heading"
      onSubmit={(event) => {
        event.preventDefault();
        if (!locked && valid) onAdd(quantity);
      }}
      data-testid="pos-quantity-pad"
    >
      <div className="mb-1 flex items-center gap-1.5">
        <Calculator className="h-4 w-4 text-primary" aria-hidden="true" />
        <h3 id="pos-quantity-heading" className="text-sm font-bold">Quantity keypad</h3>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.13fr)] items-start gap-2.5">
        <div className="min-w-0 space-y-1.5">
          <p className="break-words text-xs font-semibold" data-testid="pos-selected-product" aria-live="polite">
            {selection?.name || 'Select a product'}
          </p>
          {selection?.variationName && <p className="break-words text-xs text-stone-600">{selection.variationName}</p>}
          <Label htmlFor="pos-quantity-input" className="sr-only">Quantity to add</Label>
          <Input id="pos-quantity-input" ref={inputRef} inputMode="numeric" pattern="[0-9]+"
            autoComplete="off" value={value} onChange={(event) => onChange(event.target.value)}
            aria-invalid={Boolean(error)} aria-describedby={error ? 'pos-quantity-error' : undefined}
            placeholder="Qty" disabled={locked} className="h-9 bg-white text-base font-bold tabular-nums"
            data-testid="pos-quantity-input" />
          {selection && <p className="text-xs font-semibold text-primary">{formatCurrency(valid ? selection.rate * quantity : selection.rate)} {valid ? 'total' : 'each'}</p>}
          <Button type="submit" size="sm" className="h-8 w-full gap-1 px-1" disabled={locked || !valid} data-testid="pos-quantity-add">
            <Plus className="h-3.5 w-3.5" /> Add to cart
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-1" aria-label="Numeric keypad">
          {DIGITS.map((digit) => (
            <Button key={digit} type="button" size="sm" variant="outline" className="h-8 bg-white px-1"
              disabled={locked} onMouseDown={(event) => event.preventDefault()} onClick={() => typeDigit(digit)}>
              {digit}
            </Button>
          ))}
          <Button type="button" size="sm" variant="outline" className="h-8 bg-white px-1" disabled={locked}
            onMouseDown={(event) => event.preventDefault()} onClick={() => { onChange(''); inputRef.current.focus(); }}>
            Clear
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-8 bg-white px-1" disabled={locked}
            onMouseDown={(event) => event.preventDefault()} onClick={() => typeDigit('0')}>0</Button>
          <Button type="button" size="sm" variant="outline" className="h-8 bg-white px-1" aria-label="Delete digit"
            disabled={locked} onMouseDown={(event) => event.preventDefault()} onClick={eraseDigit}>
            <Delete className="h-4 w-4" />
          </Button>
        </div>
      </div>
      {error && <p id="pos-quantity-error" role="alert" className="mt-1 text-xs font-semibold text-red-700">{error}</p>}
    </form>
  );
}
