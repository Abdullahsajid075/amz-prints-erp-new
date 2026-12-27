import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import LineVariations from '@/components/shared/LineVariations';
import NoProfitNote from '@/components/shared/NoProfitNote';
import ProductPicker from '@/components/shared/ProductPicker';
import { formatCurrency } from '@/utils/helpers';
import { lineBefore, lineDiscount, lineRate } from '@/utils/orderLines';
import { Plus } from 'lucide-react';

/** A product, full packet, plain print or service sold as it is, without a print job. */
export default function DirectSaleItem({
  line, index, service, catalog, value, picked, amount, onPick, onOptions, onProductChanged, onAddNew, onChange, onPatch, onAmount,
}) {
  const [showMore, setShowMore] = useState(false);
  const more = showMore || line.size || line.material || line.notes;
  const options = <LineVariations product={picked} line={line} onChange={onOptions} onProductChanged={onProductChanged} catalog={catalog} testId={`line-options-${index}`} />;
  const profitNote = <NoProfitNote product={picked} rate={lineRate(line)} />;
  const id = (name) => `line-${name}-${line._key}`;
  const discountBox = (
    <div>
      <Label className="text-xs" htmlFor={id('discount')}>Discount (Rs)</Label>
      <Input id={id('discount')} className="mt-0.5 h-9 bg-white" type="number" min="0" step="any" placeholder="0" value={line.lineDiscount || ''} onChange={(e) => onChange('lineDiscount', e.target.value)} data-testid={`line-discount-${index}`} />
    </div>
  );
  const discountNote = lineDiscount(line) > 0 && (
    <p className="text-xs text-gray-600">Before discount {formatCurrency(lineBefore(line))}, the customer pays <strong className="text-gray-900">{formatCurrency(amount)}</strong></p>
  );

  if (service) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1fr)_8rem_7rem]">
        <div className="col-span-2 min-w-0 sm:col-span-1">
          <ProductPicker catalog={catalog} value={value} selectedName={line.name} onSelect={onPick} label="Service *" placeholder="Search a service" testId={`product-select-${index}`} required />
        </div>
        <div>
          <Label className="text-xs" htmlFor={id('charges')}>Service charges *</Label>
          <Input id={id('charges')} className="mt-0.5 h-9 bg-white" type="number" min="0" step="0.01" value={line.rate} onChange={(e) => onChange('rate', parseFloat(e.target.value) || 0)} required />
        </div>
        {discountBox}
        <div className="col-span-full empty:hidden">{discountNote}{options}{profitNote}</div>
        <div className="col-span-full">
          <Label className="text-xs" htmlFor={id('description')}>Description *</Label>
          <Textarea id={id('description')} className="mt-0.5 min-h-[60px] bg-white" value={line.description || line.notes || ''} onChange={(e) => onPatch({ description: e.target.value, notes: e.target.value })} placeholder="Service details" required />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_4.5rem_6rem_6rem_6.5rem]">
        <div className="col-span-2 min-w-0 sm:col-span-1">
          <ProductPicker catalog={catalog} value={value} selectedName={line.name} onSelect={onPick} onAddNew={onAddNew} label="Product or service *" placeholder="Search a product or service" testId={`product-select-${index}`} required />
        </div>
        <div>
          <Label className="text-xs" htmlFor={id('quantity')}>Quantity *</Label>
          <Input id={id('quantity')} className="mt-0.5 h-9 bg-white" type="number" min="1" value={line.quantity} onChange={(e) => onChange('quantity', parseInt(e.target.value, 10) || 1)} required />
        </div>
        <div>
          <Label className="text-xs" htmlFor={id('rate')}>Rate *</Label>
          <Input id={id('rate')} className="mt-0.5 h-9 bg-white" type="number" min="0" step="any" value={line.rate} onChange={(e) => onChange('rate', parseFloat(e.target.value) || 0)} required />
        </div>
        {discountBox}
        <div>
          <Label className="text-xs" htmlFor={id('total')}>Price</Label>
          <Input id={id('total')} className="mt-0.5 h-9 bg-[#FFF6ED] font-semibold" type="number" min="0" step="0.01" value={line.amountInput ?? amount} onChange={(e) => onAmount(e.target.value)} />
        </div>
      </div>
      {discountNote}
      {profitNote}
      {options}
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
