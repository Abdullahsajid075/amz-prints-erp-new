/**
 * Custom jobs on an order: the customer sees a note ("Customized book printing"),
 * staff see the materials and services behind it.
 *
 * A line with `costing` is a custom job. `taken` on a material is the number of
 * sheets already cut from stock; only this file changes it. Stock is kept in packs,
 * so 20 sheets out of a pack of 100 take 0.2 from on-hand. A row with unit 'own' is
 * counted the way the product is stocked and priced (packs, pieces, sq ft): `sheets` is
 * then that count, with one "sheet" to the pack.
 *
 * version 2 rows hold the amounts for the whole job. Older rows are per piece of the line quantity.
 *
 * frontend/src/utils/jobCosting.js holds the same sums for the screen; the test compares them.
 */
const { num, today } = require('./util');
const { isServiceProduct, productTracksInventory, asArray } = require('./helpers');
const { catalogOnHand, applyOnHandDelta } = require('./inventoryStock');
const { isDeliveredStatus } = require('./deliveryWorkflow');
const { offsetSpecs } = require('./offsetCost');

const BASES = ['job', 'piece', 'sheet'];
const BILL_PREFIX = 'jobbill_';
const EPS = 1e-6;

const positive = (value) => Math.max(0, num(value));
const money = (value) => Number(num(value).toFixed(2));
const packs = (value) => Number(num(value).toFixed(6));
const text = (value, max = 200) => String(value ?? '').trim().slice(0, max);
const badRequest = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

const isOwnUnit = (material) => material.unit === 'own';

function sheetsFor(material, quantity) {
  const total = positive(material.sheetsPerPiece) * positive(quantity) + positive(material.extraSheets);
  return isOwnUnit(material) ? Number(total.toFixed(3)) : Math.ceil(total - EPS);
}

function serviceCount(service, quantity, sheets) {
  if (service.basis === 'piece') return positive(quantity);
  if (service.basis === 'sheet') return sheets;
  return service.quantity == null || service.quantity === '' ? 1 : positive(service.quantity);
}

function isJobLine(line) {
  return !!line && !!line.costing && typeof line.costing === 'object';
}

function jobLines(products) {
  return asArray(products).filter(isJobLine);
}

const materialKey = (m) => `${m.productId}::${m.variationId || ''}`;

function eachMaterial(products) {
  return jobLines(products).flatMap((line) => asArray(line.costing.materials));
}

/** The chosen variations of a row, so the form shows them again. The price is already in the rate. */
function chosenOptions(row) {
  const options = asArray(row.options).filter((o) => o && text(o.id)).slice(0, 50)
    .map((o) => ({ id: text(o.id), group: text(o.group), name: text(o.name) }));
  return options.length ? { options } : {};
}

/** What a row of a saved job needs per quantity, so it still follows the quantity when the order is opened again. */
function scaleOf(row) {
  const amount = positive(row.scale?.amount);
  const per = positive(row.scale?.per);
  return per > 0 ? { scale: { amount, per, whole: row.scale.whole === true } } : {};
}

function cleanCosting(raw, lineQuantity, jobName) {
  const version = num(raw.version) === 2 ? 2 : 1;
  const quantity = version === 2 ? 1 : lineQuantity;
  const materials = asArray(raw.materials).filter((m) => m && m.productId).slice(0, 50).map((m) => {
    const own = isOwnUnit(m);
    const sheetsPerPack = own ? 1 : num(m.sheetsPerPack);
    if (!(sheetsPerPack > 0)) throw badRequest(`${jobName}: enter how many sheets are in one pack of ${text(m.name) || 'the material'}.`);
    const row = {
      productId: text(m.productId),
      variationId: text(m.variationId),
      ...chosenOptions(m),
      name: text(m.name),
      ...(own ? { unit: 'own', unitLabel: text(m.unitLabel, 40) } : {}),
      ...(m.stocked === false ? { stocked: false } : {}),
      sheetsPerPack,
      sheetsPerPiece: positive(m.sheetsPerPiece),
      extraSheets: positive(m.extraSheets),
      rate: positive(m.rate),
      cost: positive(m.cost),
      taken: 0,
      ...scaleOf(m),
    };
    row.sheets = sheetsFor(row, quantity);
    return row;
  });
  const sheets = materials.reduce((sum, m) => sum + m.sheets, 0);
  const services = asArray(raw.services).filter((s) => s && text(s.name)).slice(0, 50).map((s) => {
    const basis = BASES.includes(s.basis) ? s.basis : 'job';
    const outside = s.outside === true;
    if (outside && !text(s.vendorId)) throw badRequest(`${jobName}: select the vendor who does ${text(s.name)}.`);
    const count = serviceCount({ ...s, basis }, quantity, sheets);
    const vendorRate = outside ? positive(s.vendorRate) : 0;
    return {
      ...(text(s.productId) ? { productId: text(s.productId) } : {}),
      name: text(s.name),
      ...chosenOptions(s),
      basis,
      ...(basis === 'job' ? { quantity: count } : {}),
      rate: positive(s.rate),
      outside,
      vendorId: outside ? text(s.vendorId) : '',
      vendorName: outside ? text(s.vendorName) : '',
      vendorRate,
      vendorTotal: money(vendorRate * count),
      ...scaleOf(s),
      ...offsetSpecs(s),
    };
  });
  return {
    ...(version === 2 ? { version } : {}),
    materials,
    services,
    discount: money(positive(raw.discount)),
    finalPrice: raw.finalPrice == null || raw.finalPrice === '' ? null : positive(raw.finalPrice),
  };
}

/** Rebuilds the job lines from what the browser sent. What was cut from stock comes only from the saved order. */
/** Jobs the customer has not approved yet. Each job of an order is approved on its own. */
function jobsToApprove(products) {
  return jobLines(products).filter((line) => !line.approval);
}

/** Warns when an order goes to printing with jobs the customer has not approved. */
function approvalNotice(previousStatus, order) {
  if (!/^printing$/i.test(String(order.status || '')) || workStarted(previousStatus)) return '';
  const names = jobsToApprove(order.products).map((line) => line.name);
  return names.length ? `Not approved by the customer yet: ${names.join('; ')}` : '';
}

/** Records or takes back the approval of one job; returns the order's new lines. */
function approveJob(products, productId, approval) {
  const lines = asArray(products);
  if (!productId || !jobLines(lines).some((line) => line.productId === productId)) {
    throw badRequest('This job is not on the order any more. Reload the order.', 404);
  }
  return lines.map((line) => {
    if (!isJobLine(line) || line.productId !== productId) return line;
    const { approval: _old, ...job } = line;
    return approval ? { ...job, approval } : job;
  });
}

function prepareJobLines(products, savedProducts = []) {
  // An approval is only changed by approveJob, so saving the order form cannot lose or add one.
  const approvals = new Map(jobLines(savedProducts).map((line) => [line.productId, line.approval]));
  const lines = asArray(products).map((sent) => {
    if (!isJobLine(sent)) return sent;
    const { approval: _sent, ...line } = sent;
    const approval = approvals.get(line.productId);
    const name = text(line.name, 300);
    if (!name) throw badRequest('Write the note the customer will see on the custom job.');
    return {
      ...line, name, costing: cleanCosting(line.costing, line.quantity, name), ...(approval ? { approval } : {}),
    };
  });
  if (!jobLines(lines).length) return lines;
  shareTaken(lines, takenPacks(savedProducts));
  return lines;
}

/**
 * What we paid for the products of a job. Staff are never sent it, so it cannot come from their
 * browser: a product that was on the saved order keeps its price, a new one gets today's.
 */
function fillBuyingPrices(products, savedProducts, packPriceOf) {
  const key = (m) => `${materialKey(m)}::${m.unit || ''}::${m.sheetsPerPack}`;
  const saved = new Map(eachMaterial(savedProducts).map((m) => [key(m), positive(m.cost)]));
  eachMaterial(products).forEach((m) => {
    m.cost = saved.get(key(m)) ?? buyingPrice(m, packPriceOf);
  });
  return products;
}

const buyingPrice = (material, packPriceOf) => Number((positive(packPriceOf(material.productId)) / (isOwnUnit(material) ? 1 : num(material.sheetsPerPack) || 1)).toFixed(4));

function takenPacks(products) {
  const map = new Map();
  eachMaterial(products).forEach((m) => {
    if (!(num(m.taken) > 0)) return;
    map.set(materialKey(m), packs((map.get(materialKey(m)) || 0) + num(m.taken) / num(m.sheetsPerPack, 1)));
  });
  return map;
}

/** Marks up to the given packs as taken on the material rows, whole sheets only. */
function shareTaken(products, available) {
  const left = new Map(available);
  eachMaterial(products).forEach((m) => {
    const have = left.get(materialKey(m)) || 0;
    const usable = isOwnUnit(m) ? packs(have) : Math.floor(have * m.sheetsPerPack + 1e-4);
    m.taken = Math.max(0, Math.min(m.sheets, usable));
    left.set(materialKey(m), have - m.taken / m.sheetsPerPack);
  });
}

const isTracked = (row) => !!row && !isServiceProduct(row) && productTracksInventory(row);

/** Sheets an order still needs from stock, for the delivery check. */
function jobShortages(order, catalog = []) {
  const need = new Map();
  eachMaterial(order?.products || order?.items).forEach((m) => {
    const missing = num(m.sheets) - num(m.taken);
    if (!(missing > 0)) return;
    const row = need.get(materialKey(m)) || { material: m, sheets: 0, packs: 0 };
    row.sheets += missing;
    row.packs += missing / num(m.sheetsPerPack, 1);
    need.set(materialKey(m), row);
  });
  const shortages = [];
  need.forEach(({ material, sheets, packs: wanted }) => {
    const row = catalog.find((p) => String(p.id) === material.productId);
    if (!isTracked(row)) return;
    const have = catalogOnHand(row, material.variationId);
    if (have + EPS < wanted) {
      shortages.push({
        name: material.name || row.name || 'Material',
        required: sheets,
        available: isOwnUnit(material) ? have : Math.floor(have * num(material.sheetsPerPack, 1) + 1e-4),
      });
    }
  });
  return shortages;
}

/** Adds packs to on-hand (or removes them), again if another sale changed the row meanwhile. */
async function changeStock(db, row, variationId, delta, allowNegative) {
  let current = row;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const next = applyOnHandDelta(current, { variationId, qty: delta });
    const patch = { stock: packs(allowNegative ? num(current.stock) + delta : next.stock) };
    if (variationId && next.variations.length) {
      patch.variations = next.variations.map((v) => (v.stock == null ? v : { ...v, stock: packs(v.stock) }));
    }
    let query = db.from('products').update(patch).eq('id', current.id);
    if (current.stock != null) query = query.eq('stock', current.stock);
    const { data, error } = await query.select('id');
    if (error) throw error;
    if (data && data.length) {
      Object.assign(row, patch);
      return;
    }
    const fresh = await db.from('products').select('*').eq('id', current.id).maybeSingle();
    if (fresh.error) throw fresh.error;
    if (!fresh.data) return;
    if (delta < 0 && !allowNegative && catalogOnHand(fresh.data, variationId) + EPS < -delta) break;
    current = fresh.data;
  }
  throw badRequest('Stock changed while saving. Save the order again.', 409);
}

/**
 * Moves stock so that it matches the job lines, and writes `taken` on them.
 * mode: take = cut what is needed (as far as stock goes), keep = cut nothing more, release = put all back.
 * Returns an undo for when the order itself could not be saved.
 */
async function settleJobStock(db, savedProducts, products, { mode = 'take', policy, loadCatalog }) {
  const before = takenPacks(savedProducts);
  const materials = eachMaterial(products);
  const done = [];
  const undo = async () => {
    for (const step of done.splice(0)) await changeStock(db, step.row, step.variationId, -step.delta, policy.allowNeg);
  };
  if (!before.size && (!materials.length || mode !== 'take')) return undo;
  const catalog = await loadCatalog();
  const find = (key) => catalog.find((p) => String(p.id) === key.split('::')[0]);

  const available = new Map();
  const keys = new Set([...before.keys(), ...materials.map(materialKey)]);
  keys.forEach((key) => {
    const held = before.get(key) || 0;
    const row = find(key);
    if (mode === 'release') available.set(key, 0);
    else if (mode === 'keep' || !policy.track || !isTracked(row)) available.set(key, held);
    else available.set(key, policy.allowNeg ? Infinity : held + catalogOnHand(row, key.split('::')[1]));
  });
  shareTakenAll(products, available);

  const after = takenPacks(products);
  try {
    for (const key of keys) {
      const row = find(key);
      const delta = packs((before.get(key) || 0) - (after.get(key) || 0));
      if (Math.abs(delta) < EPS || !policy.track || !isTracked(row)) continue;
      const variationId = key.split('::')[1];
      await changeStock(db, row, variationId, delta, policy.allowNeg);
      done.push({ row, variationId, delta });
    }
  } catch (err) {
    await undo();
    throw err;
  }
  return undo;
}

function shareTakenAll(products, available) {
  const finite = new Map();
  available.forEach((value, key) => finite.set(key, value === Infinity ? Number.MAX_SAFE_INTEGER : value));
  shareTaken(products, finite);
}

/** Paper already printed on cannot go back on the shelf, and the vendor's work still has to be paid. */
function workStarted(status) {
  return isDeliveredStatus(status) || /^(printing|ready|closed|complete)/i.test(String(status || '').trim());
}

const billId = (order, vendorId) => `${BILL_PREFIX}${order.id}_${vendorId}`;
const isJobBill = (id) => String(id || '').startsWith(BILL_PREFIX);

function vendorTotals(products) {
  const vendors = new Map();
  jobLines(products).forEach((line) => asArray(line.costing.services).forEach((s) => {
    if (!s.outside || !s.vendorId) return;
    const row = vendors.get(s.vendorId) || { vendorId: s.vendorId, vendorName: s.vendorName, items: [], total: 0 };
    if (s.vendorTotal > 0) {
      // Kept without a product id, so receiving or deleting the bill never touches stock.
      row.items.push({ productId: '', name: `Service: ${s.name} (${line.name})`, quantity: 1, rate: s.vendorTotal, productType: 'Service' });
      row.total = money(row.total + s.vendorTotal);
    }
    vendors.set(s.vendorId, row);
  }));
  return vendors;
}

/**
 * Works out the vendor bills for an order before anything is saved.
 * mode: active, cancel (unpaid bills are cancelled) or remove (order deleted).
 */
async function planJobBills(db, order, savedProducts, products, mode = 'active') {
  const wanted = mode === 'active' ? vendorTotals(products) : new Map();
  const all = new Map([...vendorTotals(savedProducts), ...vendorTotals(products)]);
  if (!all.size) return { steps: [], notice: '' };
  const { data, error } = await db.from('purchases').select('*').in('id', [...all.keys()].map((v) => billId(order, v)));
  if (error) throw error;
  const bills = data || [];
  const steps = [];
  const notices = [];
  let count = bills.length;
  all.forEach((vendor, vendorId) => {
    const id = billId(order, vendorId);
    const bill = bills.find((row) => row.id === id);
    const next = wanted.get(vendorId);
    const total = next ? next.total : 0;
    const paid = bill ? num(bill.paid_amount) : 0;
    const label = bill ? (bill.purchase_no || bill.id) : '';
    if (mode === 'cancel') {
      if (!bill || /cancel/i.test(bill.status)) return;
      if (paid > 0) notices.push(`${vendor.vendorName || 'Vendor'} was already paid on bill ${label}, so that bill stays open. Check it in Purchases.`);
      else steps.push({ action: 'update', id, row: { status: 'Cancelled' } });
      return;
    }
    if (paid > total + 0.009) {
      throw badRequest(`${vendor.vendorName || 'The vendor'} was already paid Rs ${paid} for this order (bill ${label}). The service cannot be ${total > 0 ? 'less than that' : 'removed'}.`, 409);
    }
    if (!(total > 0)) {
      if (bill) steps.push({ action: 'delete', id });
      return;
    }
    const row = { vendor_name: next.vendorName, items: next.items, total, status: 'Received' };
    if (bill) {
      steps.push({ action: 'update', id, row });
      return;
    }
    count += 1;
    steps.push({
      action: 'insert',
      id,
      row: {
        id,
        purchase_no: `SRV-${order.order_id || order.id}${count > 1 ? `-${count}` : ''}`,
        date: today(),
        vendor_id: vendorId,
        linked_order_id: order.order_id || order.id,
        actual_delivery_date: today(),
        paid_amount: 0,
        // The marker tells the purchase screens that no stock is waiting on this bill.
        notes: `[STOCK_APPLIED] Service bill made from order ${order.order_id || order.id}`,
        ...row,
      },
    });
  });
  return { steps, notice: notices.join(' ') };
}

async function saveJobBills(db, dbWrite, plan) {
  for (const step of plan.steps) {
    if (step.action === 'insert') await dbWrite('purchases', step.row, { mode: 'insert' });
    else if (step.action === 'update') await dbWrite('purchases', step.row, { mode: 'update', id: step.id });
    else {
      const { error } = await db.from('purchases').delete().eq('id', step.id);
      if (error) throw error;
    }
  }
}

/** Order lines as a customer may see them. */
function withoutCosting(products) {
  return asArray(products).map((line) => {
    if (!line || typeof line !== 'object') return line;
    const { costing, discount, ...rest } = line;
    return rest;
  });
}

const MATERIALS_KEY = 'job_materials';

function materialSetup(settings) {
  const saved = settings && settings[MATERIALS_KEY];
  return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
}

function cleanMaterialSetup(body = {}) {
  const sheetsPerPack = num(body.sheetsPerPack);
  if (!(sheetsPerPack > 0)) throw badRequest('Enter how many sheets are in one pack.');
  return { sheetsPerPack, rate: positive(body.rate), packCost: positive(body.packCost) };
}

module.exports = {
  approvalNotice,
  approveJob,
  MATERIALS_KEY,
  buyingPrice,
  cleanMaterialSetup,
  eachMaterial,
  fillBuyingPrices,
  isJobBill,
  isJobLine,
  jobLines,
  jobShortages,
  jobsToApprove,
  materialSetup,
  planJobBills,
  prepareJobLines,
  saveJobBills,
  settleJobStock,
  withoutCosting,
  workStarted,
};
