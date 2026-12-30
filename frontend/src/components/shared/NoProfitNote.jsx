import React, { useEffect, useState } from 'react';
import { productsAPI } from '@/services/api';
import { formatCurrency } from '@/utils/helpers';
import { knowsCost, purchasePrice, sellsWithoutProfit } from '@/utils/productPrices';

/** Asks the server whether a price is too low, for staff, who are not sent the purchase price. */
function useTooLow(product, rate) {
  const [tooLow, setTooLow] = useState(false);
  const productId = product && !knowsCost(product) ? product.id : '';
  const price = Number(rate) || 0;
  useEffect(() => {
    setTooLow(false);
    if (!productId || !(price > 0)) return undefined;
    let gone = false;
    const timer = setTimeout(() => {
      productsAPI.checkPrice(productId, price).then(({ data }) => { if (!gone) setTooLow(!!data.tooLow); }).catch(() => {});
    }, 500);
    return () => { gone = true; clearTimeout(timer); };
  }, [productId, price]);
  return tooLow;
}

/** Tells staff on a sale line that the rate does not cover the purchase price. Never on customer papers. */
export default function NoProfitNote({ product, rate, className = '' }) {
  const tooLow = useTooLow(product, rate);
  if (!tooLow && !sellsWithoutProfit(product, rate)) return null;
  const loss = purchasePrice(product) - Number(rate);
  return (
    <p role="status" className={`text-xs font-medium text-red-700 ${className}`} data-testid="no-profit-note">
      {tooLow ? 'This price is too low. Ask an admin before you book it.'
        : <>Bought at {formatCurrency(purchasePrice(product))}, so this rate gives {loss > 0 ? `a loss of ${formatCurrency(loss)} each` : 'no profit'}.</>}
    </p>
  );
}
