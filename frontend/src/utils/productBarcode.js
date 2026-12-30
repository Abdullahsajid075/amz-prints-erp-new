/**
 * The code on a price sticker: the SKU when it can be scanned, otherwise a number made from the ids.
 * Ids are too long for the bars to fit on a small sticker.
 */

/** Ten digits, always the same for one product or choice, so nothing has to be saved. */
export function shortBarcode(productId, variationId = '') {
  const text = `${productId || ''}::${variationId || ''}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const number = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return String(number % 1e10).padStart(10, '0');
}

/** Scannable CODE128 value used on POS stickers and POS barcode search. */
export function productBarcodeCode(product, variation) {
  const own = variation || product;
  const sku = String(own?.sku || own?.barcode || '').trim();
  // The POS quantity box reads up to seven digits as a quantity, not as a scan.
  if (/^[\x20-\x7e]+$/.test(sku) && !/^\d{1,7}$/.test(sku)) return sku;
  return shortBarcode(product?.id, variation?.id);
}
