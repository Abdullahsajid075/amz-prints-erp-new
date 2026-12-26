/** Text and links of a purchase order, shared by its page, its form and its WhatsApp message. */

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
