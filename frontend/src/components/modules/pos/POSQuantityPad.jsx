import React from 'react';
import { Calculator, Delete, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrency } from '@/utils/helpers';

const DIGITS = ['7', '8', '9', '4', '5', '6', '1', '2', '3'];

export default function POSQuantityPad({ selection, value, onChange, onAdd, inputRef, disabled, error, mobile }) {
  const quantity = /^[0-9]+$/.test(value) ? Number(value) : 0;
  const valid = Number.isSafeInteger(quantity) && quantity > 0;
  const locked = disabled || !selection;
  const typeDigit = (digit) => {
    const input = inputRef.current;
    const editing = document.activeElement === input;
    const start = editing ? input.selectionStart ?? value.length : value.length;
    const end = editing ? input.selectionEnd ?? start : start;
    onChange(value.slice(0, start) + digit + value.slice(end));
    if (!mobile || editing) {
      input.focus();
      requestAnimationFrame(() => input.setSelectionRange(start + 1, start + 1));
    }
  };
  const eraseDigit = () => {
    const input = inputRef.current;
    const editing = document.activeElement === input;
    const end = editing ? input.selectionEnd ?? value.length : value.length;
    const start = editing ? input.selectionStart ?? end : end;
    const previous = start === end ? Math.max(0, start - 1) : start;
    onChange(value.slice(0, previous) + value.slice(end));
    if (!mobile || editing) {
      input.focus();
      requestAnimationFrame(() => input.setSelectionRange(previous, previous));
    }
  };

  return (
    <form
      className="shrink-0 border-b border-stone-200 bg-[#f8f4ef] px-3 py-3 lg:py-2"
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
      <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-start gap-2.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.13fr)] lg:gap-y-1.5">
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold lg:text-xs" data-testid="pos-selected-product" aria-live="polite">
            {selection?.name || 'Select a product'}
          </p>
          {selection?.variationName && <p className="break-words text-xs text-stone-600">{selection.variationName}</p>}
          {selection && <p className="mt-0.5 text-xs font-semibold text-primary">{formatCurrency(valid ? selection.rate * quantity : selection.rate)} {valid ? 'total' : 'each'}</p>}
        </div>
        <div className="min-w-0 lg:col-start-1">
          <Label htmlFor="pos-quantity-input" className="sr-only">Quantity to add</Label>
          <Input id="pos-quantity-input" ref={inputRef} inputMode="numeric" enterKeyHint="done" pattern="[0-9]+"
            autoComplete="off" value={value} onChange={(event) => onChange(event.target.value)}
            aria-invalid={Boolean(error)} aria-describedby={error ? 'pos-quantity-error' : undefined}
            placeholder="Qty" disabled={locked} className="h-11 bg-white text-center text-base font-bold tabular-nums lg:h-9 lg:text-left"
            data-testid="pos-quantity-input" />
        </div>
        <div className="col-span-2 grid grid-cols-3 gap-1.5 lg:col-span-1 lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:gap-1" aria-label="Numeric keypad">
          {DIGITS.map((digit) => (
            <Button key={digit} type="button" size="sm" variant="outline" className="h-12 touch-manipulation bg-white px-1 text-lg lg:h-8 lg:text-xs"
              disabled={locked} onMouseDown={(event) => event.preventDefault()} onClick={() => typeDigit(digit)}>
              {digit}
            </Button>
          ))}
          <Button type="button" size="sm" variant="outline" className="h-12 touch-manipulation bg-white px-1 lg:h-8" disabled={locked}
            onMouseDown={(event) => event.preventDefault()} onClick={() => { onChange(''); if (!mobile) inputRef.current.focus(); }}>
            Clear
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-12 touch-manipulation bg-white px-1 text-lg lg:h-8 lg:text-xs" disabled={locked}
            onMouseDown={(event) => event.preventDefault()} onClick={() => typeDigit('0')}>0</Button>
          <Button type="button" size="sm" variant="outline" className="h-12 touch-manipulation bg-white px-1 lg:h-8" aria-label="Delete digit"
            disabled={locked} onMouseDown={(event) => event.preventDefault()} onClick={eraseDigit}>
            <Delete className="h-4 w-4" />
          </Button>
        </div>
        <Button type="submit" size="sm" className="col-span-2 h-12 w-full gap-1 px-1 text-sm lg:col-span-1 lg:col-start-1 lg:h-8 lg:text-xs"
          disabled={locked || !valid} data-testid="pos-quantity-add">
          <Plus className="h-3.5 w-3.5" /> Add to cart
        </Button>
      </div>
      {error && <p id="pos-quantity-error" role="alert" className="mt-1 text-xs font-semibold text-red-700">{error}</p>}
    </form>
  );
}
