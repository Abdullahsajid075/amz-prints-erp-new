import { basePrice, defaultChoices, priceChoices } from './productOptions.js';
import { isServiceItem } from './inventoryTrack.js';

/** Only an admin is sent the purchase price; it is null when none is saved, and absent for staff. */
export const knowsCost = (product) => product?.costPrice !== undefined;

export const purchasePrice = (product) => Math.max(0, Number(product?.costPrice) || 0);

/** What a customer pays: the discount price if there is one, else the sale price, with the first choices. */
export function sellingPrice(product) {
  if (!product) return 0;
  if (product.effectivePrice != null) return Number(product.effectivePrice) || 0;
  const groups = product.optionGroups || [];
  return priceChoices(basePrice(product), groups, defaultChoices(groups));
}

/** Sold for no more than it was bought for. False while either price is unknown. */
export const sellsWithoutProfit = (product, price = sellingPrice(product)) => {
  const cost = purchasePrice(product);
  return cost > 0 && Number(price) > 0 && Number(price) <= cost;
};

/** Products whose prices need a look: a price is missing, or the sale leaves no profit. */
export function priceProblem(product) {
  if (!(sellingPrice(product) > 0)) return 'Sale price is missing';
  if (sellsWithoutProfit(product)) return 'No profit at this sale price';
  if (knowsCost(product) && !isServiceItem(product) && !purchasePrice(product)) return 'Purchase price is missing';
  return '';
}
