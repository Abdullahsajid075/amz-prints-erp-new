/**
 * The assistant's cards for invoices and for changing saved orders. As in assistant.js,
 * nothing is saved here: each card is saved by the browser through the ERP's own routes.
 *
 * A line that came from an order belongs to that order. It is changed there, and the
 * server prices the linked invoice again by itself.
 */
const { id, today, num } = require('./util');
const { isJobLine } = require('./jobCosting');
const { normPhone } = require('./duplicateGuard');

const rupees = (value) => `Rs ${num(value).toLocaleString('en', { maximumFractionDigits: 2 })}`;
const lower = (value) => String(value ?? '').trim().toLowerCase();
const isCancelled = (row) => /^cancel/i.test(String(row.status || ''));
const orderKeys = (order) => [order.id, order.orderId].filter(Boolean).map(String);
const isService = (line) => line.productType === 'Service';

/** What a line says about itself; the browser compares it with the saved entry before changing that. */
const facts = (lines) => lines.map((line) => [line.name || '', num(line.quantity), num(line.rate), line.size || '']);

module.exports = ({ fail, text, money, isDate, oneLine, wantAmount, wantItems, findProduct, directLine, jobLine, findOrder, isOpen, statusOf }) => {
  const amountOf = (line) => money(num(line.quantity) * num(line.rate));
  const show = (line, more) => ({ name: line.name, quantity: num(line.quantity), size: line.size || undefined, rate: num(line.rate), amount: amountOf(line), job: isJobLine(line) || undefined, ...more });
  const wasText = (line) => (isJobLine(line) || isService(line) ? `${num(line.quantity)}, ${rupees(amountOf(line))}` : `${num(line.quantity)} × ${rupees(line.rate)}`);

  /** Numbered as the find_* tools list them. */
  function applyChanges(lines, changes, changeLine) {
    const wanted = new Map();
    (Array.isArray(changes) ? changes : []).forEach((change) => {
      const at = Number(change.line);
      if (!Number.isInteger(at) || at < 1 || at > lines.length) fail(`There is no line ${text(change.line, 10)}. The lines are: ${lines.map((line, i) => `${i + 1}) ${text(line.name, 80)}`).join('; ')}.`);
      if (wanted.has(at)) fail(`Give line ${at} only once.`);
      wanted.set(at, change);
    });
    const kept = [];
    const shown = [];
    lines.forEach((line, index) => {
      const change = wanted.get(index + 1);
      if (!change) {
        kept.push(line);
        shown.push(show(line));
        return;
      }
      const next = changeLine(line, change);
      if (change.remove === true) {
        shown.push(show(line, { change: 'Removed' }));
        return;
      }
      kept.push(next.saved);
      shown.push(show(next.saved, { change: 'Changed', was: wasText(line), ...next.show }));
    });
    return { kept, shown };
  }

  function changeSimpleLine(line, change) {
    if (change.remove === true) return {};
    if (change.quantity == null && change.rate == null) fail(`Say what changes on ${line.name}: quantity, rate or remove.`);
    if (isService(line) && change.quantity != null && num(change.quantity) !== num(line.quantity)) fail(`${line.name} is a service, booked once for its whole price of ${rupees(amountOf(line))}. Give rate as the new whole price, without a quantity.`);
    return {
      saved: {
        ...line,
        quantity: change.quantity == null ? num(line.quantity) : wantAmount(change.quantity, line.name),
        rate: change.rate == null ? num(line.rate) : wantAmount(change.rate, `${line.name} rate`),
      },
    };
  }

  function changeJob(line, change, products) {
    if (change.remove === true) return {};
    const { costing } = line;
    if (change.rate != null) fail(`${line.name} is a print job: its price comes from its parts and discount. Give parts or discount instead of rate.`);
    if (costing.version !== 2) fail(`${line.name} was booked in the older way. Its items are changed with Edit on the Orders screen.`);
    const name = text(change.note) || line.name;
    const size = change.size == null ? line.size || '' : text(change.size, 60);
    if (change.parts) {
      if (costing.services.some((s) => s.outside)) fail(`${line.name} has work given to a vendor, so its parts are changed with Edit on the Orders screen.`);
      const built = jobLine({ note: name, size, quantity: change.quantity ?? line.quantity, parts: change.parts, discount: change.discount ?? costing.discount }, products);
      return { saved: { ...line, ...built.saved, productId: line.productId, notes: line.notes || '' }, show: { parts: built.show.parts, discount: built.show.discount } };
    }
    if (change.quantity != null && num(change.quantity) !== num(line.quantity)) {
      const parts = [
        ...costing.materials.map((m) => `${num(m.sheets)} x ${m.name} (product_id ${m.productId})`),
        ...costing.services.map((s) => `${num(s.quantity)} x ${s.name} (product_id ${s.productId || 'none'})`),
      ].join('; ');
      fail(`With another quantity, also give parts: all that the whole job now uses. At present: ${parts}. Ask the person how much is needed if it is not clear; send the same parts again to keep the price.`);
    }
    if (change.discount == null) {
      if (name === line.name && size === (line.size || '')) fail(`Say what changes on ${line.name}.`);
      return { saved: { ...line, name, size } };
    }
    const full = money([...costing.materials.map((m) => num(m.sheets) * num(m.rate)), ...costing.services.map((s) => num(s.quantity) * num(s.rate))].reduce((sum, value) => sum + value, 0));
    const discount = money(wantAmount(change.discount, `${name} discount`, { zero: true }));
    if (!(full - discount > 0)) fail(`${name}: the discount must be less than ${full}.`);
    return { saved: { ...line, name, size, rate: money(full - discount) / num(line.quantity), costing: { ...costing, discount, finalPrice: null } }, show: { discount } };
  }

  /** A catalogue item, or one that is only named, on an invoice without an order. */
  function invoiceLine(line, products) {
    if (line.product_id) {
      const { saved, show: shown } = directLine(line, findProduct(products, line.product_id));
      const { sku: _sku, ...item } = saved;
      return { saved: { ...item, sourceOrderId: '' }, show: { ...shown, savedRate: shown.savedRate } };
    }
    const name = text(line.name, 200) || fail('Give product_id, or the name of an item that is not in the catalogue.');
    const saved = {
      productId: '', variationId: '', variationName: '', options: [], name, quantity: wantAmount(line.quantity, name), rate: wantAmount(line.rate, `${name} rate`), size: '', material: '', description: '', notes: '', productType: 'Product', sourceOrderId: '',
    };
    return { saved, show: show(saved) };
  }

  /** The same sums as the invoice form. */
  function invoiceSums(items, taxRate, discount) {
    const subtotal = money(items.reduce((sum, item) => sum + num(item.quantity) * num(item.rate), 0));
    const tax = money((subtotal * taxRate) / 100);
    const totalAmount = money(subtotal + tax - discount);
    if (totalAmount < 0) fail(`The discount cannot be more than ${money(subtotal + tax)}.`);
    return { subtotal, taxRate, tax, discount, totalAmount };
  }
  const sumRows = ({ subtotal, taxRate, tax, discount }) => (tax > 0 || discount > 0 ? [
    { label: 'Subtotal', amount: subtotal },
    ...(tax > 0 ? [{ label: `Tax ${taxRate}%`, amount: tax }] : []),
    ...(discount > 0 ? [{ label: 'Discount', amount: -discount }] : []),
  ] : undefined);
  const wantTax = (value) => {
    const rate = wantAmount(value, 'tax_percent', { zero: true });
    return rate > 100 ? fail('tax_percent cannot be more than 100.') : rate;
  };
  const wantDate = (value, label) => {
    const date = text(value, 10);
    return isDate(date) ? date : fail(`${label} must be a date, as YYYY-MM-DD.`);
  };

  /** The bill the server puts a new order of this customer on; same rule as findOpenInvoiceForCustomer. */
  function openInvoiceOf(invoices, order) {
    const phone = normPhone(order.customerPhone).slice(-10);
    return invoices.filter((inv) => !isCancelled(inv) && inv.balanceAmount > 0.009
      && ((order.customerId && inv.customerId === order.customerId) || (phone && normPhone(inv.customerPhone).slice(-10) === phone)))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
  }

  async function invoiceForOrders(input, { read }) {
    const [allOrders, invoices] = await Promise.all([read('/orders'), read('/invoices')]);
    const orders = wantItems([...new Set(input.orders.map((ref) => findOrder(allOrders, ref)))], 10, 'order');
    const [first] = orders;
    orders.forEach((order) => {
      if (statusOf(order) === 'Cancelled') fail(`${order.orderId} is cancelled, so it gets no invoice.`);
      if (order.invoiceNumber) fail(`${order.orderId} is already on invoice ${order.invoiceNumber}. Tell the person; use prepare_invoice_edit to change that invoice.`);
      if (order.customerId !== first.customerId) fail(`${first.orderId} and ${order.orderId} belong to different customers. Prepare one invoice for each customer.`);
    });
    const open = openInvoiceOf(invoices, first);
    const extras = ['discount', 'tax_percent', 'due_date', 'notes'].filter((key) => input[key] != null);
    if (extras.length && (open || orders.length > 1)) {
      fail(`${open ? `The customer's open invoice ${open.invoiceNumber} takes this order too` : 'Several orders go on this invoice'}, so ${extras.join(', ')} cannot be set in the same step. Prepare it without that, and once it is saved use prepare_invoice_edit.`);
    }
    const lines = orders.flatMap((order) => order.products);
    const sums = invoiceSums(lines, input.tax_percent == null ? 0 : wantTax(input.tax_percent), input.discount == null ? 0 : money(wantAmount(input.discount, 'Discount', { zero: true })));
    const dueDate = input.due_date == null ? undefined : wantDate(input.due_date, 'due_date');
    const notes = input.notes == null ? undefined : text(input.notes, 1000);
    const total = extras.length ? sums.totalAmount : money(orders.reduce((sum, order) => sum + num(order.totalAmount), 0));
    return {
      kind: 'invoice',
      title: open ? 'Add to invoice' : 'New invoice',
      details: [
        { label: 'Customer', value: [first.customerName, first.customerPhone].filter(Boolean).join(', ') },
        { label: orders.length > 1 ? 'Orders' : 'Order', value: orders.map((order) => order.orderId).join(', ') },
        ...oneLine('Invoice', open && `${open.invoiceNumber}, now ${rupees(open.totalAmount)}`),
        ...oneLine('Due date', dueDate),
        ...oneLine('Notes', notes),
      ],
      lines: lines.map((line) => show(line)),
      sums: sumRows(sums),
      total,
      paid: money(orders.reduce((sum, order) => sum + num(order.advancePayment), 0)),
      note: open ? `This customer has an unpaid invoice, so the ERP adds the order to it. ${open.invoiceNumber} becomes ${rupees(open.totalAmount + total)}.` : undefined,
      save: {
        orderIds: orders.map((order) => order.id),
        ...(extras.length ? { change: { ...sums, ...(dueDate ? { dueDate } : {}), ...(notes ? { notes } : {}) }, was: facts(lines) } : {}),
      },
    };
  }

  async function invoiceWithoutOrder(input, { read, can }) {
    if (!can('invoices')) fail('This person has no access to invoices without an order.');
    const [products, customers] = await Promise.all([read('/products', { photos: 0 }), read('/customers')]);
    const customer = customers.find((c) => String(c.id) === String(input.customer_id)) || fail('Give orders, or the customer_id of a saved customer from find_customers.');
    if (customer.blocked) fail(`${customer.name} is blocked: ${customer.blockReason || 'an admin has to unblock them first'}.`);
    const lines = wantItems(input.lines, 40, 'line').map((line) => invoiceLine(line, products));
    const items = lines.map((line) => line.saved);
    const sums = invoiceSums(items, input.tax_percent == null ? 0 : wantTax(input.tax_percent), input.discount == null ? 0 : money(wantAmount(input.discount, 'Discount', { zero: true })));
    if (!(sums.totalAmount > 0)) fail('The total must be above 0.');
    const dueDate = input.due_date == null ? '' : wantDate(input.due_date, 'due_date');
    return {
      kind: 'invoice',
      title: 'New invoice',
      details: [
        { label: 'Customer', value: [customer.name, customer.phone].filter(Boolean).join(', ') },
        ...oneLine('Due date', dueDate),
        ...oneLine('Notes', text(input.notes, 1000)),
      ],
      lines: lines.map((line) => line.show),
      sums: sumRows(sums),
      total: sums.totalAmount,
      note: 'This invoice has no order behind it, and is saved as unpaid.',
      save: {
        body: {
          id: id('inv'),
          orderIds: [],
          customerId: customer.id,
          customerName: customer.name,
          customerPhone: customer.phone || '',
          customerEmail: customer.email || '',
          customerAddress: customer.address || '',
          date: today(),
          dueDate,
          notes: text(input.notes, 1000),
          items,
          ...sums,
          paidAmount: 0,
        },
      },
    };
  }

  return {
    prepare_invoice(input, context) {
      const fromOrders = Array.isArray(input.orders) && input.orders.length > 0;
      if (fromOrders && input.lines?.length) fail('Give either orders or lines. Items to add to an order go through prepare_order_edit.');
      return fromOrders ? invoiceForOrders(input, context) : invoiceWithoutOrder(input, context);
    },

    async prepare_invoice_edit(input, { read }) {
      const wanted = lower(input.invoice);
      const invoice = (await read('/invoices')).find((inv) => wanted && [inv.invoiceNumber, inv.id].some((key) => lower(key) === wanted));
      if (!invoice) fail(`There is no invoice "${text(input.invoice, 60)}". Use find_invoices.`);
      if (isCancelled(invoice)) fail(`${invoice.invoiceNumber} is cancelled, so it cannot be changed.`);
      const [orders, products] = await Promise.all([
        input.changes?.length && invoice.orderIds.length ? read('/orders') : [],
        input.add_lines?.length ? read('/products', { photos: 0 }) : [],
      ]);
      const linked = orders.filter((order) => orderKeys(order).some((key) => invoice.orderIds.includes(key)));
      const { kept, shown } = applyChanges(invoice.items, input.changes, (line, change) => {
        // Older lines do not say which order they came from.
        const order = line.sourceOrderId
          ? { orderId: line.sourceOrderId }
          : linked.find((row) => row.products.some((p) => lower(p.name) === lower(line.name)));
        if (order) fail(`${line.name} belongs to order ${order.orderId}. Use prepare_order_edit on that order; its invoice is corrected with it.`);
        return changeSimpleLine(line, change);
      });
      const added = (input.add_lines || []).map((line) => invoiceLine(line, products));
      const items = [...kept, ...added.map((line) => line.saved)];
      if (!items.length) fail('An invoice needs at least one line.');
      const itemsChanged = input.changes?.length > 0 || added.length > 0;
      const taxRate = input.tax_percent == null ? invoice.taxRate : wantTax(input.tax_percent);
      const discount = input.discount == null ? invoice.discount : money(wantAmount(input.discount, 'Discount', { zero: true }));
      const moneyChanged = itemsChanged || taxRate !== invoice.taxRate || discount !== invoice.discount;
      const sums = moneyChanged ? invoiceSums(items, taxRate, discount) : null;
      const plain = [
        ['date', 'Date', input.date == null ? undefined : wantDate(input.date, 'date'), invoice.date],
        ['dueDate', 'Due date', input.due_date == null ? undefined : wantDate(input.due_date, 'due_date'), invoice.dueDate],
        ['notes', 'Notes', input.notes == null ? undefined : text(input.notes, 1000), invoice.notes],
      ].filter(([, , next, before]) => next !== undefined && next !== before);
      if (!moneyChanged && !plain.length) fail(`This changes nothing on ${invoice.invoiceNumber}.`);
      const total = sums ? sums.totalAmount : invoice.totalAmount;
      const extra = money(invoice.paidAmount - total - invoice.previousBalance);
      return {
        kind: 'invoice_edit',
        title: 'Change invoice',
        details: [
          { label: 'Invoice', value: invoice.invoiceNumber },
          { label: 'Customer', value: invoice.customerName },
          ...plain.map(([, label, next, before]) => ({ label, value: `${before || 'none'} → ${next || 'none'}` })),
          ...(taxRate !== invoice.taxRate ? [{ label: 'Tax', value: `${invoice.taxRate}% → ${taxRate}%` }] : []),
          ...(discount !== invoice.discount ? [{ label: 'Discount', value: `${rupees(invoice.discount)} → ${rupees(discount)}` }] : []),
          ...(total !== invoice.totalAmount ? [{ label: 'Total before', value: rupees(invoice.totalAmount) }] : []),
        ],
        lines: itemsChanged ? [...shown, ...added.map((line) => ({ ...line.show, change: 'New' }))] : [],
        sums: sums ? sumRows(sums) : undefined,
        total,
        paid: invoice.paidAmount,
        previous: invoice.previousBalance || undefined,
        note: extra > 0.009 ? `${rupees(extra)} more than the new total is already paid. It stays with the customer as advance balance.` : undefined,
        save: {
          invoiceId: invoice.id,
          change: {
            ...Object.fromEntries(plain.map(([key, , next]) => [key, next])),
            ...(sums || {}),
            ...(itemsChanged ? { items } : {}),
          },
          was: sums ? { lines: facts(invoice.items), taxRate: invoice.taxRate, discount: invoice.discount } : undefined,
          now: sums ? { lines: facts(items), taxRate, discount } : undefined,
        },
      };
    },

    async prepare_order_edit(input, { read }) {
      const [orders, products] = await Promise.all([read('/orders'), read('/products', { photos: 0 })]);
      const order = findOrder(orders, input.order);
      if (lower(order.docType) === 'pos') fail(`${order.orderId} was sold at the till, so its items cannot be changed.`);
      if (!isOpen(order)) fail(`${order.orderId} is ${statusOf(order)}. A finished order is not changed any more.${order.invoiceNumber ? ` A discount can still go on its invoice ${order.invoiceNumber} with prepare_invoice_edit.` : ''}`);
      const { kept, shown } = applyChanges(order.products, input.changes, (line, change) => (isJobLine(line)
        ? changeJob(line, change, products)
        : changeSimpleLine(line, change)));
      const added = (input.add_lines || []).map((line) => (line.type === 'job' ? jobLine(line, products) : directLine(line, findProduct(products, line.product_id))));
      const items = [...kept, ...added.map((line) => line.saved)];
      if (!items.length) fail('An order needs at least one item. To drop the whole order, prepare_order_status with Cancelled.');
      const itemsChanged = input.changes?.length > 0 || added.length > 0;
      const deliveryDate = input.delivery_date == null ? undefined : wantDate(input.delivery_date, 'delivery_date');
      if (deliveryDate && deliveryDate < today()) fail('delivery_date must be today or later.');
      const remarks = input.remarks == null ? undefined : text(input.remarks, 1000) || fail('Remarks cannot be emptied here. Give the new text.');
      const plain = [
        ['deliveryDate', 'Delivery date', deliveryDate, order.deliveryDate],
        ['remarks', 'Remarks', remarks, order.remarks],
      ].filter(([, , next, before]) => next !== undefined && next !== before);
      if (!itemsChanged && !plain.length) fail(`This changes nothing on ${order.orderId}.`);
      const total = itemsChanged ? money(items.reduce((sum, line) => sum + amountOf(line), 0)) : order.totalAmount;
      const notes = [
        itemsChanged && order.invoiceNumber && `Invoice ${order.invoiceNumber} is corrected with it.`,
        itemsChanged && order.advancePayment > total + 0.009 && `${rupees(order.advancePayment - total)} more than the new total is already paid. It stays with the customer as advance balance, or goes to another order on the same invoice.`,
      ].filter(Boolean);
      return {
        kind: 'order_edit',
        title: 'Change order',
        details: [
          { label: 'Order', value: order.orderId },
          { label: 'Customer', value: order.customerName },
          ...plain.map(([, label, next, before]) => ({ label, value: `${before || 'none'} → ${next}` })),
          ...(total !== order.totalAmount ? [{ label: 'Total before', value: rupees(order.totalAmount) }] : []),
        ],
        lines: itemsChanged ? [...shown, ...added.map((line) => ({ ...line.show, change: 'New' }))] : [],
        total,
        paid: order.advancePayment,
        note: notes.join(' ') || undefined,
        save: {
          orderId: order.id,
          change: {
            ...Object.fromEntries(plain.map(([key, , next]) => [key, next])),
            ...(itemsChanged ? { products: items, totalAmount: total } : {}),
          },
          was: itemsChanged ? facts(order.products) : undefined,
          now: itemsChanged ? facts(items) : undefined,
        },
      };
    },
  };
};
