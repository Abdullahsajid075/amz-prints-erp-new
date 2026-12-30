import React, { memo, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { DndContext, PointerSensor, KeyboardSensor, useSensor, useSensors, closestCenter } from '@dnd-kit/core';
import { SortableContext, useSortable, horizontalListSortingStrategy, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Package, PackagePlus, RotateCcw, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { productMatchesQuery, wholeWordsFirst } from '@/utils/productSearch';
import { productImageSrc, catalogFieldsForOrderLine } from '@/utils/productImage';
import { hasChoice } from '@/utils/productOptions';
import { tracksInventory } from '@/utils/inventoryTrack';
import { slipMoney } from '@/utils/slipMoney';

const PAGE = 60;
const TINTS = ['#fde8dc', '#e6efe4', '#e3ecf4', '#f3e6ef', '#f7eed3', '#e5e6f3'];

function initials(name) {
  return String(name || '').match(/^\d+/)?.[0] || String(name || '?').split(/\s+/).filter((word) => /^[a-z0-9]/i.test(word)).slice(0, 2).map((word) => word[0]).join('').toUpperCase() || '?';
}

const tintFor = (name) => TINTS[[...String(name || '')].reduce((sum, char) => sum + char.charCodeAt(0), 0) % TINTS.length];

/** Tapping anywhere adds one. Memoised so a cart change redraws only the tiles it touched. */
const ProductTile = memo(function ProductTile({ product, inCart, stockLimited, onPick, onBook }) {
  const image = productImageSrc(product);
  const stock = Number(product.stock ?? 0) || 0;
  const tracked = tracksInventory(product);
  const out = stockLimited && tracked && stock <= 0;
  const { rate } = catalogFieldsForOrderLine(product);
  const several = hasChoice(product);
  return (
    <button
      type="button"
      onClick={() => (out ? onBook() : onPick(product))}
      className={`group relative flex min-w-0 flex-col overflow-hidden rounded-xl border bg-white text-left outline-none transition-[border-color,box-shadow,transform] duration-100 [contain-intrinsic-size:auto_168px] [content-visibility:auto]
        hover:border-primary/60 hover:shadow-[0_4px_14px_-6px_rgba(120,50,20,.35)] focus-visible:ring-2 focus-visible:ring-primary active:scale-[.98]
        ${inCart ? 'border-primary shadow-[inset_0_0_0_1px_hsl(var(--primary))]' : 'border-stone-200'}`}
      aria-label={out ? `${product.name}, out of stock, book an order` : `Add ${product.name}`}
      data-testid={`pos-product-${product.id}`}
    >
      <span className={`relative block h-[88px] w-full shrink-0 overflow-hidden ${out ? 'opacity-45 grayscale' : ''}`} style={{ backgroundColor: tintFor(product.name) }}>
        {image
          ? <img src={image} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
          : <span className="flex h-full items-center justify-center font-display text-2xl font-extrabold text-stone-700/45">{initials(product.name)}</span>}
      </span>
      {inCart > 0 && (
        <span className="absolute left-2 top-2 flex h-7 min-w-7 items-center justify-center rounded-full bg-primary px-2 text-sm font-bold text-white shadow" data-testid={`pos-qty-${product.id}`}>
          {inCart.toLocaleString('en-US')}
        </span>
      )}
      <span className="flex min-h-[78px] flex-1 flex-col justify-between gap-1 px-2.5 py-2">
        <span className="line-clamp-2 text-[13px] font-semibold leading-tight text-ink">{product.name}</span>
        <span className="flex items-baseline justify-between gap-1">
          <span className="font-display text-[15px] font-bold tabular-nums text-ink">{several && <span className="font-sans text-[11px] font-medium text-stone-500">from </span>}Rs {slipMoney(rate)}</span>
          {out
            ? <span className="text-[11px] font-bold text-red-700">Book order</span>
            : tracked && <span className={`text-[11px] font-medium tabular-nums ${stock <= 5 ? 'font-bold text-red-700' : 'text-stone-500'}`}>{stock.toLocaleString('en-US')} left</span>}
        </span>
      </span>
    </button>
  );
});

function CategoryChip({ id, active, onSelect }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <button
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }}
      type="button"
      onClick={onSelect}
      className={`h-9 shrink-0 touch-pan-x rounded-full px-3.5 text-[13px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-primary ${
        active ? 'bg-ink text-white' : 'bg-white text-stone-700 hover:bg-orange-50'}`}
      data-testid={`pos-category-${id}`}
      {...attributes}
      {...listeners}
      aria-pressed={active}
      aria-roledescription="Draggable category. Press space to pick up, arrow keys to move."
    >
      {id === 'all' ? 'All' : id}
    </button>
  );
}

export default function POSCatalog({
  products, loading, layout, cartCounts, search, onSearch, onSubmitSearch, searchRef, stockLimited, onPick, onBook, onAddProduct, barcodeOn,
}) {
  const [category, setCategory] = useState('all');
  const [shown, setShown] = useState(PAGE);
  const query = useDeferredValue(search);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  // Searching looks through the whole catalog, whichever category is open.
  const filtered = useMemo(() => wholeWordsFirst(products.filter((p) => (query.trim()
    ? productMatchesQuery(p, query)
    : category === 'all' || String(p.category || '').trim() === category)), query), [products, category, query]);
  useEffect(() => { setShown(PAGE); }, [category, query]);

  return (
    <section className="flex min-h-0 min-w-0 flex-col" aria-label="Products">
      <div className="shrink-0 space-y-2 px-3 pb-2 pt-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-stone-500" aria-hidden="true" />
          <Input
            ref={searchRef}
            className="h-11 rounded-xl border-stone-300 bg-white pl-10 pr-20 text-base shadow-none lg:text-[15px]"
            enterKeyHint="search"
            placeholder={barcodeOn ? 'Search a product or scan its barcode' : 'Search a product'}
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') onSearch('');
              if (event.key === 'Enter' && search.trim()) {
                event.preventDefault();
                onSubmitSearch(search.trim());
              }
            }}
            aria-label="Search products or scan barcode"
            autoComplete="off"
            data-testid="pos-search"
          />
          {search
            ? <button type="button" className="absolute right-1 top-1 flex h-9 w-9 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100" onClick={() => { onSearch(''); searchRef.current?.focus(); }} aria-label="Clear search"><X className="h-4 w-4" /></button>
            : <kbd className="pointer-events-none absolute right-3 top-3 hidden rounded border border-stone-300 bg-stone-50 px-1.5 text-[11px] font-semibold leading-5 text-stone-500 lg:block">F2</kbd>}
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
          <DndContext sensors={sensors} collisionDetection={closestCenter}
            onDragEnd={({ active, over }) => { if (over && active.id !== over.id) layout.reorder(active.id, over.id); }}>
            <SortableContext items={layout.categories} strategy={horizontalListSortingStrategy}>
              {layout.categories.map((id) => (
                <CategoryChip key={id} id={id} active={category === id && !query.trim()} onSelect={() => { setCategory(id); onSearch(''); }} />
              ))}
            </SortableContext>
          </DndContext>
          {layout.isCustomized && (
            <Button type="button" variant="ghost" size="sm" className="shrink-0 text-stone-500" onClick={layout.resetLayout} data-testid="pos-category-reset-layout">
              <RotateCcw />Reset order
            </Button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4"
        onScroll={({ currentTarget: box }) => {
          if (shown < filtered.length && box.scrollTop + box.clientHeight > box.scrollHeight - 600) setShown((n) => n + PAGE);
        }}>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2.5">
          {loading && !products.length
            ? Array.from({ length: 15 }, (_, i) => <div key={i} className="h-[168px] animate-pulse rounded-xl bg-stone-200/70" />)
            : filtered.slice(0, shown).map((p) => (
              <ProductTile key={p.id} product={p} inCart={cartCounts[p.id] || 0} stockLimited={stockLimited} onPick={onPick} onBook={onBook} />
            ))}
        </div>
        {!loading && !filtered.length && (
          <div className="flex flex-col items-center gap-2 py-20 text-center text-stone-600">
            <Package className="h-8 w-8 text-stone-400" aria-hidden="true" />
            <p className="font-semibold">{query.trim() ? `Nothing found for “${query.trim()}”` : 'No products here yet'}</p>
            <Button size="sm" variant="outline" onClick={onAddProduct}><PackagePlus />Add product</Button>
          </div>
        )}
      </div>
    </section>
  );
}
