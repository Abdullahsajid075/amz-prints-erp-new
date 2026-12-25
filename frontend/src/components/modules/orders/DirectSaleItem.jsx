import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import ProductPicker from '@/components/shared/ProductPicker';
import { formatCurrency } from '@/utils/helpers';
import { Plus } from 'lucide-react';

/** A product, full packet, plain print or service sold as it is, without a print job. */
export default function DirectSaleItem({
  line, index, service, catalog, value, picked, amount, onPick, onVariation, onAddNew, onChange, onPatch, onAmount,
}) {
  const [showMore, setShowMore] = useState(false);
  const more = showMore || line.size || line.material || line.notes;
  const variations = Array.isArray(picked?.variations) ? picked.variations : [];
  const id = (name) => `line-${name}-${line._key}`;

  if (service) {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
        <ProductPicker catalog={catalog} value={value} selectedName={line.name} onSelect={onPick} label="Service *" placeholder="Search a service" testId={`product-select-${index}`} required />
        <div>
          <Label className="text-xs" htmlFor={id('charges')}>Service charges *</Label>
          <Input id={id('charges')} className="mt-0.5 h-9 bg-white" type="number" min="0" step="0.01" value={line.rate} onChange={(e) => onChange('rate', parseFloat(e.target.value) || 0)} required />
        </div>
        <div className="sm:col-span-2">
          <Label className="text-xs" htmlFor={id('description')}>Description *</Label>
          <Textarea id={id('description')} className="mt-0.5 min-h-[60px] bg-white" value={line.description || line.notes || ''} onChange={(e) => onPatch({ description: e.target.value, notes: e.target.value })} placeholder="Service details" required />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-[minmax(0,1fr)_5.5rem_6.5rem_7rem]">
        <div className="col-span-3 min-w-0 sm:col-span-1">
          <ProductPicker catalog={catalog} value={value} selectedName={line.name} onSelect={onPick} onAddNew={onAddNew} label="Product or service *" placeholder="Search a product or service" testId={`product-select-${index}`} required />
          {variations.length > 0 && (
            <select className="mt-1.5 h-9 w-full rounded-md border bg-white px-2 text-sm" aria-label="Variation" value={line.variationId || ''} onChange={(e) => onVariation(picked, variations.find((v) => String(v.id) === e.target.value) || null)}>
              <option value="">Select variation</option>
              {variations.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name || [v.size, v.color, v.material].filter(Boolean).join(' / ') || v.sku}{v.price ? `, ${formatCurrency(v.price)}` : ''}
                </option>
              ))}
            </select>
          )}
        </div>
        <div>
          <Label className="text-xs" htmlFor={id('quantity')}>Quantity *</Label>
          <Input id={id('quantity')} className="mt-0.5 h-9 bg-white" type="number" min="1" value={line.quantity} onChange={(e) => onChange('quantity', parseInt(e.target.value, 10) || 1)} required />
        </div>
        <div>
          <Label className="text-xs" htmlFor={id('rate')}>Rate *</Label>
          <Input id={id('rate')} className="mt-0.5 h-9 bg-white" type="number" min="0" step="any" value={line.rate} onChange={(e) => onChange('rate', parseFloat(e.target.value) || 0)} required />
        </div>
        <div>
          <Label className="text-xs" htmlFor={id('total')}>Price</Label>
          <Input id={id('total')} className="mt-0.5 h-9 bg-[#FFF6ED] font-semibold" type="number" min="0" step="0.01" value={line.amountInput ?? amount} onChange={(e) => onAmount(e.target.value)} />
        </div>
      </div>
      {more ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_2fr]">
          {[['size', 'Size'], ['material', 'Material'], ['notes', 'Notes']].map(([field, label]) => (
            <div key={field} className={field === 'notes' ? 'col-span-2 sm:col-span-1' : ''}>
              <Label className="text-xs" htmlFor={id(field)}>{label}</Label>
              <Input id={id(field)} className="mt-0.5 h-9 bg-white" value={line[field] || ''} onChange={(e) => onChange(field, e.target.value)} />
            </div>
          ))}
        </div>
      ) : (
        <Button type="button" size="sm" variant="ghost" className="-ml-2 text-[#a73206] hover:bg-orange-50 hover:text-[#a73206]" onClick={() => setShowMore(true)}>
          <Plus className="mr-1 h-4 w-4" />Add size, material or notes
        </Button>
      )}
    </div>
  );
}
