import React, { useMemo, useRef, useState } from 'react';
import { ChevronDown, UserPlus, UserRound, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { customerMatchesQuery } from '@/utils/customerSearch';
import { isWalkIn } from '@/utils/posSale';

/** Who is buying. Walk-in until someone is picked; the list opens in place. */
export default function POSCustomer({ customers, selected, onSelect, onNew, inputRef }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const listRef = useRef(null);
  const matches = useMemo(() => {
    const people = customers.filter((c) => !isWalkIn(c));
    const found = query.trim() ? people.filter((c) => customerMatchesQuery(c, query.trim())) : people;
    return [...found].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))).slice(0, 50);
  }, [customers, query]);
  const walkIn = isWalkIn(selected);
  const close = () => { setOpen(false); setQuery(''); setIndex(0); };
  const pick = (customer) => { onSelect(customer); close(); };

  return (
    <div className="relative shrink-0 border-b border-stone-200 px-3 py-2"
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}>
      <div className="flex items-center gap-1.5">
        <div className="relative min-w-0 flex-1">
          <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-500" aria-hidden="true" />
          <Input
            ref={inputRef}
            className="h-10 rounded-lg border-stone-300 pl-9 pr-9 text-sm font-semibold placeholder:text-ink"
            placeholder={open ? 'Name or phone' : [selected.name || 'Walk-in', selected.phone].filter(Boolean).join(' · ')}
            value={query}
            role="combobox"
            aria-label={`Customer: ${selected.name || 'Walk-in'}. Search to change`}
            aria-expanded={open}
            aria-controls="pos-customer-options"
            aria-activedescendant={open && matches[index] ? `pos-customer-option-${index}` : undefined}
            autoComplete="off"
            data-testid="pos-customer-select"
            onFocus={() => setOpen(true)}
            onChange={(event) => { setQuery(event.target.value); setIndex(0); setOpen(true); }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); event.currentTarget.blur(); close(); }
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                const next = Math.max(0, Math.min(matches.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)));
                setIndex(next);
                listRef.current?.querySelector(`#pos-customer-option-${next}`)?.scrollIntoView({ block: 'nearest' });
              }
              if (event.key === 'Enter') {
                event.preventDefault();
                if (matches[index]) { pick(matches[index]); event.currentTarget.blur(); }
              }
            }}
          />
          {walkIn || open
            ? <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-stone-500" aria-hidden="true" />
            : <button type="button" className="absolute right-0.5 top-0.5 flex h-9 w-9 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100" onClick={() => onSelect(null)} aria-label="Change back to walk-in"><X className="h-4 w-4" /></button>}
        </div>
        <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0 border-stone-300" onClick={() => onNew(query)} aria-label="New customer" title="New customer" data-testid="pos-new-customer">
          <UserPlus />
        </Button>
      </div>
      {open && (
        <div ref={listRef} id="pos-customer-options" role="listbox" aria-label="Customers"
          className="absolute inset-x-3 z-40 mt-1 max-h-72 overflow-y-auto rounded-xl border border-stone-200 bg-white py-1 shadow-xl">
          {matches.map((customer, i) => (
            <button key={customer.id} type="button" tabIndex={-1} role="option" id={`pos-customer-option-${i}`} aria-selected={i === index}
              className={`flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-orange-50 ${i === index ? 'bg-orange-50' : ''}`}
              onMouseDown={(event) => event.preventDefault()} onClick={() => { pick(customer); document.activeElement?.blur(); }}>
              <span className="min-w-0 truncate font-semibold">{customer.name || 'Customer'}</span>
              <span className="shrink-0 text-xs tabular-nums text-stone-600">{customer.phone}</span>
            </button>
          ))}
          {!matches.length && (
            <button type="button" className="w-full px-3 py-2 text-left text-sm font-semibold text-primary hover:bg-orange-50"
              onMouseDown={(event) => event.preventDefault()} onClick={() => { onNew(query); close(); }}>
              Add {query.trim() ? `“${query.trim()}”` : 'a customer'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
