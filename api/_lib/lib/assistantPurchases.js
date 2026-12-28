/**
 * The assistant's lookups and cards for buying: purchase orders, what arrived, and bills
 * from the market. As in assistant.js, nothing is saved here: the browser saves each card
 * through the ERP's own routes.
 *
 * An order is only expected goods. Receiving it makes the bill, for what really came.
 */
const { id, today, num } = require('./util');
const { productTracksInventory } = require('./helpers');
const { isJobBill } = require('./jobCosting');
const { withoutStockAppliedNote } = require('./inventoryStock');
const { findDuplicateContact, normName } = require('./duplicateGuard');

const MARKET = 'Market purchase';
const STATES = ['upcoming', 'received', 'cancelled'];
const rupees = (value) => `Rs ${num(value).toLocaleString('en', { maximumFractionDigits: 2 })}`;
const lower = (value) => String(value ?? '').trim().toLowerCase();
const stateOf = (purchase) => (/cancel|revers/i.test(purchase.status) ? 'cancelled' : purchase.isBill ? 'received' : 'upcoming');
const nameOf = (line) => (line.variationName && !String(line.name).includes(line.variationName) ? `${line.name}, ${line.variationName}` : line.name || 'Item');
/** What the lines say; the browser compares it with the saved order before changing that. */
const facts = (lines) => lines.map((line) => [line.name || '', num(line.quantity), num(line.rate), line.size || '']);

module.exports = ({ fail, text, money, isDate, oneLine, wantAmount, wantItems, findProduct, matches }) => {
  const amountOf = (line) => money(num(line.quantity) * num(line.rate));
  const totalOf = (lines) => money(lines.reduce((sum, line) => sum + amountOf(line), 0));
  const show = (line, more) => ({ name: nameOf(line), quantity: num(line.quantity), rate: num(line.rate), amount: amountOf(line), ...more });
  const wasText = (line) => `${num(line.quantity)} × ${rupees(line.rate)}`;

  function wantDate(value, label) {
    const date = text(value, 10);
    return isDate(date) ? date : fail(`${label} must be a date, as YYYY-MM-DD.`);
  }
  const pastDate = (value, label) => {
    const date = value == null ? today() : wantDate(value, label);
    return date > today() ? fail(`${label} must be today or earlier.`) : date;
  };

  function wantVendor(input, vendors) {
    if (input.vendor_id) {
      return { vendor: vendors.find((v) => String(v.id) === String(input.vendor_id)) || fail('There is no vendor with this id. Use find_vendors.') };
    }
    const newVendor = { id: id('vend'), name: text(input.new_vendor?.name, 120), phone: text(input.new_vendor?.phone, 40) };
    if (!newVendor.name) fail('Give vendor_id, or the name of a new vendor. Ask who the goods come from.');
    const known = findDuplicateContact(vendors, newVendor);
    if (known) fail(`This vendor is already saved: ${known.row.name}, id ${known.row.id}. Use that id if it is the same one, otherwise ask.`);
    return { vendor: newVendor, newVendor };
  }

  /** A catalogue product, or something bought by name only, such as a service. */
  function wantLine(item, products, { rateNeeded }) {
    const typed = !item.product_id;
    const product = typed ? null : findProduct(products, item.product_id);
    const name = typed ? text(item.name, 150) || fail('Give product_id, or name for a service or a thing that is not in the catalogue.') : product.name;
    const same = typed && products.find((p) => normName(p.name) === normName(name));
    if (same) fail(`${same.name} is in the catalogue. Use its product_id ${same.id}.`);
    const group = (product?.optionGroups || []).find((g) => g.stock);
    const choice = group?.choices.find((c) => c.id === String(item.choice_id || ''));
    if (group && !choice) fail(`${name}: give choice_id, one of ${group.choices.map((c) => `${c.id} (${c.name})`).join(', ')}.`);
    const quantity = wantAmount(item.quantity, name);
    const rate = item.rate == null && !rateNeeded ? num(product?.costPrice) : wantAmount(item.rate, `${name} purchase rate`, { zero: true });
    const counted = product && productTracksInventory(product);
    const saved = {
      productId: product?.id || '', name, quantity, rate, unit: product?.unit || 'piece',
      variationId: choice?.id || '', variationName: choice?.name || '', ...(typed && { productType: 'Service' }),
    };
    return { saved, before: counted ? num(choice ? choice.stock : product.stock) : null };
  }
  const withStock = ({ saved, before }) => show(saved, before == null ? {} : { before, after: Number((before + saved.quantity).toFixed(4)) });

  function findPurchase(purchases, ref) {
    const wanted = lower(ref);
    const purchase = purchases.find((p) => wanted && [p.poNumber, p.id].some((key) => lower(key) === wanted))
      || fail(`There is no purchase order "${text(ref, 60)}". Use find_purchase_orders.`);
    if (isJobBill(purchase.id)) fail(`${purchase.poNumber} was made from the services of order ${purchase.linkedOrderId}. It is changed in that order.`);
    if (stateOf(purchase) === 'cancelled') fail(`${purchase.poNumber} is cancelled, so it cannot be changed.`);
    return purchase;
  }
  /** Applies `apply(line, change)` to the lines that are named, by the numbers find_purchase_orders shows. */
  function mapLines(lines, changes, apply) {
    const wanted = new Map();
    (Array.isArray(changes) ? changes : []).forEach((change) => {
      const at = Number(change.line);
      if (!Number.isInteger(at) || at < 1 || at > lines.length) fail(`There is no line ${text(change.line, 10)}. The lines are: ${lines.map((line, i) => `${i + 1}) ${text(nameOf(line), 80)}`).join('; ')}.`);
      if (wanted.has(at)) fail(`Give line ${at} only once.`);
      wanted.set(at, change);
    });
    return lines.map((line, index) => apply(line, wanted.get(index + 1)));
  }
  const basics = (purchase) => [{ label: purchase.isBill ? 'Bill' : 'Purchase order', value: purchase.poNumber }, { label: 'Vendor', value: purchase.vendorName }];
  const saveChange = (purchase, change) => ({ purchaseId: purchase.id, was: facts(purchase.items), now: change.items ? facts(change.items) : undefined, change });
  function assertPaid(purchase, total) {
    if (total + 0.009 < purchase.paidAmount) fail(`${rupees(purchase.paidAmount)} is already paid on ${purchase.poNumber}, so its total cannot be ${rupees(total)}. That payment has to be cancelled on the Payments screen first.`);
  }

  const lookups = {
    async find_purchase_orders({ query, state }, { read }) {
      if (state != null && !STATES.includes(state)) fail(`state must be one of: ${STATES.join(', ')}.`);
      const rows = (await read('/purchases')).filter((p) => (!state || stateOf(p) === state)
        && matches([p.poNumber, p.vendorName, p.vendorInvoiceNumber, ...p.items.map(nameOf)], text(query, 100)));
      return {
        found: rows.length,
        orders: rows.slice(0, 20).map((p) => ({
          order: p.poNumber,
          state: stateOf(p),
          vendor: p.vendorName,
          date: p.date,
          expected: p.expectedDeliveryDate || undefined,
          received_on: p.isBill ? p.actualDeliveryDate || undefined : undefined,
          vendor_bill_number: p.vendorInvoiceNumber || undefined,
          total: p.total,
          paid: p.paidAmount,
          owed: p.outstanding,
          items: p.items.slice(0, 40).map((line, i) => `${i + 1}) ${line.orderedQuantity == null ? '' : `ordered ${num(line.orderedQuantity)}, received `}${num(line.quantity)} x ${text(nameOf(line), 80)} at ${rupees(line.rate)}`),
        })),
      };
    },
  };

  const cards = {
    async prepare_purchase_order(input, { read }) {
      const [products, vendors] = await Promise.all([read('/products', { photos: 0 }), read('/vendors')]);
      const { vendor, newVendor } = wantVendor(input, vendors);
      const expected = input.expected_date == null ? '' : wantDate(input.expected_date, 'expected_date');
      if (expected && expected < today()) fail('expected_date must be today or later.');
      const lines = wantItems(input.items, 40, 'item').map((item) => wantLine(item, products, { rateNeeded: false }).saved);
      const message = text(input.message, 1000);
      return {
        kind: 'purchase_order',
        title: 'New purchase order',
        details: [
          { label: newVendor ? 'New vendor' : 'Vendor', value: [vendor.name, vendor.phone].filter(Boolean).join(', ') },
          ...oneLine('Expected', expected),
          ...oneLine('Message', message),
        ],
        lines: lines.map((line) => show(line)),
        total: totalOf(lines),
        note: 'It shows under upcoming items. Nothing is owed until it is received.',
        newVendor,
        save: {
          id: id('pur'), vendorId: vendor.id, vendorName: vendor.name, purchaseDate: today(), expectedDeliveryDate: expected,
          status: 'Submitted', items: lines, total: totalOf(lines), notes: message,
        },
      };
    },

    async prepare_purchase_edit(input, { read }) {
      const [purchases, products] = await Promise.all([read('/purchases'), input.add_items?.length ? read('/products', { photos: 0 }) : []]);
      const purchase = findPurchase(purchases, input.order);
      const shown = [];
      const kept = mapLines(purchase.items, input.changes, (line, change) => {
        if (!change) { shown.push(show(line)); return line; }
        if (change.remove === true) { shown.push(show(line, { change: 'Removed' })); return null; }
        if (change.quantity == null && change.rate == null) fail(`Say what changes on ${nameOf(line)}: quantity, rate or remove.`);
        const next = {
          ...line,
          quantity: change.quantity == null ? num(line.quantity) : wantAmount(change.quantity, nameOf(line)),
          rate: change.rate == null ? num(line.rate) : wantAmount(change.rate, `${nameOf(line)} rate`, { zero: true }),
        };
        shown.push(show(next, { change: 'Changed', was: wasText(line) }));
        return next;
      }).filter(Boolean);
      const added = (input.add_items || []).map((item) => wantLine(item, products, { rateNeeded: purchase.isBill }).saved);
      const items = [...kept, ...added];
      if (!items.length) fail('A purchase order needs at least one item. To drop all of it, use prepare_purchase_cancel.');
      const itemsChanged = input.changes?.length > 0 || added.length > 0;
      if (purchase.isBill && input.expected_date != null) fail(`${purchase.poNumber} is already received, so it has no expected date.`);
      const plain = [
        ['expectedDeliveryDate', 'Expected', input.expected_date == null ? undefined : wantDate(input.expected_date, 'expected_date'), purchase.expectedDeliveryDate],
        ['vendorInvoiceNumber', "Vendor's bill no.", input.bill_number == null ? undefined : text(input.bill_number, 80), purchase.vendorInvoiceNumber],
        ['notes', 'Message', input.message == null ? undefined : text(input.message, 1000), withoutStockAppliedNote(purchase.notes)],
      ].filter(([, , next, before]) => next !== undefined && next !== before);
      if (!itemsChanged && !plain.length) fail(`This changes nothing on ${purchase.poNumber}.`);
      const total = itemsChanged ? totalOf(items) : purchase.total;
      assertPaid(purchase, total);
      return {
        kind: 'purchase_edit',
        title: purchase.isBill ? 'Change bill' : 'Change purchase order',
        details: [
          ...basics(purchase),
          ...plain.map(([, label, next, before]) => ({ label, value: `${before || 'none'} → ${next || 'none'}` })),
          ...(total !== purchase.total ? [{ label: 'Total before', value: rupees(purchase.total) }] : []),
        ],
        lines: itemsChanged ? [...shown, ...added.map((line) => show(line, { change: 'New' }))] : [],
        total,
        paid: purchase.paidAmount,
        note: purchase.isBill && itemsChanged ? 'Stock is corrected with it.' : undefined,
        save: saveChange(purchase, {
          ...Object.fromEntries(plain.map(([key, , next]) => [key, next])),
          ...(itemsChanged ? { items, total, totalAmount: total } : {}),
        }),
      };
    },

    async prepare_purchase_received(input, { read }) {
      const purchase = findPurchase(await read('/purchases'), input.order);
      if (purchase.isBill) fail(`${purchase.poNumber} is already received. Use prepare_purchase_edit to correct its bill.`);
      const date = pastDate(input.date, 'date');
      const items = mapLines(purchase.items, input.items, (line, change) => ({
        ...line,
        orderedQuantity: num(line.quantity),
        quantity: change?.received == null ? num(line.quantity) : wantAmount(change.received, nameOf(line), { zero: true }),
        rate: change?.rate == null ? num(line.rate) : wantAmount(change.rate, `${nameOf(line)} rate`, { zero: true }),
      }));
      if (!items.some((line) => line.quantity > 0)) fail('Nothing arrived, so there is no bill. Use prepare_purchase_cancel if the order is dropped.');
      const total = totalOf(items);
      const unpriced = items.find((line) => line.quantity > 0 && !(line.rate > 0));
      if (unpriced) fail(`Ask for the final rate of ${nameOf(unpriced)}; the bill needs it.`);
      assertPaid(purchase, total);
      const billNumber = input.bill_number == null ? purchase.vendorInvoiceNumber : text(input.bill_number, 80);
      return {
        kind: 'purchase_received',
        title: 'Purchase received',
        details: [...basics(purchase), { label: 'Received on', value: date }, ...oneLine("Vendor's bill no.", billNumber)],
        lines: items.map((line, i) => show(line, line.quantity !== line.orderedQuantity || line.rate !== num(purchase.items[i].rate) ? { was: wasText(purchase.items[i]) } : {})),
        total,
        paid: purchase.paidAmount,
        note: 'Saving adds this to stock and makes the bill on the vendor’s statement.',
        save: saveChange(purchase, { items, total, totalAmount: total, status: 'Received', actualDeliveryDate: date, vendorInvoiceNumber: billNumber }),
      };
    },

    async prepare_purchase_cancel(input, { read }) {
      const purchase = findPurchase(await read('/purchases'), input.order);
      if (purchase.paidAmount > 0.009) fail(`${rupees(purchase.paidAmount)} is already paid on ${purchase.poNumber}. That payment has to be cancelled on the Payments screen first.`);
      return {
        kind: 'purchase_cancel',
        title: purchase.isBill ? 'Cancel bill' : 'Cancel purchase order',
        details: basics(purchase),
        lines: purchase.items.map((line) => show(line)),
        total: purchase.total,
        note: purchase.isBill ? 'Its goods come out of stock, and the bill leaves the vendor’s statement.' : 'Its items leave the upcoming list.',
        save: saveChange(purchase, { status: 'Cancelled' }),
      };
    },

    async prepare_stock_in(input, { read }) {
      const [products, vendors, purchases] = await Promise.all([read('/products', { photos: 0 }), read('/vendors'), read('/purchases')]);
      const fromMarket = !input.vendor_id && !input.new_vendor?.name;
      const { vendor, newVendor } = fromMarket ? { vendor: { id: '', name: text(input.shop, 120) || MARKET } } : wantVendor(input, vendors);
      const billNumber = text(input.bill_number, 80);
      const repeat = billNumber && purchases.find((p) => p.vendorId === vendor.id && (vendor.id || lower(p.vendorName) === lower(vendor.name))
        && normName(p.vendorInvoiceNumber) === normName(billNumber) && stateOf(p) !== 'cancelled');
      if (repeat) fail(`Bill ${billNumber} of ${vendor.name} is already saved as ${repeat.poNumber}. Tell the person; do not add it twice.`);
      const date = pastDate(input.date, 'date');
      const lines = wantItems(input.items, 40, 'item').map((item) => wantLine(item, products, { rateNeeded: true }));
      const items = lines.map((line) => line.saved);
      const total = totalOf(items);
      const paid = input.paid == null ? 0 : money(wantAmount(input.paid, 'paid', { zero: true }));
      if (paid > total + 0.009) fail(`paid cannot be more than the bill of ${rupees(total)}.`);
      if (fromMarket && paid + 0.009 < total) fail('Money is owed on this bill, so it needs a vendor: give vendor_id or new_vendor. If it was paid in full, give paid as the whole total. Ask if you do not know.');
      return {
        kind: 'stock_in',
        title: fromMarket ? 'Market bill' : 'Bill for goods received',
        details: [
          { label: newVendor ? 'New vendor' : fromMarket ? 'Bought from' : 'Vendor', value: [vendor.name, vendor.phone].filter(Boolean).join(', ') },
          ...oneLine('Bill number', billNumber),
          { label: 'Date', value: date },
        ],
        lines: lines.map(withStock),
        total,
        paid,
        note: paid > 0 ? 'Saving records the bill and this payment.' : 'Saving records the bill as unpaid.',
        newVendor,
        save: {
          id: id('pur'), vendorId: vendor.id, vendorName: vendor.name, vendorInvoiceNumber: billNumber,
          purchaseDate: date, actualDeliveryDate: date, status: 'Received', items, total, paidAmount: 0, notes: '',
        },
        payment: paid > 0 ? { amount: paid, method: text(input.paid_method, 60) || 'Cash', date } : undefined,
      };
    },
  };

  return { lookups, cards };
};
