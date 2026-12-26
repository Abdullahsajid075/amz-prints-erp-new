import assert from 'node:assert/strict';
import { buildDeliveryCardsHtml, cardPosition, deliveryCards, splitItems } from './deliveryCards.js';

// First card top left, then down the column; the sixth starts the right column.
const spots = Array.from({ length: 11 }, (_, i) => cardPosition(i));
assert.ok(spots.slice(0, 5).every((s) => s.left === spots[0].left), 'first five share the left column');
assert.ok(spots.slice(5, 10).every((s) => s.left === spots[5].left && s.left > spots[0].left), 'next five go right');
assert.equal(spots[5].top, spots[0].top);
assert.deepEqual(spots[10], { ...spots[0], sheet: 1 });
assert.ok(spots[1].top - spots[0].top > 51, 'cutting gap between rows');
assert.deepEqual([spots[0].left, spots[5].left], [8, 113], 'each column is centred in its 105 mm half');
assert.ok(spots[4].top + 51 < 297 && spots[5].left + 89 < 210, 'fits A4');

// Every item is printed, over more cards when needed.
const items = Array.from({ length: 12 }, (_, i) => ({ name: `Item ${i + 1}`, quantity: i + 1 }));
const parts = splitItems(items);
assert.equal(parts.length, 3);
assert.equal(parts.flat().length, 12);
assert.equal(splitItems([]).length, 1);

const order = { id: 'o1', orderId: 'ORD-1', customerName: 'Ali <b>', products: items.slice(0, 2) };
const cards = deliveryCards([{ order, customerCode: 'ALI-1234', address: 'King Road', copies: 3 }, { order: { ...order, id: 'o2', products: items }, copies: 1 }]);
assert.equal(cards.length, 6);
assert.deepEqual(cards.slice(3).map((c) => c.part), ['1/3', '2/3', '3/3']);

const html = buildDeliveryCardsHtml(cards);
assert.ok(html.includes('Ali &lt;b&gt;') && !html.includes('Ali <b>'), 'names are escaped');
assert.ok(html.includes('ALI-1234'));
assert.equal(html.match(/class="sheet"/g).length, 1);
assert.ok(!buildDeliveryCardsHtml(cards, { print: false }).includes('window.print'));

// A print job shows its note, size and quantity, never what it is made of.
const job = { name: `Customized book printing ${'long note '.repeat(12)}end`, size: 'A4', quantity: 5, costing: { materials: [{ name: 'Secret paper' }], services: [{ name: 'Secret binding' }] } };
const jobCard = buildDeliveryCardsHtml(deliveryCards([{ order: { ...order, products: [job] } }]));
assert.ok(jobCard.includes('note end</b> · A4') && jobCard.includes('<b class="qty">5</b>'));
assert.ok(jobCard.includes('-webkit-line-clamp:4'), 'a long note is not cut after two lines');
assert.ok(!jobCard.includes('Secret'));
const shortJob = buildDeliveryCardsHtml(deliveryCards([{ order: { ...order, products: [{ ...job, name: 'Wedding cards' }] } }]));
assert.ok(shortJob.includes('<ul class="one">') && shortJob.includes('<span class="details">A4</span>') && shortJob.includes('<b class="qty">5</b>'));
assert.ok(!shortJob.includes('Secret'));

console.log('deliveryCards ok');
