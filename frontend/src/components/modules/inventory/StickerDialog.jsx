import React, { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useBrand } from '@/context/BrandContext';
import { POS_STICKER_PRESETS } from '@/utils/moduleSettings';
import { buildPriceTagHtml, printStickers, stickerRows } from '@/utils/priceTags';
import { formatCardCurrency } from '@/utils/helpers';
import { Printer } from 'lucide-react';
import { toast } from 'sonner';

/** The sticker roll is in this computer's printer, so its size is remembered here. */
const SIZE_KEY = 'amz_sticker_size';
/** The browser stops answering on a much longer print. */
const MAX_STICKERS = 2000;

function savedSize() {
  try {
    const { widthMm, heightMm } = JSON.parse(localStorage.getItem(SIZE_KEY)) || {};
    return widthMm > 0 && heightMm > 0 ? { widthMm, heightMm } : null;
  } catch {
    return null;
  }
}

const inRange = (value, min, max) => Number(value) >= min && Number(value) <= max;

/** Prints one sticker for each piece in stock. `products` are the ones to print, `catalog` is all of them. */
export default function StickerDialog({ products, catalog, sticker, onClose }) {
  const { company } = useBrand();
  const single = products.length === 1;
  const rows = useMemo(() => {
    const all = stickerRows(products, { catalog });
    return single ? all : all.filter((row) => row.stock > 0);
  }, [products, catalog, single]);
  const [typed, setTyped] = useState({});
  const [chosenSize, setChosenSize] = useState(savedSize);
  const size = chosenSize || { widthMm: sticker.widthMm, heightMm: sticker.heightMm };
  const sizeOk = inRange(size.widthMm, 30, 110) && inRange(size.heightMm, 20, 150);

  useEffect(() => {
    if (chosenSize && sizeOk) localStorage.setItem(SIZE_KEY, JSON.stringify({ widthMm: Number(chosenSize.widthMm), heightMm: Number(chosenSize.heightMm) }));
  }, [chosenSize, sizeOk]);

  const copiesOf = (row) => Math.max(0, Math.floor(Number(typed[row.key] ?? row.stock) || 0));
  const total = rows.reduce((sum, row) => sum + copiesOf(row), 0);
  const options = { company, ...size, marginMm: sticker.marginMm, showBarcode: sticker.showBarcode };
  const shown = rows.find((row) => copiesOf(row) > 0) || rows[0];
  const noPrice = rows.filter((row) => copiesOf(row) > 0 && !(row.price > 0));

  const print = () => {
    const result = printStickers(rows.map((row) => ({ ...row, copies: copiesOf(row) })), options);
    if (result.ok) toast.success(`${total} sticker${total === 1 ? '' : 's'} sent to print`);
    else toast.error('The print window did not open. Allow popups for the ERP and try again.');
  };

  return (
    <Dialog open guard={false} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="flex max-h-[92vh] max-w-2xl flex-col gap-4 overflow-y-auto" data-testid="sticker-dialog">
        <DialogHeader>
          <DialogTitle>Print stickers</DialogTitle>
          <DialogDescription>One sticker for each piece in stock, with its name, barcode and price. Change a quantity to print more or fewer.</DialogDescription>
        </DialogHeader>

        {rows.length === 0 ? (
          <p className="rounded-xl bg-gray-50 p-6 text-center text-sm text-gray-600" data-testid="sticker-empty">
            None of these products has stock yet. Save the counted stock first, or use the sticker button of one product to type a quantity.
          </p>
        ) : (
          <>
            <div className="space-y-2">
              <Label>Sticker size (width × height)</Label>
              <div className="flex flex-wrap items-center gap-2">
                {POS_STICKER_PRESETS.map((preset) => {
                  const active = Number(size.widthMm) === preset.widthMm && Number(size.heightMm) === preset.heightMm;
                  return (
                    <Button key={preset.id} type="button" size="sm" variant="outline" aria-pressed={active}
                      className={active ? 'border-[#c84208] bg-orange-50 text-[#a73206]' : ''}
                      onClick={() => setChosenSize({ widthMm: preset.widthMm, heightMm: preset.heightMm })}>
                      {preset.label}
                    </Button>
                  );
                })}
                <span className="flex items-center gap-1 text-sm">
                  <Input type="number" min="30" max="110" aria-label="Sticker width in mm" className="h-9 w-[4.5rem]" value={size.widthMm}
                    onChange={(e) => setChosenSize({ ...size, widthMm: e.target.value })} data-testid="sticker-width" />
                  ×
                  <Input type="number" min="20" max="150" aria-label="Sticker height in mm" className="h-9 w-[4.5rem]" value={size.heightMm}
                    onChange={(e) => setChosenSize({ ...size, heightMm: e.target.value })} data-testid="sticker-height" />
                  mm
                </span>
              </div>
              {!sizeOk && <p className="text-sm text-red-700">Width must be 30 to 110 mm and height 20 to 150 mm.</p>}
            </div>

            {sizeOk && (
              <div className="flex shrink-0 justify-center overflow-x-auto rounded-xl bg-gray-100 p-3">
                <iframe title="Sticker preview" className="shrink-0 rounded bg-white shadow" scrolling="no" data-testid="sticker-preview"
                  style={{ width: `${size.widthMm}mm`, height: `${size.heightMm}mm` }}
                  srcDoc={buildPriceTagHtml([shown], { ...options, autoPrint: false })} />
              </div>
            )}

            <ul className="shrink-0 divide-y rounded-xl border">
              {rows.map((row) => (
                <li key={row.key} className="flex items-center gap-3 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-semibold">{row.name}</p>
                    <p className="text-xs text-gray-600">{row.price > 0 ? formatCardCurrency(row.price) : 'No price'} · {row.stock} in stock</p>
                  </div>
                  <Input type="number" min="0" inputMode="numeric" aria-label={`Stickers for ${row.name}`} className="h-9 w-20 shrink-0 text-right"
                    value={typed[row.key] ?? row.stock} onChange={(e) => setTyped((prev) => ({ ...prev, [row.key]: e.target.value }))}
                    data-testid={`sticker-qty-${row.key}`} />
                </li>
              ))}
            </ul>

            {noPrice.length > 0 && <p className="text-sm text-amber-800">No price is saved for {noPrice.map((row) => row.name).join(', ')}, so the sticker has none.</p>}
            {total > MAX_STICKERS && <p className="text-sm text-red-700">Print up to {MAX_STICKERS} stickers at a time.</p>}
            <Button type="button" className="h-11 shrink-0 text-white" style={{ backgroundColor: '#c84208' }}
              disabled={!total || total > MAX_STICKERS || !sizeOk} onClick={print} data-testid="sticker-print">
              <Printer className="mr-1 h-4 w-4" />Print {total} sticker{total === 1 ? '' : 's'}
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
