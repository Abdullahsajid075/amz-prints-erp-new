import React, { useEffect, useRef, useState } from 'react';
import { ClipboardPaste, ImagePlus, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useMarkUnsaved } from '@/components/ui/unsaved-guard';
import { encodeProductImageFile } from '@/utils/productImage';

/** Big enough to read a screenshot on A4, small enough to open quickly on a phone. */
const preparePicture = (file) => encodeProductImageFile(file, { maxEdge: 1000, maxChars: 200000, quality: 0.82 });

const imageIn = (files) => [...(files || [])].find((file) => file.type.startsWith('image/'));

/**
 * Ctrl+V anywhere in the form adds a picture: to the item being filled in,
 * or else to the first item that has none.
 */
export function PasteCatcher({ items, onPicture }) {
  const mark = useMarkUnsaved();
  const latest = useRef(null);
  latest.current = async (event) => {
    const file = imageIn(event.clipboardData?.files);
    if (!file) return;
    // Text copied from Excel or Word brings a picture of itself along.
    if (event.target.matches?.('input, textarea') && event.clipboardData.getData('text/plain')) return;
    event.preventDefault();
    const line = event.target.closest?.('[data-po-line]')?.dataset.poLine;
    const key = line || items.find((item) => !item.image && !item.imageId)?._key;
    if (!key) {
      toast.error('Every item already has a picture. Click inside the item you want to change, then paste again.');
      return;
    }
    try {
      onPicture(key, await preparePicture(file));
      mark?.();
    } catch (error) {
      toast.error(error.message);
    }
  };
  useEffect(() => {
    const listen = (event) => latest.current(event);
    document.addEventListener('paste', listen);
    return () => document.removeEventListener('paste', listen);
  }, []);
  return null;
}

/** The picture of one item on a purchase order: paste a screenshot or choose a photo. */
export default function PurchasePicture({ src, loading = false, name = 'item', onChange, testId }) {
  const mark = useMarkUnsaved();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);

  const use = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      onChange(await preparePicture(file));
      mark?.();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setBusy(false);
    }
  };

  const paste = async () => {
    let copied;
    try {
      copied = await navigator.clipboard.read();
    } catch {
      toast.message('Press Ctrl+V to paste the screenshot');
      return;
    }
    for (const entry of copied) {
      const type = entry.types.find((value) => value.startsWith('image/'));
      if (type) {
        await use(await entry.getType(type));
        return;
      }
    }
    toast.error('No screenshot is copied yet. Take the screenshot first, then paste.');
  };

  return (
    <div
      className="flex items-center gap-3 rounded-lg border border-dashed border-orange-200 bg-orange-50/40 p-2"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => { event.preventDefault(); use(imageIn(event.dataTransfer.files)); }}
      data-testid={testId}
    >
      <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-md border bg-white text-muted-foreground">
        {busy || loading ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading picture" />
          : src ? <img src={src} alt={`Picture of ${name}`} className="h-full w-full object-contain" />
            : <ImagePlus className="h-5 w-5" aria-hidden="true" />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="mb-1.5 text-xs text-muted-foreground">
          {src ? 'The vendor sees this picture on the purchase order.' : 'Screenshot of what to order. Copy it, then press Ctrl+V.'}
        </p>
        <div className="flex flex-wrap gap-1.5">
          <Button type="button" size="sm" variant="outline" onClick={paste} disabled={busy}><ClipboardPaste className="h-3 w-3" />Paste</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => input.current.click()} disabled={busy}><ImagePlus className="h-3 w-3" />Choose photo</Button>
          {(src || loading) && (
            <Button type="button" size="sm" variant="ghost" className="text-red-700" onClick={() => { onChange(''); mark?.(); }}><X className="h-3 w-3" />Remove</Button>
          )}
        </div>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label={`Photo of ${name}`}
        onChange={(event) => { use(event.target.files[0]); event.target.value = ''; }}
      />
    </div>
  );
}
