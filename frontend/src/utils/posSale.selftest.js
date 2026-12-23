import { posReceiptRef, isPosPayment, displayPaymentRef, parsePosCashier, parsePosAdjustments, tenderSuggestions, settleTender } from './posSale.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

assert(posReceiptRef('POS-1001') === 'POSR-POS-1001', 'POSR prefix');
assert(posReceiptRef('POSR-POS-1001') === 'POSR-POS-1001', 'already prefixed');
assert(isPosPayment({ category: 'POS Sale', reference: 'INV-1' }), 'pos category');
assert(displayPaymentRef({ category: 'POS Sale', notes: 'POS Sale POS-88', reference: 'INV-9' }) === 'POSR-POS-88', 'display from notes');
assert(parsePosCashier({ remarks: 'POS Sale · Cash · By Ali Khan · Recv 100' }) === 'Ali Khan', 'cashier from remarks');
assert(parsePosCashier({ cashier: 'Sara' }) === 'Sara', 'cashier field');

const discounted = parsePosAdjustments({ remarks: 'POS Sale · Cash · Disc 10% Rs 150.5 (sub 1505) · Tax 40 · By Ali · Recv 2000 · Change 605.5' });
assert(discounted.discount === 150.5 && discounted.tax === 40, 'discount and tax from remarks');
assert(parsePosAdjustments({ remarks: 'POS Sale · Cash · By Ali · Recv 100 · Change 0' }).discount === 0, 'no discount');

const same = (a, b, msg) => assert(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)}`);
same(tenderSuggestions(740), [800, 1000, 5000], 'next notes');
same(tenderSuggestions(5000), [], 'exact notes need no suggestion');
const ahmed = { id: 'c1', name: 'Ahmed' };
const settle = (received, method = 'Cash', customer = ahmed) => settleTender({ payable: 700, received, method, customer });
same(settle(''), { received: 700, due: 0, change: 0, collected: 700, problem: '' }, 'empty means exact');
same(settle('1000'), { received: 1000, due: 0, change: 300, collected: 700, problem: '' }, 'change');
same(settle('200'), { received: 200, due: 500, change: 0, collected: 200, problem: '' }, 'balance on account');
same(settle('0').due, 700, 'nothing paid');
assert(settle('200', 'Cash', { id: 'cust_walkin' }).problem && settle('200', 'Cash', { name: 'Walk In' }).problem, 'walk-in pays in full');
assert(settle('1000', 'Card').problem, 'no change on a card');

console.log('posSale ok');
