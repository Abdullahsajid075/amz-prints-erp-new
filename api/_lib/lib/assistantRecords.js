/**
 * What the assistant can read beyond orders, invoices and people, and the documents it makes.
 * A document is only data here (headings, columns, rows, totals), taken from the ERP and never
 * from the AI, except for a letter. The browser draws the PDF from it.
 */
const { today, num } = require('./util');
const { isServiceProduct, productTracksInventory } = require('./helpers');

const MAX_ROWS = 1500;
const purchaseState = (p) => (/cancel|revers/i.test(p.status) ? 'Cancelled' : p.isBill ? 'Received' : 'Upcoming');
const isCancelled = (row) => /cancel/i.test(String(row.status || ''));
const itemsText = (lines) => (Array.isArray(lines) ? lines : []).map((line) => `${num(line.quantity)} x ${line.name || 'Item'}`).join(', ');
const label = (text, type) => ({ label: text, ...(type ? { type } : {}) });

/** Money moved by a payment row: in, out, or none for entries that only move a customer's credit. */
function cashOf(row) {
  const type = String(row.type || 'inflow').toLowerCase();
  if (type === 'adjustment' || type === 'credit_applied') return 0;
  return /outflow|^out$/.test(type) ? -num(row.amount) : num(row.amount);
}

const RECORDS = {
  orders: {
    title: 'Orders',
    access: ['orders'],
    path: '/orders',
    search: (o) => [o.orderId, o.customerName, o.customerPhone],
    columns: [label('Order'), label('Date'), label('Customer'), label('Items'), label('Status'), label('Total', 'money'), label('Balance', 'money')],
    row: (o, { statusOf }) => [o.orderId, o.date, o.customerName, itemsText(o.products), statusOf(o), o.totalAmount, o.balanceAmount],
    status: (o, { statusOf }) => statusOf(o),
  },
  invoices: {
    title: 'Invoices',
    access: ['invoices', 'accounts'],
    path: '/invoices',
    search: (i) => [i.invoiceNumber, i.customerName, i.customerPhone, ...i.orderIds],
    columns: [label('Invoice'), label('Date'), label('Due date'), label('Customer'), label('Status'), label('Total', 'money'), label('Paid', 'money'), label('Balance', 'money')],
    row: (i) => [i.invoiceNumber, i.date, i.dueDate, i.customerName, i.status, i.totalAmount, i.paidAmount, isCancelled(i) ? 0 : i.balanceAmount],
  },
  quotations: {
    title: 'Quotations',
    access: ['quotations'],
    path: '/quotations',
    search: (q) => [q.orderId, q.customerName, q.customerPhone],
    columns: [label('Quotation'), label('Date'), label('Customer'), label('Items'), label('Status'), label('Total', 'money')],
    row: (q) => [q.orderId, q.date, q.customerName, itemsText(q.products), q.status, q.totalAmount],
  },
  payments: {
    title: 'Payments',
    access: ['accounts'],
    path: '/payments',
    search: (p) => [p.customerName, p.category, p.method, p.refId, p.notes],
    columns: [label('Date'), label('Party'), label('For'), label('Method'), label('Reference'), label('Received', 'money'), label('Paid out', 'money')],
    row: (p) => [p.date, p.customerName, p.category, p.method, p.refId, Math.max(0, cashOf(p)), Math.max(0, -cashOf(p))],
    keep: (p) => cashOf(p) !== 0,
  },
  expenses: {
    title: 'Expenses',
    access: ['accounts'],
    path: '/expenses',
    search: (e) => [e.category, e.description, e.paidTo, e.notes],
    columns: [label('Date'), label('Category'), label('Description'), label('Paid to'), label('Status'), label('Amount', 'money')],
    row: (e) => [e.date, e.category, e.description, e.paidTo, e.status, e.amount],
  },
  purchases: {
    title: 'Purchases',
    access: ['purchases'],
    path: '/purchases',
    search: (p) => [p.poNumber, p.vendorName, p.vendorInvoiceNumber],
    columns: [label('Purchase'), label('Date'), label('Vendor'), label('Items'), label('Status'), label('Total', 'money'), label('Paid', 'money'), label('Balance', 'money')],
    row: (p) => [p.poNumber, p.date, p.vendorName, itemsText(p.items), purchaseState(p), p.total, p.paidAmount, p.outstanding],
    status: purchaseState,
    note: 'The totals count received purchases only.',
  },
  employees: {
    title: 'Employees',
    access: ['hr'],
    path: '/employees',
    search: (e) => [e.name, e.designation, e.department, e.role],
    columns: [label('Name'), label('Designation'), label('Department'), label('Phone'), label('Joined'), label('Status'), label('Salary', 'money')],
    row: (e) => [e.name, e.designation || e.role, e.department, e.phone, e.joinDate, e.status, e.salary],
  },
  tasks: {
    title: 'Tasks',
    // Every signed-in user has tasks; the route sends staff only their own.
    access: ['assistant'],
    path: '/tasks',
    date: (t) => String(t.createdAt || '').slice(0, 10),
    search: (t) => [t.title, t.assigneeName, t.description],
    columns: [label('Task'), label('Given to'), label('Priority'), label('Status'), label('Deadline')],
    row: (t) => [t.title, t.assigneeName, t.priority, t.status, t.deadline],
  },
  customer_dues: {
    title: 'Customer dues',
    access: ['customers', 'accounts', 'invoices'],
    path: '/customers',
    now: true,
    search: (c) => [c.name, c.phone],
    columns: [label('Customer'), label('Phone'), label('Owes', 'money')],
    row: (c) => [c.name, c.phone, c.outstanding],
    keep: (c) => c.outstanding > 0.009,
    sort: (a, b) => b.outstanding - a.outstanding,
  },
  stock: {
    title: 'Stock',
    access: ['warehouse'],
    path: '/products',
    now: true,
    search: (p) => [p.name, p.category],
    columns: [label('Item'), label('Category'), label('Unit'), label('On hand', 'number'), label('Purchase price', 'money'), label('Value', 'money')],
    row: (p) => [p.name, p.category, p.unit, p.stock, num(p.costPrice), Math.max(0, num(p.stock)) * num(p.costPrice)],
    keep: (p) => p.active && productTracksInventory(p),
    unsummed: ['Purchase price'],
    note: 'Value counts only items whose purchase price is saved.',
    // Only an admin sees what the stock was bought for.
    forStaff: {
      columns: [label('Item'), label('Category'), label('Unit'), label('On hand', 'number')],
      row: (p) => [p.name, p.category, p.unit, p.stock],
      note: undefined,
    },
  },
  price_list: {
    title: 'Price list',
    access: ['orders', 'warehouse', 'pos', 'quotations'],
    path: '/products',
    now: true,
    search: (p) => [p.name, p.category],
    columns: [label('Item'), label('Category'), label('Type'), label('Unit'), label('Price', 'money')],
    row: (p) => [p.name, p.category, isServiceProduct(p) ? 'Service' : 'Product', isServiceProduct(p) ? '' : p.unit, p.effectivePrice],
    keep: (p) => p.active,
    unsummed: ['Price'],
  },
};
/** Those without a find_* tool of their own. */
const SEARCHED = ['quotations', 'payments', 'expenses', 'purchases', 'employees', 'tasks'];
const SINGLE = ['invoice', 'order', 'quotation'];
const DOCUMENTS = ['business_report', 'customer_statement', 'vendor_statement', ...SINGLE, 'letter', ...Object.keys(RECORDS), 'vendor_dues'];

module.exports = ({ fail, text, money, isDate, matches, statusOf }) => {
  const allow = (can, access) => { if (!access.some(can)) fail('This person has no access to that part of the ERP.'); };
  function period({ from, to }) {
    [from, to].filter((date) => date != null && date !== '').forEach((date) => { if (!isDate(date)) fail('Give from and to as YYYY-MM-DD.'); });
    if (from && to && from > to) fail('from must be before to.');
    return from && to ? `${from} to ${to}` : from ? `From ${from}` : to ? `Until ${to}` : 'All dates';
  }

  async function rowsOf(type, { query, status, from, to }, { read, can }) {
    const record = can('costs') ? RECORDS[type] : { ...RECORDS[type], ...RECORDS[type].forStaff };
    allow(can, record.access);
    const dateOf = record.date || ((row) => String(row.date || '').slice(0, 10));
    const stateOf = record.status || ((row) => row.status);
    const rows = (await read(record.path, record.path === '/products' ? { photos: 0 } : undefined))
      .filter((row) => (!record.keep || record.keep(row)) && matches(record.search(row), query)
        && (!status || text(stateOf(row, { statusOf })).toLowerCase() === text(status).toLowerCase())
        && (record.now || type === 'employees' || ((!from || dateOf(row) >= from) && (!to || dateOf(row) <= to))));
    if (record.sort) rows.sort(record.sort);
    // A cancelled entry, or a purchase that has not arrived, is listed, but its money does not count.
    const sums = record.columns.map((column, at) => (column.type === 'money' && !record.unsummed?.includes(column.label)
      ? { label: column.label, value: money(rows.reduce((sum, row) => sum + (isCancelled(row) || row.isBill === false ? 0 : num(record.row(row, { statusOf })[at])), 0)), type: 'money' }
      : null)).filter(Boolean);
    return { record, rows, cells: rows.map((row) => record.row(row, { statusOf })), sums };
  }

  const section = (columns, rows, heading) => ({ ...(heading ? { heading } : {}), columns, rows: rows.slice(0, MAX_ROWS).map((row) => row.map((cell) => (typeof cell === 'number' ? money(cell) : text(cell, 300)))) });
  const rest = (count) => (count > MAX_ROWS ? `The first ${MAX_ROWS} of ${count} rows are shown. The totals count all of them.` : '');

  function grouped(rows, name, amount) {
    const groups = new Map();
    rows.forEach((row) => groups.set(name(row) || 'Other', (groups.get(name(row) || 'Other') || 0) + amount(row)));
    return [...groups].sort((a, b) => b[1] - a[1]);
  }

  async function businessReport(input, { read, can }) {
    allow(can, ['reports', 'accounts']);
    const from = input.from || `${today().slice(0, 7)}-01`;
    const to = input.to || today();
    const subtitle = period({ from, to });
    const [stats, orders, expenses] = await Promise.all([read('/dashboard/stats', { from, to }), read('/orders'), read('/expenses')]);
    const within = (row) => row.date >= from && row.date <= to;
    const sold = orders.filter((o) => within(o) && !isCancelled(o));
    const items = new Map();
    sold.forEach((o) => o.products.forEach((line) => {
      const row = items.get(line.name) || [text(line.name, 100) || 'Item', 0, 0];
      row[1] += num(line.quantity);
      row[2] += num(line.quantity) * num(line.rate);
      items.set(line.name, row);
    }));
    const spent = expenses.filter((e) => within(e) && e.approved);
    const top = (rows) => rows.slice(0, 10);
    return {
      title: 'Business report',
      subtitle,
      sections: [
        section([label('Summary'), label('Amount', 'money')], [
          ['Sales', num(stats.revenue)], ['Money received', num(stats.cashIn)], ['Money paid out', num(stats.cashOut)], ['Expenses', num(stats.expenses)],
          ['Owed to vendors, bills of this period', num(stats.payables)], ['Owed by customers today', num(stats.receivables)],
        ]),
        section([label('Orders by stage'), label('Orders', 'number')], grouped(orders.filter(within), statusOf, () => 1)),
        section([label('Best customers'), label('Sales', 'money')], top(grouped(sold, (o) => o.customerName, (o) => num(o.totalAmount)))),
        section([label('Best selling items'), label('Quantity', 'number'), label('Sales', 'money')], top([...items.values()].sort((a, b) => b[2] - a[2]))),
        section([label('Expenses by category'), label('Amount', 'money')], grouped(spent, (e) => e.category, (e) => num(e.amount))),
      ].filter((part) => part.rows.length),
      totals: [{ label: 'Orders', value: num(stats.totalOrders), type: 'number' }, { label: 'Sales', value: money(stats.revenue), type: 'money' }, { label: 'Expenses', value: money(stats.expenses), type: 'money' }],
    };
  }

  async function statement(input, { read, can }) {
    allow(can, ['customers', 'accounts', 'invoices']);
    const subtitle = period(input);
    const customer = (await read('/customers')).find((c) => String(c.id) === String(input.customer_id)) || fail('Give customer_id, from find_customers.');
    const ledger = await read(`/customers/${encodeURIComponent(customer.id)}/ledger`);
    const all = ledger.statement;
    const earlier = input.from ? all.filter((line) => line.date < input.from) : [];
    const shown = all.filter((line) => (!input.from || line.date >= input.from) && (!input.to || line.date <= input.to));
    const opening = earlier.length ? num(earlier.at(-1).balance) : 0;
    const closing = shown.length ? num(shown.at(-1).balance) : opening;
    return {
      title: 'Customer statement',
      subtitle,
      party: [{ label: 'Customer', value: customer.name }, { label: 'Phone', value: customer.phone || '' }],
      sections: [section([label('Date'), label('Details'), label('Billed', 'money'), label('Paid', 'money'), label('Balance', 'balance')], [
        ...(input.from ? [[input.from, 'Balance before', 0, 0, opening]] : []),
        ...shown.map((line) => [line.date, line.particular, num(line.debit), num(line.credit), num(line.balance)]),
      ])],
      totals: [
        { label: 'Billed', value: money(shown.reduce((sum, line) => sum + num(line.debit), 0)), type: 'money' },
        { label: 'Paid', value: money(shown.reduce((sum, line) => sum + num(line.credit), 0)), type: 'money' },
        closing < 0 ? { label: 'Advance with us', value: money(-closing), type: 'money' } : { label: 'Balance due', value: money(closing), type: 'money' },
      ],
      note: rest(shown.length),
    };
  }

  /** One invoice, order or quotation, as its customer may see it: no materials and no costs. */
  async function single(type, input, { read, can }) {
    const record = RECORDS[`${type}s`];
    allow(can, record.access);
    const wanted = text(input.number, 60).toLowerCase();
    const row = (await read(record.path)).find((entry) => wanted && [entry.invoiceNumber, entry.orderId, entry.id].some((key, at) => (type === 'invoice' && at === 1 ? false : text(key).toLowerCase() === wanted)));
    if (!row) fail(`There is no ${type} "${text(input.number, 60)}". Give its number exactly as a find_* tool returned it.`);
    const invoice = type === 'invoice';
    const lines = invoice ? row.items : row.products;
    const number = invoice ? row.invoiceNumber : row.orderId;
    const paid = invoice ? row.paidAmount : row.advancePayment;
    return {
      title: { invoice: 'Invoice', order: 'Order', quotation: 'Quotation' }[type],
      subtitle: number,
      party: [
        { label: 'Customer', value: row.customerName },
        { label: 'Phone', value: row.customerPhone },
        { label: 'Address', value: row.customerAddress },
        { label: 'Date', value: row.date },
        { label: invoice ? 'Due date' : 'Delivery date', value: invoice ? row.dueDate : row.deliveryDate },
        { label: 'Status', value: type === 'quotation' ? '' : invoice ? row.status : statusOf(row) },
      ].filter((part) => part.value),
      sections: [section([label('Item'), label('Size'), label('Quantity', 'number'), label('Rate', 'money'), label('Amount', 'money')],
        lines.map((line) => [line.name, line.size, num(line.quantity), num(line.rate), num(line.quantity) * num(line.rate)]))],
      totals: [
        ...(invoice && (row.tax > 0 || row.discount > 0) ? [{ label: 'Subtotal', value: money(row.subtotal), type: 'money' }] : []),
        ...(invoice && row.tax > 0 ? [{ label: `Tax ${row.taxRate}%`, value: money(row.tax), type: 'money' }] : []),
        ...(invoice && row.discount > 0 ? [{ label: 'Discount', value: money(row.discount), type: 'money' }] : []),
        { label: 'Total', value: money(row.totalAmount), type: 'money' },
        ...(invoice && row.previousBalance > 0 ? [{ label: 'Previous balance', value: money(row.previousBalance), type: 'money' }] : []),
        ...(type !== 'quotation' ? [{ label: 'Paid', value: money(paid), type: 'money' }, { label: 'Balance due', value: isCancelled(row) ? 0 : money(row.balanceAmount), type: 'money' }] : []),
      ],
      note: invoice ? text(row.notes, 1000) : '',
    };
  }

  async function vendorStatement(input, { read, can }) {
    allow(can, ['vendors', 'purchases', 'accounts']);
    const subtitle = period(input);
    const vendor = (await read('/vendors')).find((v) => String(v.id) === String(input.vendor_id)) || fail('Give vendor_id, from find_vendors.');
    const all = (await read(`/vendors/${encodeURIComponent(vendor.id)}/statement`)).statement;
    const shown = all.filter((line) => (!input.from || line.date >= input.from) && (!input.to || line.date <= input.to));
    const opening = input.from ? num(all.filter((line) => line.date < input.from).at(-1)?.balance) : 0;
    const closing = shown.length ? num(shown.at(-1).balance) : opening;
    return {
      title: 'Vendor statement',
      subtitle,
      party: [{ label: 'Vendor', value: vendor.name }, { label: 'Phone', value: vendor.phone || '' }],
      sections: [section([label('Date'), label('Details'), label('Purchase', 'money'), label('Paid', 'money'), label('Balance', 'balance')], [
        ...(input.from ? [[input.from, 'Balance before', 0, 0, opening]] : []),
        ...shown.map((line) => [line.date, line.particular, line.billed, line.paid, line.balance]),
      ])],
      totals: [
        { label: 'Purchases', value: money(shown.reduce((sum, line) => sum + line.billed, 0)), type: 'money' },
        { label: 'Paid', value: money(shown.reduce((sum, line) => sum + line.paid, 0)), type: 'money' },
        closing < 0 ? { label: 'Advance with vendor', value: money(-closing), type: 'money' } : { label: 'We owe', value: money(closing), type: 'money' },
      ],
      note: rest(shown.length),
    };
  }

  async function vendorDues({ read, can }) {
    allow(can, ['purchases', 'vendors', 'accounts']);
    const owed = (await read('/purchases')).filter((p) => p.outstanding > 0.009);
    const rows = grouped(owed, (p) => p.vendorName, (p) => p.outstanding);
    return {
      title: 'Vendor dues',
      subtitle: `On ${today()}`,
      sections: [section([label('Vendor'), label('We owe', 'money')], rows)],
      totals: [{ label: 'We owe', value: money(rows.reduce((sum, [, amount]) => sum + amount, 0)), type: 'money' }],
    };
  }

  async function listing(type, input, context) {
    const { record, rows, cells, sums } = await rowsOf(type, input, context);
    if (!rows.length) fail('Nothing matches, so there is nothing to put in the document. Tell the person.');
    return {
      title: record.title,
      subtitle: [record.now ? `On ${today()}` : type === 'employees' ? '' : period(input), text(input.status, 40), text(input.query, 60)].filter(Boolean).join(', '),
      sections: [section(record.columns, cells)],
      totals: [{ label: 'Entries', value: rows.length, type: 'number' }, ...sums],
      note: [record.note, rest(rows.length)].filter(Boolean).join(' '),
    };
  }

  function letter(input) {
    const body = String(input.text ?? '').trim().slice(0, 8000);
    if (!body) fail('Give the text of the letter.');
    return { title: text(input.title, 120) || fail('Give the letter a title.'), subtitle: today(), sections: [], totals: [], body };
  }

  return {
    SEARCHED,
    DOCUMENTS,

    async findRecords(input, context) {
      if (!SEARCHED.includes(input.kind)) fail(`kind must be one of: ${SEARCHED.join(', ')}.`);
      period(input);
      const { record, rows, cells, sums } = await rowsOf(input.kind, input, context);
      return {
        found: rows.length,
        totals: Object.fromEntries(sums.map((sum) => [sum.label, sum.value])),
        columns: record.columns.map((column) => column.label),
        // Newest first, as every list of the ERP.
        rows: cells.slice(0, 30).map((row) => row.map((cell) => (typeof cell === 'number' ? money(cell) : text(cell, 120)))),
      };
    },

    async makeDocument(input, context) {
      const { type } = input;
      if (!DOCUMENTS.includes(type)) fail(`type must be one of: ${DOCUMENTS.join(', ')}.`);
      const doc = type === 'business_report' ? await businessReport(input, context)
        : type === 'customer_statement' ? await statement(input, context)
          : type === 'vendor_statement' ? await vendorStatement(input, context)
          : SINGLE.includes(type) ? await single(type, input, context)
            : type === 'vendor_dues' ? await vendorDues(context)
              : type === 'letter' ? letter(input)
                : await listing(type, input, context);
      return {
        kind: 'document',
        title: [doc.title, doc.subtitle].filter(Boolean).join(', '),
        details: [
          ...(doc.party || []).slice(0, 1),
          ...doc.totals.map(({ label: name, value, type: kind }) => ({ label: name, value: kind === 'money' ? `Rs ${num(value).toLocaleString('en', { maximumFractionDigits: 2 })}` : String(value) })),
        ],
        lines: [],
        save: { doc },
      };
    },
  };
};
