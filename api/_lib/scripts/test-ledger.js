const { buildLedgerIndex, computeCustomerLedger, computeCompanyReceivables } = require('../lib/ledger');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const customer = { id: 'c1', name: 'Ali Press', phone: '03001234567', credit_balance: 100 };
const orders = [
  { id: 'o1', order_id: 'ORD-1', customer_id: 'c1', total_amount: 1000, balance_amount: 400, doc_type: 'Order', status: 'Ready' },
  { id: 'o2', order_id: 'ORD-2', customer_phone: '+92 300 1234567', total_amount: 500, balance_amount: 500, doc_type: 'Order', status: 'Printing' },
  { id: 'o3', order_id: 'ORD-X', customer_id: 'c1', total_amount: 50, balance_amount: 50, doc_type: 'Order', status: 'Cancelled' },
];
const invoices = [
  { id: 'i1', invoice_no: 'INV-1', customer_id: 'c1', order_id: 'ORD-1', total: 1000, paid: 600, previous_balance: 0, status: 'Partial' },
];

const led = computeCustomerLedger(customer, orders, invoices, []);
assert(led.outstanding === 800, `expected 800 got ${led.outstanding}`);
assert(led.creditBalance === 100, 'credit');

const paidEarly = computeCustomerLedger(
  { id: 'c1', phone: '03001234567', credit_balance: 0 },
  [{ id: 'o1', order_id: 'ORD-1', customer_id: 'c1', total_amount: 1000, balance_amount: 400, doc_type: 'Order' }],
  [{ id: 'i1', customer_id: 'c1', order_id: 'ORD-1', total: 1000, paid: 1000, previous_balance: 0 }],
  []
);
assert(paidEarly.outstanding === 0, `paid invoice must not keep stale order balance, got ${paidEarly.outstanding}`);

const combinedInvoice = computeCustomerLedger(
  { id: 'c1', credit_balance: 0 },
  [
    { id: 'o1', order_id: 'ORD-1', customer_id: 'c1', total_amount: 1000, balance_amount: 0 },
    { id: 'o2', order_id: 'ORD-2', customer_id: 'c1', total_amount: 550, balance_amount: 50 },
  ],
  [{ id: 'i1', customer_id: 'c1', order_id: 'ORD-1', order_ids: ['ORD-1', 'ORD-2'], total: 1550, paid: 1550 }],
  []
);
assert(combinedInvoice.outstanding === 0, 'a paid combined invoice settles its additional orders');

const parkedCredit = computeCustomerLedger(
  { id: 'c1', credit_balance: 3000 },
  [{ id: 'o1', order_id: 'ORD-1', customer_id: 'c1', total_amount: 3000, balance_amount: 3000, doc_type: 'Order' }],
  [{ id: 'i1', customer_id: 'c1', order_id: 'ORD-1', invoice_no: 'INV-1', total: 3000, paid: 0, previous_balance: 0 }],
  []
);
assert(parkedCredit.invoiceOutstanding === 3000, `invoice due should stay visible, got ${parkedCredit.invoiceOutstanding}`);
assert(parkedCredit.outstanding === 0, `unallocated credit offsets AR, got ${parkedCredit.outstanding}`);

const reassigned = computeCustomerLedger(
  { id: 'c1', credit_balance: 0 },
  [{ id: 'o9', order_id: 'ORD-9', customer_id: 'c2', total_amount: 700, balance_amount: 700, doc_type: 'Order' }],
  [{ id: 'i9', customer_id: 'c1', order_id: 'ORD-9', total: 700, paid: 0, previous_balance: 0 }],
  []
);
assert(reassigned.outstanding === 0, "an invoice for another customer's order is not this customer's due");

const manyCustomers = Array.from({ length: 400 }, (_, i) => ({ id: `c${i}`, phone: `0300${1000000 + i}`, credit_balance: 0 }));
const manyOrders = Array.from({ length: 1000 }, (_, i) => ({
  id: `order_${i}`, order_id: `ORD-${i}`, customer_id: `c${i % 400}`, total_amount: 100, balance_amount: 80, doc_type: 'Order',
}));
const manyInvoices = manyOrders.slice(0, 800).map((o, i) => ({
  id: `inv_${i}`, order_id: o.order_id, order_ids: [o.order_id], customer_id: o.customer_id, total: 100, paid: 50,
}));
const startedAt = Date.now();
assert(computeCompanyReceivables(manyOrders, manyInvoices, manyCustomers, []) === 800 * 50 + 200 * 80, 'receivables at volume');
assert(Date.now() - startedAt < 2000, 'balances must not rescan every order for every customer');
const shared = buildLedgerIndex(manyOrders, manyInvoices, []);
assert(computeCustomerLedger(manyCustomers[0], [], [], [], { index: shared }).outstanding === 180, 'shared index');

console.log('ledger tests ok');
