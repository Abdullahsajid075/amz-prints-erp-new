/** Text and links of a purchase order, shared by its page, its form and its WhatsApp message. */
import { isBill } from './spending.js';

/** The page a vendor opens and the QR points to. An office computer's own address is no use outside the office. */
export function purchaseOrderUrl(shareToken, location = window.location) {
  return shareToken && location.protocol === 'https:' ? `${location.origin}/po/${encodeURIComponent(shareToken)}` : '';
}

/** The server marks received orders inside the notes; people never need to see that mark. */
export const purchaseNotes = (notes) => String(notes || '').replace(/\s*\[STOCK_APPLIED\]\s*/gi, ' ').trim();

/** "Art paper (A4, 128 gsm)" */
export const purchaseLineName = ({ name, variationName } = {}) => (
  variationName && !String(name || '').includes(variationName) ? `${name || 'Item'} (${variationName})` : name || 'Item'
);

/** "20 packs" is a guess at grammar, so the unit stays as it was typed. The default "piece" says nothing. */
export const purchaseQuantity = ({ quantity, unit } = {}) => {
  const count = (Number(quantity) || 0).toLocaleString('en-PK');
  return unit && !/^(pieces?|pcs?)$/i.test(unit) ? `${count} ${unit}` : count;
};

/** An order is upcoming until it is received, which makes it a bill, or cancelled. */
export const purchaseState = (purchase) => (
  /cancel|revers/i.test(purchase?.status || '') ? 'Cancelled' : isBill(purchase) ? 'Received' : 'Upcoming'
);

export const PURCHASE_STATE_STYLES = {
  Upcoming: 'bg-blue-100 text-blue-800',
  Received: 'bg-green-100 text-green-800',
  Cancelled: 'bg-red-100 text-red-800',
};

/** A service or market item written by hand. It is on the bill only and moves no stock. */
export const isTypedLine = (item) => !item.productId && item.productType === 'Service';

export const purchaseLinesTotal = (items = []) => Number(items.reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.rate) || 0), 0).toFixed(2));

/** What the API saves of a purchase: the whole of it, with the changed parts. */
export function purchaseBody(purchase, change = {}) {
  const row = { ...purchase, ...change };
  const items = (row.items || []).map(({ productId, name, quantity, rate, unit, variationId, variationName, productType, orderedQuantity, image, imageId }) => ({
    productId: productId || '', name, quantity: Number(quantity) || 0, rate: Number(rate) || 0, unit: unit || 'piece',
    variationId: variationId || '', variationName: variationName || '',
    ...(productType && { productType }), ...(orderedQuantity != null && { orderedQuantity: Number(orderedQuantity) || 0 }),
    ...(image && { image }), ...(imageId && { imageId }),
  }));
  const total = purchaseLinesTotal(items);
  return {
    vendorId: row.vendorId || '',
    vendorName: row.vendorName || '',
    vendorInvoiceNumber: row.vendorInvoiceNumber || '',
    purchaseDate: row.purchaseDate || '',
    expectedDeliveryDate: row.expectedDeliveryDate || '',
    actualDeliveryDate: row.actualDeliveryDate || '',
    status: row.status,
    linkedOrderId: row.linkedOrderId || '',
    items,
    notes: purchaseNotes(row.notes),
    // An order saved long ago may have a total without rates on its lines. It keeps that total.
    total: change.items || total > 0 ? total : Number(row.totalAmount) || 0,
    poNumber: row.poNumber || '',
  };
}

/** Everything still to come, one row for each line of an upcoming order. */
export const upcomingLines = (purchases = []) => purchases
  .filter((purchase) => purchaseState(purchase) === 'Upcoming')
  .flatMap((purchase) => (purchase.items || []).map((item, index) => ({ key: `${purchase.id}_${index}`, purchase, item })))
  .sort((a, b) => (a.purchase.expectedDeliveryDate || '9999').localeCompare(b.purchase.expectedDeliveryDate || '9999'));
