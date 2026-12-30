import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { useMarkUnsaved } from '@/components/ui/unsaved-guard';
import { productMatchesQuery, wholeWordsFirst } from '@/utils/productSearch';
import { Search, ChevronDown, X, Plus } from 'lucide-react';

/**
 * Type-to-filter catalog picker — every word in the query must match.
 */
export default function ProductPicker({
  catalog = [],
  value = '',
  selectedName = '',
  onSelect,
  placeholder = 'Type to search product…',
  label = 'Product *',
  testId = 'product-select',
  required = false,
  filterFn,
  onAddNew,
  addNewLabel = 'Add new product',
  allowCreate = false,
  allowClear = true,
  inlineSuggestions = false,
  renderHint,
}) {
  const [query, setQuery] = useState('');
  const [listOpen, setListOpen] = useState(false);
  const wrapRef = useRef(null);
  const inputRef = useRef(null);
  const markUnsaved = useMarkUnsaved();

  const selected = useMemo(
    () => (catalog || []).find((p) => String(p.id) === String(value)),
    [catalog, value]
  );

  const displayName = selected?.name || selectedName || '';

  const filtered = useMemo(() => {
    let list = Array.isArray(catalog) ? catalog.filter((p) => p && (p.id || p.name)) : [];
    if (typeof filterFn === 'function') list = list.filter(filterFn);
    const q = query.trim();
    if (!q) return list.slice(0, 80);
    return wholeWordsFirst(list.filter((p) => productMatchesQuery(p, q)), q).slice(0, 80);
  }, [catalog, query, filterFn]);

  useEffect(() => {
    if (!listOpen) return undefined;
    const onDoc = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setListOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [listOpen]);

  const pick = (p) => {
    markUnsaved?.();
    onSelect?.(p);
    setQuery('');
    setListOpen(false);
  };

  const clear = () => {
    markUnsaved?.();
    onSelect?.(null);
    setQuery('');
    setListOpen(true);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  return (
    <div className="relative" ref={wrapRef}>
      {label ? <Label className="text-xs">{label}</Label> : null}
      <div className="relative mt-0.5">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400 pointer-events-none" />
        <Input
          ref={inputRef}
          className="bg-white h-9 pl-8 pr-16"
          data-testid={testId}
          data-not-form-data
          placeholder={displayName || placeholder}
          value={listOpen ? query : (query || displayName)}
          required={required && !value}
          onFocus={() => {
            setListOpen(true);
            if (!query && displayName) setQuery('');
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setListOpen(false);
              setQuery('');
            }
            if (event.key === 'Enter' && listOpen && filtered.length) {
              event.preventDefault();
              pick(filtered[0]);
            }
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setListOpen(true);
          }}
        />
        <div className="absolute right-1 top-1 flex items-center gap-0.5">
          {value && allowClear ? (
            <button type="button" className="p-1.5 rounded hover:bg-gray-100 text-gray-500" onClick={clear} title="Clear">
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
          <button
            type="button"
            className="p-1.5 rounded hover:bg-gray-100 text-gray-500"
            onClick={() => { setListOpen((open) => !open); setQuery(''); }}
            tabIndex={-1}
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      {listOpen && (
        <div className={`${inlineSuggestions ? 'relative' : 'absolute'} z-50 mt-1 w-full max-h-56 overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg`}>
          {allowCreate || onAddNew ? (
            <button
              type="button"
              className="w-full text-left px-3 py-2.5 text-sm font-semibold border-b hover:bg-orange-50 flex items-center gap-2 text-orange-700"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setListOpen(false);
                onAddNew?.(query.trim());
              }}
            >
              <Plus className="h-4 w-4" />
              {addNewLabel}{query.trim() ? ` “${query.trim()}”` : ''}
            </button>
          ) : null}
          {filtered.map((p) => {
            const isSvc = String(p.productType || '').toLowerCase() === 'service';
            return (
              <button
                key={p.id}
                type="button"
                className={`w-full text-left px-3 py-2 text-sm hover:bg-orange-50 border-b last:border-0 ${
                  String(p.id) === String(value) ? 'bg-orange-50/80' : ''
                }`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p)}
              >
                <span className="font-medium truncate block">
                  {isSvc ? 'Svc · ' : ''}
                  {p.name}
                </span>
                {renderHint?.(p)}
              </button>
            );
          })}
          {!filtered.length && (
            <p className="px-3 py-3 text-xs text-gray-500">No match — try another word</p>
          )}
        </div>
      )}
    </div>
  );
}
