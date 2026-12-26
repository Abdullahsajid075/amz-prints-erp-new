import { lineChoices } from '@/utils/productOptions';
import React, { useEffect, useRef, useState } from 'react';
import { DndContext, PointerSensor, KeyboardSensor, useSensor, useSensors, closestCenter } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Delete, GripVertical, Minus, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { slipMoney } from '@/utils/slipMoney';

export const lineKeyOf = (item) => [item.productId, ...lineChoices(item).sort()].join('::');

/**
 * Quantity box. A new item is focused with its quantity selected, so typing 500
 * sets it at once. Text that is not a plain quantity goes to the barcode lookup,
 * because a scanner types into whichever box is focused.
 */
function QuantityInput({ item, focusToken, onCommit, onScan, onDone }) {
  const [draft, setDraft] = useState(null);
  const ref = useRef(null);
  const cancelled = useRef(false);
  useEffect(() => {
    if (!focusToken) return;
    ref.current?.focus({ preventScroll: true });
    ref.current?.select();
    ref.current?.closest('li')?.scrollIntoView({ block: 'nearest' });
  }, [focusToken]);
  const commit = () => {
    if (draft !== null && !cancelled.current && /^\d{1,7}$/.test(draft) && Number(draft) > 0) onCommit(Number(draft));
    cancelled.current = false;
    setDraft(null);
  };
  return (
    <input
      ref={ref}
      inputMode="numeric"
      enterKeyHint="done"
      autoComplete="off"
      value={draft ?? item.quantity}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          cancelled.current = true;
          event.currentTarget.blur();
        }
        if (event.key !== 'Enter') return;
        event.preventDefault();
        if (draft && onScan(draft)) cancelled.current = true;
        event.currentTarget.blur();
        onDone();
      }}
      className="h-9 w-16 border-x border-stone-300 bg-white text-center text-[15px] font-bold tabular-nums outline-none focus:bg-orange-50 focus:shadow-[inset_0_0_0_2px_hsl(var(--primary))]"
      aria-label={`Quantity of ${item.name}`}
      data-testid={`pos-cart-qty-${item.productId}`}
    />
  );
}

function CartLine({ item, active, focusToken, onActivate, onQuantity, onRemove, onScan, onDone }) {
  const id = lineKeyOf(item);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.6 : 1 }}
      onPointerDown={onActivate} onFocus={onActivate}
      className={`flex gap-1 border-b border-stone-200 py-2 pl-1 pr-3 ${active ? 'bg-orange-50/70' : 'bg-white'}`}
      data-testid={`pos-cart-line-${item.productId}`}>
      <button type="button" className="flex w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-stone-300 hover:text-stone-600"
        data-testid={`pos-cart-drag-${item.productId}`} {...attributes} {...listeners} aria-label={`Move ${item.name}`}>
        <GripVertical className="h-4 w-4" />
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 break-words text-sm font-semibold leading-snug text-ink">{item.name}</p>
          <p className="shrink-0 font-display text-[15px] font-bold leading-snug tabular-nums text-ink">{slipMoney(item.quantity * item.rate)}</p>
        </div>
        <div className="mt-1.5 flex items-center gap-2">
          <div className="flex overflow-hidden rounded-lg border border-stone-300">
            <button type="button" className="flex h-9 w-9 items-center justify-center hover:bg-stone-100" onClick={() => onQuantity(item.quantity - 1)}
              aria-label={`One less ${item.name}`} data-testid={`pos-cart-minus-${item.productId}`}><Minus className="h-4 w-4" /></button>
            <QuantityInput item={item} focusToken={focusToken} onCommit={onQuantity} onScan={onScan} onDone={onDone} />
            <button type="button" className="flex h-9 w-9 items-center justify-center hover:bg-stone-100" onClick={() => onQuantity(item.quantity + 1)}
              aria-label={`One more ${item.name}`} data-testid={`pos-cart-plus-${item.productId}`}><Plus className="h-4 w-4" /></button>
          </div>
          <span className="text-xs tabular-nums text-stone-600">× {slipMoney(item.rate)}</span>
          <button type="button" className="ml-auto flex h-9 w-9 items-center justify-center rounded-lg text-stone-400 hover:bg-red-50 hover:text-red-700"
            onClick={onRemove} aria-label={`Remove ${item.name}`}><Trash2 className="h-4 w-4" /></button>
        </div>
      </div>
    </li>
  );
}

/** On-screen digits for a touch till; they set the quantity of the highlighted line. */
export function POSKeypad({ item, onQuantity }) {
  const [typed, setTyped] = useState({ key: '', text: '' });
  const key = item ? lineKeyOf(item) : '';
  const text = typed.key === key ? typed.text : '';
  const type = (next) => {
    if (next && !onQuantity(item, Number(next))) return;
    setTyped({ key, text: next });
  };
  return (
    <div className="shrink-0 border-b border-stone-200 bg-stone-50 px-3 py-2" data-testid="pos-quantity-pad">
      <p className="mb-1.5 truncate text-xs text-stone-600">{item ? <>Quantity of <b className="text-ink">{item.name}</b></> : 'Add a product, then tap its quantity here'}</p>
      <div className="grid grid-cols-6 gap-1.5">
        {['1', '2', '3', '4', '5', 'back', '6', '7', '8', '9', '0', 'C'].map((digit) => (
          <Button key={digit} type="button" variant="outline" className="h-10 bg-white px-0 text-base" disabled={!item}
            onMouseDown={(event) => event.preventDefault()}
            aria-label={{ back: 'Delete digit', C: 'Clear quantity' }[digit]}
            onClick={() => {
              if (digit === 'back') type(text.slice(0, -1));
              else if (digit === 'C') setTyped({ key, text: '' });
              else if (text || digit !== '0') type(text + digit);
            }}>
            {digit === 'back' ? <Delete /> : digit}
          </Button>
        ))}
      </div>
    </div>
  );
}

export default function POSCart({ cart, activeKey, focus, onActivate, onQuantity, onRemove, onMove, onScan, onDone }) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter}
      onDragEnd={({ active, over }) => { if (over && active.id !== over.id) onMove(active.id, over.id); }}>
      <SortableContext items={cart.map(lineKeyOf)} strategy={verticalListSortingStrategy}>
        <ul>
          {cart.map((item) => {
            const key = lineKeyOf(item);
            return (
              <CartLine key={key} item={item} active={key === activeKey} focusToken={focus.key === key ? focus.at : 0}
                onActivate={() => onActivate(key)} onQuantity={(n) => onQuantity(item, n)} onRemove={() => onRemove(key)} onScan={onScan} onDone={onDone} />
            );
          })}
        </ul>
      </SortableContext>
    </DndContext>
  );
}
