import { collectPriceTagCopies, productBarcodeCode, buildPriceTagHtml } from './priceTags.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

assert(collectPriceTagCopies([{ name: 'Card', stock: 0 }]).length === 0, 'skip zero stock');
assert(collectPriceTagCopies([{ name: 'Card', stock: 0 }], { allowZeroStock: true })[0].copies === 1, 'zero stock 1 copy');
assert(collectPriceTagCopies([{ name: 'Card', stock: 3 }])[0].copies === 3, 'stock copies');
assert(collectPriceTagCopies([{ name: 'Design', productType: 'Service', stock: 5 }]).length === 0, 'skip service');
assert(
  collectPriceTagCopies([{
    name: 'Mug',
    variations: [{ name: 'Black', stock: 2 }, { name: 'White', stock: 0 }],
  }]).reduce((s, r) => s + r.copies, 0) === 2,
  'variation stock'
);
assert(
  collectPriceTagCopies([{
    name: 'Mug',
    variations: [{ name: 'White', stock: 0 }],
  }], { allowZeroStock: true })[0].copies === 1,
  'variation zero allowed'
);

const tagged = collectPriceTagCopies([{ id: 'p1', name: 'Mug', sku: 'MUG-01', stock: 1 }], { allowZeroStock: true })[0];
assert(tagged.barcode === 'MUG-01', 'sku is barcode');
assert(/^\d{10}$/.test(productBarcodeCode({ id: 'p9' })), 'short number without a SKU');
assert(productBarcodeCode({ id: 'p9', sku: '1234' }) !== '1234', 'a short number would be read as a quantity at the POS');
assert(productBarcodeCode({ id: 'a' }, { id: 'var_1' }) !== productBarcodeCode({ id: 'b' }, { id: 'var_1' }), 'same choice id in two products');
assert(productBarcodeCode({ id: 'a', sku: 'BASE' }, { id: 'v1' }) !== productBarcodeCode({ id: 'a', sku: 'BASE' }, { id: 'v2' }), 'choices never share the product SKU');
const twins = [{ id: 'a', sku: 'SAME', stock: 1 }, { id: 'b', sku: 'same', stock: 1 }];
assert(collectPriceTagCopies([twins[0]], { catalog: twins })[0].barcode !== 'SAME', 'a SKU used twice is not printed');
assert(productBarcodeCode({ sku: 'BASE' }, { sku: 'VAR-A' }) === 'VAR-A', 'variation sku');

const html = buildPriceTagHtml([{ name: 'Mug', price: 100, sku: 'MUG-01', barcode: 'MUG-01' }], {
  widthMm: 80,
  heightMm: 40,
  showBarcode: true,
});
assert(html.includes('80mm 40mm'), 'POS sticker page size');
assert(html.includes('<svg class="bars"') && !html.includes('src='), 'barcode needs no download');
assert(html.includes('MUG-01'), 'barcode value');
const long = { name: 'Mug', price: 100, barcode: 'A-VERY-LONG-PRODUCT-SKU', shortCode: '0123456789' };
assert(buildPriceTagHtml([long], { widthMm: 40, heightMm: 25 }).includes('>0123456789<'), 'a SKU too long for the sticker becomes the short number');
assert(!buildPriceTagHtml([{ ...long, price: 0 }], {}).includes('class="price"'), 'no Rs 0 on a sticker');

console.log('priceTags ok');
