/**
 * Pictures on purchase order lines, and the private link a vendor opens.
 *
 * A picture is saved inside the line, in the purchases table. Lists never carry
 * it, only its `imageId`; one order read by its id brings the pictures along.
 */
const { id } = require('./util');
const { asArray } = require('./helpers');
const { sealCode } = require('./signedToken');
const { withoutStockAppliedNote } = require('./inventoryStock');
const { billDate, isBill } = require('./spending');

const PICTURE = /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/]+={0,2}$/i;
const MAX_PICTURE = 400000;
const SEAL_LENGTH = 16;

const linesOf = (row) => asArray(row?.items);

const withoutPictures = (items) => asArray(items).map(({ image, ...line }) => line);

/** Lines ready to save. A line that only names its picture keeps the one already saved. */
function linesToSave(items, savedItems = []) {
  const saved = new Map(asArray(savedItems).filter((line) => line.imageId && line.image).map((line) => [line.imageId, line.image]));
  return asArray(items).map(({ image, imageId, ...line }) => {
    if (image && image !== saved.get(imageId)) {
      if (typeof image !== 'string' || image.length > MAX_PICTURE || !PICTURE.test(image)) {
        throw Object.assign(new Error('One of the pictures could not be read or is too large. Add it again.'), { statusCode: 400 });
      }
      return { ...line, imageId: id('img'), image };
    }
    return saved.has(imageId) ? { ...line, imageId, image: saved.get(imageId) } : line;
  });
}

/** The code is made from the order's id, so every order has one without a new column. */
const shareCode = (purchaseId) => (purchaseId ? `${purchaseId}-${sealCode('purchase-order', purchaseId, SEAL_LENGTH)}` : '');

/** The order id inside a link code, or '' when the code was not made here. */
function purchaseIdFromCode(code) {
  const text = String(code || '').trim();
  const purchaseId = text.slice(0, -SEAL_LENGTH - 1);
  return purchaseId && shareCode(purchaseId) === text ? purchaseId : '';
}

/** What the vendor may see: no payments, no customer order, no internal notes. */
function vendorCopy(row, vendor, { serviceBill = false } = {}) {
  return {
    poNumber: row.purchase_no || '',
    purchaseDate: row.date || '',
    expectedDeliveryDate: row.expected_delivery_date || '',
    vendorName: row.vendor_name || vendor?.name || '',
    vendorPhone: vendor?.phone || '',
    vendorAddress: vendor?.address || '',
    items: linesOf(row).map((line) => ({
      name: line.name || '',
      variationName: line.variationName || '',
      quantity: line.quantity,
      orderedQuantity: line.orderedQuantity,
      unit: line.unit || '',
      rate: line.rate,
      image: line.image || '',
    })),
    totalAmount: Number(row.total) || 0,
    status: row.status || '',
    isBill: isBill(row),
    billDate: isBill(row) ? billDate(row) : '',
    notes: serviceBill ? '' : withoutStockAppliedNote(row.notes),
    shareToken: shareCode(row.id),
  };
}

module.exports = { linesOf, withoutPictures, linesToSave, shareCode, purchaseIdFromCode, vendorCopy };
