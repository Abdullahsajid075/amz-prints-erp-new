import { printHtml, openPrintWindow, printOnLoadScript, documentFileName } from './printHelpers.js';
import { formatCardCurrency } from './helpers.js';
import { isServiceItem } from './inventoryTrack.js';
import { productBarcodeCode, shortBarcode } from './productBarcode.js';
import { code128Widths } from './code128.js';
import { catalogFieldsForOrderLine } from './productImage.js';

export { productBarcodeCode };

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sellingPrice(product, variation) {
  if (product.optionGroups?.length) return catalogFieldsForOrderLine(product, variation).rate;
  if (variation && variation.price != null && variation.price !== '') {
    const n = Number(variation.price);
    if (Number.isFinite(n) && n > 0) return n;
  }
  const sale = Number(product.salePrice || product.sale_price || 0);
  if (sale > 0) return sale;
  return Number(product.basePrice ?? product.rate ?? 0) || 0;
}

/** One row for each product or stocked choice, with its stock. `catalog` is every product, to find a SKU used twice. */
export function stickerRows(products = [], { catalog = products } = {}) {
  const list = (items) => (Array.isArray(items) ? items : []);
  const sellable = (product) => (product?.variations?.length ? product.variations.map((variation) => [product, variation]) : [[product]]);
  const uses = {};
  list(catalog).filter(Boolean).flatMap(sellable).forEach(([product, variation]) => {
    const code = productBarcodeCode(product, variation).toLowerCase();
    uses[code] = (uses[code] || 0) + 1;
  });
  return list(products).filter((product) => product && !isServiceItem(product)).flatMap(sellable).map(([product, variation]) => {
    const code = productBarcodeCode(product, variation);
    const shortCode = shortBarcode(product.id, variation?.id);
    return {
      key: `${product.id}::${variation?.id || ''}`,
      productId: product.id,
      variationId: variation?.id || '',
      name: [product.name || 'Product', variation?.name || variation?.size || variation?.color].filter(Boolean).join(' · '),
      price: sellingPrice(product, variation),
      barcode: uses[code.toLowerCase()] > 1 ? shortCode : code,
      shortCode,
      stock: Math.max(0, Math.floor(Number((variation || product).stock ?? 0) || 0)),
    };
  });
}

export function collectPriceTagCopies(products = [], { allowZeroStock = false, catalog = products } = {}) {
  return stickerRows(products, { catalog })
    .map((row) => ({ ...row, copies: row.stock || (allowZeroStock ? 1 : 0) }))
    .filter((row) => row.copies > 0);
}

/** 203 dpi, the usual thermal printer. Bars of whole dots stay sharp enough to scan. */
const DOT_MM = 25.4 / 203;

function moduleCount(code) {
  return [...code128Widths(code)].reduce((sum, width) => sum + Number(width), 0);
}

/** Printer dots for the thinnest bar, with the empty space a scanner needs on both sides. */
function barDots(code, width, pad) {
  const modules = moduleCount(code);
  return Math.min(4, Math.floor(Math.min((width - pad * 2) / modules, (width - 1) / (modules + 20)) / DOT_MM));
}

function barcodeSvg(code, dots) {
  let x = 0;
  let path = '';
  [...code128Widths(code)].forEach((width, i) => {
    if (i % 2 === 0) path += `M${x} 0h${width}v1h-${width}z`;
    x += Number(width);
  });
  return `<svg class="bars" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x} 1" preserveAspectRatio="none" shape-rendering="crispEdges" style="width:${(x * dots * DOT_MM).toFixed(3)}mm"><path d="${path}"/></svg>`;
}

const between = (min, value, max) => Math.min(max, Math.max(min, value)).toFixed(2);

export function buildPriceTagHtml(labels, {
  company = {},
  widthMm = 80,
  heightMm = 40,
  marginMm = 2,
  showBarcode = true,
  autoPrint = true,
} = {}) {
  const width = Number(widthMm) || 80;
  const height = Number(heightMm) || 40;
  const margin = Number(marginMm);
  const pad = Number.isFinite(margin) ? Math.min(Math.max(margin, 0), width / 6, height / 6) : 2;
  const cards = labels.map((row) => {
    const own = String(row.barcode || '');
    const code = own && (!row.shortCode || barDots(own, width, pad) >= 2) ? own : (row.shortCode || 'AMZ');
    return `
    <article class="tag">
      ${height >= 30 ? `<p class="co">${escapeHtml(company.name || 'AMZ Prints')}</p>` : ''}
      <h3>${escapeHtml(row.name)}</h3>
      ${showBarcode !== false ? `${barcodeSvg(code, Math.max(1, barDots(code, width, pad)))}<p class="code">${escapeHtml(code)}</p>` : ''}
      ${Number(row.price) > 0 ? `<p class="price">${escapeHtml(formatCardCurrency(row.price))}</p>` : ''}
    </article>`;
  }).join('');

  return `<!DOCTYPE html><html><head>
    <meta charset="utf-8"/>
    <title>${escapeHtml(documentFileName({ docType: 'PosStickers', customerName: company.name }))}</title>
    <style>
      @page { size: ${width}mm ${height}mm; margin: 0; }
      * { box-sizing: border-box; }
      html, body { margin: 0; background: #fff; }
      body { color: #000; font-family: Arial, Helvetica, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .tag {
        width: ${width}mm;
        height: ${height}mm;
        padding: ${pad}mm;
        overflow: hidden;
        break-after: page;
        break-inside: avoid;
        display: flex;
        flex-direction: column;
        justify-content: center;
        align-items: center;
        text-align: center;
      }
      .tag:last-of-type { break-after: auto; }
      .tag > * { flex: none; margin: 0; max-width: 100%; }
      .co { font-size: ${between(1.9, height * 0.06, 2.6)}mm; line-height: 1.2; letter-spacing: .08em; text-transform: uppercase; font-weight: 700; white-space: nowrap; overflow: hidden; }
      h3 {
        font-size: ${between(2.2, Math.min(height * 0.1, width * 0.06), 4.2)}mm; line-height: 1.15; font-weight: 800; overflow-wrap: anywhere;
        display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
      }
      .bars { display: block; flex: 1 1 0; min-height: 0; max-height: 16mm; margin-top: 0.8mm; fill: #000; }
      .code { margin-top: 0.4mm; font: 700 ${between(1.9, height * 0.07, 2.8)}mm/1.2 Arial, Helvetica, sans-serif; letter-spacing: 0.06em; white-space: nowrap; }
      .price { font-size: ${between(3, height * 0.15, 6.5)}mm; line-height: 1.1; font-weight: 900; white-space: nowrap; }
    </style>
  </head><body>${cards}${autoPrint ? printOnLoadScript(300) : ''}</body></html>`;
}

/** Prints rows from stickerRows, each `copies` times. */
export function printStickers(rows, options = {}) {
  const labels = rows.flatMap((row) => Array(row.copies).fill(row));
  if (!labels.length) return { ok: false, reason: 'no_stock' };
  const html = buildPriceTagHtml(labels, options);
  const popup = openPrintWindow(html, { width: 420, height: 360 });
  if (popup.ok) return { ...popup, copies: labels.length };
  return { ...printHtml(html, { width: 420, height: 360, fallbackPopup: false }), copies: labels.length };
}

export function printPriceTags(products, { allowZeroStock = false, catalog = products, ...options } = {}) {
  return printStickers(collectPriceTagCopies(products, { allowZeroStock, catalog }), options);
}
