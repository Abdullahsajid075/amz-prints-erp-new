import React from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrency } from '@/utils/helpers';
import { lineBefore, linesDiscount, shareDiscount } from '@/utils/orderLines';

/** One discount for the whole bill. It shows what the items already have and shares a new one over them. */
export default function BillDiscount({ lines, onLines }) {
  const discount = linesDiscount(lines);
  return (
    <div className="space-y-2 text-sm">
      {discount > 0 && (
        <div className="flex justify-between gap-3 text-gray-700">
          <span>Before discount</span>
          <span data-testid="before-discount">{formatCurrency(lines.reduce((total, line) => total + lineBefore(line), 0))}</span>
        </div>
      )}
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="bill-discount" className="text-sm font-normal">Discount (Rs)</Label>
        <Input id="bill-discount" className="h-10 w-32 bg-white text-right" type="number" min="0" step="any" placeholder="0" value={discount || ''} onChange={(e) => { const { value } = e.target; onLines((all) => shareDiscount(all, value)); }} data-testid="bill-discount" />
      </div>
    </div>
  );
}
