import React from 'react';
import { formatCurrency } from '@/utils/helpers';
import { purchasePrice, sellsWithoutProfit } from '@/utils/productPrices';

/** Tells staff on a sale line that the rate does not cover the purchase price. Never on customer papers. */
export default function NoProfitNote({ product, rate, className = '' }) {
  if (!sellsWithoutProfit(product, rate)) return null;
  const loss = purchasePrice(product) - Number(rate);
  return (
    <p role="status" className={`text-xs font-medium text-red-700 ${className}`} data-testid="no-profit-note">
      Bought at {formatCurrency(purchasePrice(product))}, so this rate gives {loss > 0 ? `a loss of ${formatCurrency(loss)} each` : 'no profit'}.
    </p>
  );
}
