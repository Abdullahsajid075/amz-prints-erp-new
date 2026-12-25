import assert from 'node:assert/strict';
import { orderStageBars } from './orderStageBars.js';

const counts = (rows) => Object.fromEntries(orderStageBars(rows).map((b) => [b.label, b.count]));

assert.deepEqual(counts([]), { Pending: 0, Submitted: 0, Designing: 0, Proof: 0, Printing: 0, Deliverable: 0 });
assert.deepEqual(counts([
  { name: 'Pending', value: 2 },
  { name: 'Order Received', value: 3 },
  { name: 'Unknown', value: 1 },
  { name: 'Proof Approval', value: 1 },
  { name: 'Printing', value: 4 },
  { name: 'Packing', value: 1 },
  { name: 'Ready', value: 1 },
  { name: 'Ready for Delivery', value: 5 },
  { name: 'Delivered', value: 40 },
  { name: 'Completed', value: 3 },
  { name: 'Cancelled', value: 9 },
]), { Pending: 2, Submitted: 4, Designing: 0, Proof: 1, Printing: 5, Deliverable: 6 });
assert.equal(counts([{ name: 'On Hold', value: 2 }]).Other, 2);

console.log('orderStageBars ok');
