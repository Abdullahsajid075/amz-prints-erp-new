const {
  COSTS_KEY, lineForSelection, splitSelection, variationRowsFromBody,
} = require('../lib/productOptions');
const { randomBytes, randomInt } = require('node:crypto');
const { supabase } = require('../db');
const { handleLogin, validateToken, sanitizeUser, clearSessionUserCache, isActiveUser } = require('../lib/auth');
const { addressOf } = require('../lib/loginGuard');
const { checkStaffPassword } = require('../lib/staffPassword');
const {
  requestAfterSigning, createLogin, changeLogin, sendLinkAgain, checkEmployeeChange, readLink, acceptLink, setEmployeeActive, forgotPassword,
} = require('../lib/staffAccess');
const {
  agreementStates, isSigned, letterText, readAgreement, saveLetterText, sendAgreement, sendAgreementTo, signAgreement, signedCopy, tellOffice,
} = require('../lib/staffAgreement');
const { isEmail, hasLeft } = require('../lib/staffMail');
const { readAll, newestFirst } = require('../lib/readAll');
const { companyWorth } = require('../lib/companyWorth');
const { renameProductEverywhere } = require('../lib/productRename');
const { loadOrderSync } = require('../lib/orderSync');
const { id, today, nowTime, dateKey, num, truthy, send, sendError } = require('../lib/util');
const { websiteCatalogSyncScript } = require('../lib/websiteCatalogSync');
const { cachedRead, clearCache } = require('../lib/memoCache');
const { loadPurchasePrices, savePurchasePrices } = require('../lib/purchasePrices');
const { listRates, saveRate } = require('../lib/costRates');
const { withPhotos, writeFile: saveCacheFile, readFile: readCacheFile } = require('../lib/photoCache');
const {
  mapCustomer, mapOrder, mapProduct, mapInvoice, mapEmployee,
  mapVendor, mapPayment, mapExpense, mapPurchase, mapUser,
  mapTask, mapBroadcast, mapBroadcastSend,
} = require('../lib/mappers');
const {
  listRows, getRow, insertRow, updateRow, deleteRow, listSends, insertSend,
  taskFromBody, broadcastFromBody, nowIso, id: opsId,
} = require('../lib/opsStore');
const { sendWhatsAppCloud, cloudConfigured } = require('../lib/whatsappCloud');
const { notifyVendorPayment } = require('../lib/vendorPaymentWhatsApp');
const { noteStageChange, waitingEmail, resumeWaiting, recentEmails } = require('../lib/orderEmail');
const { runBackup, backupStatus, backupFile } = require('../lib/onlineBackup');
const { sendMail, mailConfigured, mailFrom, mailErrorText } = require('../lib/mailer');
const {
  isAdminRole, userLabel, collectOrderIds, invoiceStatusFromPaid, asArray, uniqueStrings,
  makePortalPassword, checkPortalPassword, portalPasswordFromRow, issueCustomerToken, issueOrderOnlyToken, parseCustomerToken,
  sanitizePortalCustomer, isBlocked, productFromBody,
  withCustomerPhoto, customerPhoto, isWebsiteCatalogReady, isListedOnWebsite,
  isServiceProduct, productTracksInventory, posReceiptRef,
} = require('../lib/helpers');
const {
  buildLedgerIndex,
  computeCustomerLedger,
  computeCompanyReceivables,
  computeVendorOutstanding,
  isQuotation,
  isCancelledStatus,
  purchaseOutstanding,
  belongsToCustomer,
} = require('../lib/ledger');
const {
  INVOICE_REQUIRED_MESSAGE,
  STOCK_REQUIRED_MESSAGE,
  INVOICE_ELIGIBLE_NOTE,
  MANUAL_DELIVER_NOTE,
  RESTORE_NOTE,
  REOPEN_NOTE,
  classifyIncorrectDelivery,
  buildHistoryEntry,
  appendAdminReviewRemark,
  canDeliverOrder,
  isDeliveredStatus,
  isPosOrder,
} = require('../lib/deliveryWorkflow');
const {
  isReceivedPurchaseStatus,
  purchaseHasStockApplied,
  withStockAppliedNote,
  withoutStockAppliedNote,
  findCatalogProduct,
  orderDeliveryShortages,
  preserveProductStock,
  applyOnHandDelta,
  inventoryModeIsActive,
} = require('../lib/inventoryStock');
const { remainingOrderIds } = require('../lib/orderCancelInvoice');
const {
  MATERIALS_KEY,
  cleanMaterialSetup,
  eachMaterial,
  isJobBill,
  jobLines,
  jobShortages,
  materialSetup,
  planJobBills,
  approvalNotice, approveJob, prepareJobLines,
  buyingPrice, fillBuyingPrices,
  saveJobBills,
  settleJobStock,
  withoutCosting,
  workStarted,
} = require('../lib/jobCosting');
const {
  ORDER_ADVANCE,
  adjustCredit,
  attachOrderPayments,
  cancelPayment,
  cashTotals,
  clearDuplicateInvoice,
  correctMismatch,
  findDuplicateInvoice,
  historyOf,
  insertPayment,
  invoiceLimit,
  invoiceRemaining,
  isLinkedPayment,
  listMismatches,
  loadOrder: loadOrderByRef,
  loadOrderReceipts,
  orderReceiptRow,
  recordOrderPayment,
  refundCredit,
  removePayment,
  saveInvoiceMoney,
  settleInvoice,
  settleOrder,
  allocatePaidToOrders,
  creditCancelledInvoice,
  creditCancelledOrder,
  syncLinkedOrderBalances,
  updateLinkedInvoice,
} = require('../lib/orderPayments');
const { assertPaidStays, payPurchase, payVendor } = require('../lib/purchasePayments');
const { accountPaymentsReady, vendorBills, vendorStatement } = require('../lib/vendorAccounts');
const { billDate, purchaseBills, purchaseSpending, withoutBillPayments } = require('../lib/spending');
const { linesOf, linesToSave, purchaseIdFromCode, vendorCopy, withoutPictures } = require('../lib/purchaseOrders');
const { findDuplicateContact, duplicateContactMessage, normPhone } = require('../lib/duplicateGuard');
const { assistantStep, assistantStatus, canUse } = require('../lib/assistant');
const { RATES_KEY, cleanRates } = require('../lib/offsetCost');
const { TEMPLATES_KEY, addTemplate, templatesOf } = require('../lib/jobTemplates');
const {
  assignNewOrder, assignOrders, forgetOrder, isDesigner, isLabRow, labCounts, listLab, listTasks, loadPeople, mayUseTask, personFor, publicPerson, selfOf, setWork,
} = require('../lib/printingLab');
const { LESSONS_KEY, changeLessons, lessonsOf } = require('../lib/assistantLessons');

/** The expense a Money Out entry makes has the payment's id in its own, so both change together. */
const PAYMENT_EXPENSE = 'exp_for_';
const isOutflow = (row) => /outflow|^out$/i.test(String(row?.type || ''));
/** Money the owner takes out is not a cost of the business. */
const NOT_AN_EXPENSE = ['Owner Withdrawal'];

function expenseOfPayment(payment, user) {
  const admin = isAdminRole(user);
  return {
    id: `${PAYMENT_EXPENSE}${payment.id}`,
    date: payment.date || today(),
    category: payment.category || 'Payment Out',
    amount: num(payment.amount),
    description: `Payment Out · ${payment.customer_name || ''} · Ref ${payment.ref_id || ''}`.trim(),
    payment_method: payment.method || 'Cash',
    paid_to: payment.customer_name || '',
    notes: payment.notes || '',
    approved: admin,
    approved_by: admin ? userLabel(user) : '',
    approved_at: admin ? `${today()} ${nowTime()}` : '',
  };
}

/** The expense made for a payment. Older ones have an id of their own and are found by what they say. */
async function findExpenseOfPayment(payment) {
  const { data: linked, error } = await supabase.from('expenses').select('*').eq('id', `${PAYMENT_EXPENSE}${payment.id}`).maybeSingle();
  if (error) throw error;
  if (linked) return linked;
  const { data: older, error: olderError } = await supabase.from('expenses').select('*')
    .eq('date', payment.date).eq('description', expenseOfPayment(payment).description);
  if (olderError) throw olderError;
  const same = (older || []).filter((row) => num(row.amount) === num(payment.amount));
  return same.length === 1 ? same[0] : null;
}

function expenseIsApproved(row) {
  if (!row) return false;
  if (row.approved === false) return false;
  const s = String(row.approved ?? row.status ?? '').trim().toLowerCase();
  if (s === 'false' || s === '0' || s === 'no' || s === 'pending' || s === 'rejected') return false;
  return true;
}

function attachCustomerLedger(row, orders, invoices, payments, index) {
  const api = mapCustomer(row);
  const led = computeCustomerLedger(row, orders || [], invoices || [], payments || [], { statement: false, index });
  api.outstanding = led.outstanding;
  api.creditBalance = led.creditBalance;
  api.payable = led.payable;
  return api;
}

function missingSchemaColumn(err) {
  const msg = String((err && (err.message || err.details)) || err || '');
  const m = msg.match(/Could not find the '([^']+)' column/i) || msg.match(/column (?:\w+\.)?"?(\w+)"? does not exist/i);
  return m ? m[1] : '';
}

function dbErrorMessage(err) {
  return String((err && (err.message || err.details || err.hint || err.code)) || err || '');
}

async function dbWrite(table, row, { mode = 'insert', id: rid } = {}) {
  const payload = { ...row };
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const q = mode === 'update'
      ? supabase.from(table).update(payload).eq('id', rid).select('id')
      : supabase.from(table).insert(payload).select('id');
    const { data, error } = await q;
    if (!error) {
      if (mode === 'update' && rid && (!data || !data.length)) {
        throw new Error('Record not found — nothing was updated');
      }
      return payload;
    }
    const col = missingSchemaColumn(error);
    if (col && Object.prototype.hasOwnProperty.call(payload, col)) {
      delete payload[col];
      continue;
    }
    const msg = dbErrorMessage(error);
    if (/invalid input|malformed json|jsonb|not a valid json/i.test(msg)) {
      let converted = false;
      ['images', 'variations', 'products', 'items', 'permissions', 'status_history', 'payment_history', 'order_ids'].forEach((k) => {
        if (payload[k] != null && typeof payload[k] !== 'string') {
          payload[k] = JSON.stringify(payload[k]);
          converted = true;
        }
      });
      if (converted) continue;
    }
    throw new Error(msg || 'Could not save record');
  }
  throw new Error('Could not save record');
}

function slimProductImages(images) {
  const list = (Array.isArray(images) ? images : []).map((s) => String(s || '').trim()).filter(Boolean);
  const http = list.filter((u) => /^https?:\/\//i.test(u));
  const rest = list.filter((u) => !/^https?:\/\//i.test(u));
  const out = [...http];
  rest.forEach((u) => {
    if (JSON.stringify([...out, u]).length > 160000) return;
    out.push(u);
  });
  return out.slice(0, 8);
}

async function saveProductRow(row, { mode, id: rid, replaceMedia = false } = {}) {
  const payload = { ...row, images: slimProductImages(row.images) };
  if (replaceMedia) return dbWrite('products', payload, { mode, id: rid });
  try {
    return await dbWrite('products', payload, { mode, id: rid });
  } catch (err) {
    const msg = dbErrorMessage(err);
    if (!/images|payload|too large|timeout|bytes|statement/i.test(msg) && payload.images) {
      throw err;
    }
    const httpOnly = { ...payload, images: (payload.images || []).filter((u) => /^https?:\/\//i.test(String(u))) };
    try {
      return await dbWrite('products', httpOnly, { mode, id: rid });
    } catch (err2) {
      const core = { ...httpOnly };
      delete core.images;
      return dbWrite('products', core, { mode, id: rid });
    }
  }
}

async function dbSelect(table, cols, extraFn) {
  let selectCols = cols;
  let fn = extraFn;
  for (let attempt = 0; attempt < 16; attempt += 1) {
    let error;
    try {
      return await readAll(table, selectCols, fn);
    } catch (err) {
      error = err;
    }
    const col = missingSchemaColumn(error);
    if (col) {
      const next = String(selectCols).split(',').map((s) => s.trim()).filter((c) => c && c !== col);
      if (next.length === 0 || next.join(',') === selectCols) {
        selectCols = '*';
        fn = undefined;
        continue;
      }
      selectCols = next.join(',');
      continue;
    }
    if (selectCols !== '*') {
      selectCols = '*';
      fn = undefined;
      continue;
    }
    throw error;
  }
  return [];
}

async function dbSelectSafe(table, cols, extraFn) {
  try {
    return await dbSelect(table, cols, extraFn);
  } catch (err) {
    console.error('dbSelectSafe', table, dbErrorMessage(err));
    return [];
  }
}

function persistIncompleteWebsiteHides(rows) {
  syncWebsiteCatalogFlags(rows).catch((err) => console.error('website catalog sync', dbErrorMessage(err)));
}

/** Website rule: incomplete (no photo/desc) auto-hide. User Off stays Off — never auto-publish. */
async function syncWebsiteCatalogFlags(rows) {
  const list = rows || [];
  const hide = [];
  for (const row of list) {
    const api = mapProduct(row);
    if (!api || !api.id) continue;
    const ready = isWebsiteCatalogReady(api);
    if (!ready && row.show_on_website !== false) hide.push(row.id);
  }
  const writes = hide.slice(0, 80).map((pid) => (
    supabase.from('products').update({ show_on_website: false, show_on_top: false }).eq('id', pid)
  ));
  if (writes.length) {
    await Promise.all(writes).catch((err) => console.error('website catalog sync', dbErrorMessage(err)));
  }
  const hideSet = new Set(hide);
  for (const row of list) {
    if (hideSet.has(row.id)) {
      row.show_on_website = false;
      row.show_on_top = false;
    }
  }
  return { hidden: hide.length, published: list.filter((row) => isListedOnWebsite(mapProduct(row))).length };
}

const PRODUCT_COLS = 'id,name,category,rate,unit,description,status,product_type,designer,stock,material,size,min_quantity,sale_price,show_on_top,show_on_website,full_description,variations,track_inventory,created_at';
const CUSTOMER_COLS = 'id,name,phone,email,address,city,in_crm,stage,stage_updated_at,notify_whatsapp,notify_email,customer_code,blocked,block_reason,blocked_at,blocked_by,credit_balance,portal_password,created_at';

/** Photos of these ids, or of the same rows a full list reads. */
const photosOf = (table) => (columns, ids) => dbSelect(table, columns, ids ? (q) => q.in('id', ids) : newestFirst);

/**
 * The whole products table, shared by the staff list and the public website
 * feed. Any product write drops it (see db.js), so the time limit only matters
 * for changes made by hand in Supabase.
 */
async function getProductsRaw() {
  return cachedRead('products:raw', async () => {
    const rows = await withPhotos('products', await dbSelect('products', PRODUCT_COLS, newestFirst),
      photosOf('products'));
    await syncWebsiteCatalogFlags(rows);
    return rows;
  }, 300000);
}

/** Listed products for the website. If the database cannot answer, the last good list keeps the shop open. */
async function getPublicProducts() {
  try {
    const rows = await getProductsRaw();
    const products = rows.map(mapProduct).filter(isListedOnWebsite);
    products.sort((a, b) => Number(!!b.showOnTop) - Number(!!a.showOnTop) || String(a.name).localeCompare(String(b.name)));
    if (rows !== savedCatalogRows) {
      savedCatalogRows = rows;
      saveCacheFile('website.json', products);
    }
    return { products, live: true };
  } catch (err) {
    const products = readCacheFile('website.json');
    if (!products) throw err;
    console.error('website catalog served from the last good copy', dbErrorMessage(err));
    return { products, live: false };
  }
}
let savedCatalogRows = null;

const LEAN_ORDER_COLS = 'id,order_id,date,created_at,customer_id,customer_phone,customer_name,status,doc_type,total_amount,advance_payment,balance_amount,delivery_date,tracking_number';
const LEAN_INVOICE_COLS = 'id,customer_id,customer_phone,order_id,order_ids,total,paid,previous_balance,status,invoice_no,date';
/** Live payments table has party_phone, not customer_phone. */
const LEAN_PAYMENT_COLS = 'id,date,type,amount,customer_id,customer_name,party_phone,category,method,notes,ref_id';
/** Live expenses table has approved, not status. */
const LEAN_EXPENSE_COLS = 'id,date,amount,approved,description,category,payment_method,paid_to';
/** Live purchases table has date, not purchase_date. */
const LEAN_PURCHASE_COLS = 'id,purchase_no,date,vendor_id,vendor_name,total,paid_amount,status,actual_delivery_date,notes';

async function loadVendorPayables(vendors) {
  const [purchases, accountPaymentsEnabled] = await Promise.all([dbSelect('purchases', LEAN_PURCHASE_COLS), accountPaymentsReady()]);
  return vendors.map((row) => ({
    ...mapVendor({ ...row, outstanding_balance: computeVendorOutstanding(row, purchases, vendors) }),
    accountPaymentsEnabled,
  }));
}

function canRecordVendorPayment(user) {
  if (isAdminRole(user)) return true;
  const role = String(user.role || '').trim().toLowerCase();
  if (!['accounts', 'account', 'accountant', 'manager', 'finance'].includes(role)) return false;
  const permissions = asArray(user.permissions).map((permission) => String(permission).trim().toLowerCase());
  return !permissions.length || permissions.includes('accounts') || permissions.some((permission) => /vendor|payable/.test(permission));
}

function buildMonthlySales(orders, expenses, purchases) {
  const months = [];
  const [year, month] = today().split('-').map(Number);
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(year, month - 1 - i, 1));
    const key = d.toISOString().slice(0, 7);
    months.push({
      key,
      month: d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }),
      sales: 0,
      orders: 0,
      expenses: 0,
    });
  }
  const index = Object.fromEntries(months.map((m) => [m.key, m]));
  (orders || []).forEach((o) => {
    if (isQuotation(o) || isCancelledStatus(o.status)) return;
    const key = dateKey(o.date).slice(0, 7);
    if (!index[key]) return;
    index[key].sales += num(o.total_amount);
    index[key].orders += 1;
  });
  (expenses || []).forEach((e) => {
    if (!expenseIsApproved(e)) return;
    const key = dateKey(e.date).slice(0, 7);
    if (!index[key]) return;
    index[key].expenses += num(e.amount);
  });
  purchaseBills(purchases).forEach((p) => {
    const key = billDate(p).slice(0, 7);
    if (index[key]) index[key].expenses += num(p.total);
  });
  return months;
}

/** One row per day of the asked period, so a quiet day shows as zero. */
function buildDailySales(orders, from, to) {
  const days = [];
  for (let at = Date.parse(`${from}T00:00:00Z`); at <= Date.parse(`${to}T00:00:00Z`) && days.length < 31; at += 86400000) {
    const key = new Date(at).toISOString().slice(0, 10);
    days.push({ key, day: Number(key.slice(8)), sales: 0, orders: 0 });
  }
  const index = Object.fromEntries(days.map((d) => [d.key, d]));
  orders.forEach((o) => {
    const day = index[dateKey(o.date)];
    if (!day) return;
    day.sales += num(o.total_amount);
    day.orders += 1;
  });
  return days;
}

async function ensureWalkIn() {
  const { data } = await supabase.from('customers').select('*').eq('id', 'cust_walkin').maybeSingle();
  if (data) return mapCustomer(data);
  const row = {
    id: 'cust_walkin',
    name: 'Walk-in',
    phone: '',
    notes: 'Default POS walk-in customer',
    in_crm: false,
    notify_whatsapp: false,
    notify_email: false,
  };
  await supabase.from('customers').upsert(row);
  return mapCustomer(row);
}

/**
 * Dashboard stats/bootstrap each independently ran the same six full-table
 * reads (orders, customers, expenses, purchases, invoices, payments) with
 * zero caching, so every single dashboard page view — and the frontend's
 * own live-fallback recompute of the same numbers — paid for a fresh round
 * trip to Supabase every time. A short shared cache collapses that into one
 * read per table per TTL window, the same pattern already used for
 * products/settings/customers above.
 */
async function getDashboardRawData() {
  const [orders, related] = await Promise.all([
    cachedRead('dashboard:orders', () => dbSelectSafe('orders', LEAN_ORDER_COLS), 5000),
    cachedRead('dashboard:related', async () => {
      const [customers, expenses, purchases, invoices, payments] = await Promise.all([
        dbSelectSafe('customers', 'id,phone,name,credit_balance'),
        dbSelectSafe('expenses', LEAN_EXPENSE_COLS),
        dbSelectSafe('purchases', LEAN_PURCHASE_COLS),
        dbSelectSafe('invoices', LEAN_INVOICE_COLS),
        dbSelectSafe('payments', LEAN_PAYMENT_COLS),
      ]);
      return { customers, expenses, purchases, invoices, payments };
    }, 5000),
  ]);
  return { orders, ...related };
}

/**
 * Settings (branding/logo/stamp/signature, dashboard layouts, inventory
 * mode, POS register state, ...) are stored as one key/value table and
 * always read back as a whole. A few UI pieces (the dashboard's inventory
 * mode badge, the Inventory and Products pages) poll this every ~20s for as
 * long as they stay open, each time pulling back every key including the
 * base64 logo/stamp/signature — a steady, continuous Supabase read even
 * when nobody is actively doing anything. Keep the read, and drop it on every
 * settings write (db.js sees them all), so a user who just saved a setting
 * never sees stale data back.
 */
async function getSettingsObject() {
  return cachedRead('settings:all', async () => {
    const { data, error } = await supabase.from('settings').select('key,value')
      // Agreement letters hold signatures; only HR reads them, one at a time.
      .not('key', 'like', 'agreement%');
    if (error) throw error;
    const obj = {};
    (data || []).forEach((r) => { obj[r.key] = r.value; });
    return obj;
  }, 300000);
}

/** The company details on letters and emails to employees. */
async function companyDetails() {
  const settings = await getSettingsObject();
  const company = settings.company || {};
  return { ...company, name: String(company.name || '').trim() || 'Amazon Printing Services', logo: settings.companyLogo || company.logo || '' };
}

const imagesOf = (settings) => ({
  stamp: settings.companyStamp || settings.company?.stamp || '',
  signature: settings.companySignature || settings.company?.signature || '',
});

/** What every page may show. The stamp and signature are never part of it. */
function publicBrand(settings) {
  const { stamp, signature, ...company } = settings.company || {};
  company.logo = settings.companyLogo || company.logo || '';
  company.paymentQr = settings.companyPaymentQr || company.paymentQr || '';
  return {
    company,
    theme: settings.theme || {},
    invoice: settings.invoice || {},
    companyLogo: company.logo,
    companyPaymentQr: company.paymentQr,
  };
}

/** The stamp and signature for one document, which only the holder of its private link can open. */
async function documentImages() {
  const settings = await getSettingsObject();
  const { stamp, signature } = imagesOf(settings);
  return {
    companyStamp: settings.invoice?.showStamp === false ? '' : stamp,
    companySignature: settings.invoice?.showSignature === false ? '' : signature,
  };
}

/** Emails the customer about the new stage, when Settings asks for it. */
async function emailStageChange(order, previousStatus) {
  if (!mailConfigured()) return;
  const settings = await getSettingsObject().catch(() => null);
  // Without the settings we cannot know whether this stage may be emailed.
  if (settings) await noteStageChange(order, previousStatus, settings.notifications);
}
resumeWaiting();

/** Adds the purchase price. It leaves the server only when an admin asked (lib/costPrivacy.js). */
async function withCosts(products) {
  const costs = await loadPurchasePrices().catch((err) => { console.error('purchase prices', dbErrorMessage(err)); return {}; });
  const add = (product) => ({ ...product, costPrice: costs[product.id] ?? null });
  return Array.isArray(products) ? products.map(add) : add(products);
}

/** A blank purchase price removes it. Forms that do not send one leave it as it is, and only an admin may set it. */
async function saveProductCost(productId, body, user) {
  if (!Object.hasOwn(body, 'costPrice') || !isAdminRole(user)) return;
  const { [productId]: saved } = await loadPurchasePrices();
  const cost = body.costPrice === '' || body.costPrice == null ? null : Math.max(0, num(body.costPrice));
  if ((saved ?? null) === cost) return;
  await savePurchasePrices({ [productId]: cost }, userLabel(user));
}

/** Kept in the settings table but changed only by their own screens, so a settings page left open cannot put old copies back. */
const OWN_SCREEN_KEYS = [COSTS_KEY, LESSONS_KEY, RATES_KEY, MATERIALS_KEY, TEMPLATES_KEY, 'posRegister', 'internal_tasks', 'broadcasts', 'broadcast_sends'];

/** Settings that staff with the module may change. Everything else is for an administrator. */
const SETTINGS_BY_MODULE = { pos: ['pos'], priceTags: ['pos', 'warehouse'], inventory: ['warehouse'], products: ['warehouse'] };

async function saveSettingsObject(incoming = {}) {
  const keys = Object.keys(incoming).filter((k) => !k.startsWith('_'));
  for (const key of keys) {
    const { error } = await supabase.from('settings').upsert({
      key,
      value: incoming[key],
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;
  }
  clearCache('settings:all');
  return getSettingsObject();
}

async function allowManualInventoryStock() {
  try {
    const settings = await getSettingsObject();
    return inventoryModeIsActive(settings);
  } catch {
    return false;
  }
}

function orderFromBody(body = {}, existing = {}) {
  // These may be emptied on the form; a field that was not sent stays as it was.
  const optional = (sent, saved) => (sent != null ? sent : saved) || '';
  const products = body.products || body.items || existing.products || [];
  const total = num(
    body.totalAmount != null ? body.totalAmount : (body.total != null ? body.total : existing.total_amount),
    0
  );
  const advance = num(body.advancePayment != null ? body.advancePayment : existing.advance_payment, 0);
  return {
    id: body.id || existing.id || id('order'),
    order_id: body.orderId || body.order_id || existing.order_id || '',
    date: body.date || existing.date || today(),
    customer_id: body.customerId || existing.customer_id || '',
    customer_name: body.customerName || existing.customer_name || '',
    customer_phone: body.customerPhone || existing.customer_phone || '',
    customer_email: optional(body.customerEmail, existing.customer_email),
    customer_address: optional(body.customerAddress, existing.customer_address),
    status: body.status || existing.status || 'Order Received',
    delivery_date: optional(body.deliveryDate, existing.delivery_date),
    products: Array.isArray(products) ? products : [],
    total_amount: total,
    advance_payment: advance,
    balance_amount: body.balanceAmount != null ? num(body.balanceAmount) : Math.max(0, total - advance),
    remarks: optional(body.remarks, existing.remarks),
    // On a saved order only the Printing Lab changes who has it.
    assigned_designer: (existing.id ? existing.assigned_designer : body.assignedDesigner) || '',
    token_no: existing.token_no || '',
    doc_type: body.docType || body.doctype || existing.doc_type || 'Order',
    tracking_number: body.trackingNumber || existing.tracking_number || '',
    status_history: body.statusHistory || existing.status_history || [],
    delivery_address: optional(body.deliveryAddress, existing.delivery_address),
    quotation_id: body.quotationId || existing.quotation_id || '',
    payment_method: body.paymentMethod || existing.payment_method || '',
  };
}

function assertCustomerNotBlocked(row) {
  if (!row || String(row.id) === 'cust_walkin') return;
  if (isBlocked(row)) {
    throw new Error('Customer is blocked: ' + (row.block_reason || 'Contact Admin to unblock.'));
  }
}

/** The row saved by an earlier try of the same request, so a retry never moves stock or money twice. */
async function savedAlready(table, rowId) {
  if (!rowId) return null;
  const { data, error } = await supabase.from(table).select('*').eq('id', rowId).maybeSingle();
  if (error) throw error;
  return data;
}

async function loadCustomer(cid) {
  if (!cid) return null;
  const { data } = await supabase.from('customers').select('*').eq('id', cid).maybeSingle();
  return data || null;
}

function isStockTrackedLine(p) {
  if (!p) return false;
  if (String(p.productId || p.product_id || '').startsWith('calc_')) return false;
  return productTracksInventory(p);
}

function collectLineQtys(lines) {
  const list = [];
  (Array.isArray(lines) ? lines : []).forEach((p) => {
    if (!isStockTrackedLine(p)) return;
    const qty = num(p.quantity);
    if (!(qty > 0)) return;
    list.push({
      id: String(p.productId || p.product_id || '').trim(),
      variationId: String(p.variationId || p.variation_id || '').trim(),
      name: String(p.name || '').trim().toLowerCase(),
      qty,
    });
  });
  return list;
}

async function loadInventoryPolicy() {
  try {
    const s = await getSettingsObject();
    const inv = s.inventory && typeof s.inventory === 'object' ? s.inventory : {};
    const prod = s.products && typeof s.products === 'object' ? s.products : {};
    return {
      track: inv.trackStock != null ? !!inv.trackStock : prod.trackStock !== false,
      allowNeg: !!(inv.allowNegativeStock ?? prod.allowNegativeStock),
    };
  } catch {
    return { track: true, allowNeg: false };
  }
}

function annotateBackorders(lines, catalogRows = []) {
  const rows = Array.isArray(catalogRows) ? catalogRows : [];
  const findRow = (line) => {
    const pid = String(line.productId || line.product_id || '').trim();
    if (pid) {
      const byId = rows.find((r) => String(r.id) === pid);
      if (byId) return byId;
    }
    const name = String(line.name || '').trim().toLowerCase();
    if (!name) return null;
    return rows.find((r) => String(r.name || '').trim().toLowerCase() === name) || null;
  };
  return (Array.isArray(lines) ? lines : []).map((line) => {
    const row = String(line.productId || '').startsWith('calc_') ? null : findRow(line);
    if (!row || isServiceProduct(row) || !productTracksInventory(row)) {
      return { ...line, backorder: 0 };
    }
    const variationId = String(line.variationId || line.variation_id || '').trim();
    let have = num(row.stock);
    if (variationId && Array.isArray(row.variations)) {
      const found = row.variations.find((v) => String(v.id) === variationId);
      if (found && found.stock != null && found.stock !== '') have = num(found.stock);
    }
    const qty = num(line.quantity);
    const backorder = have <= 0 ? qty : Math.max(0, qty - have);
    return { ...line, backorder };
  });
}

/** Apply stock change: selling more (new > old) decreases on-hand. */
async function syncProductStock(oldLines, newLines, opts = {}) {
  const policy = await loadInventoryPolicy();
  if (!policy.track) return;
  const catalog = await dbSelectSafe('products', 'id,name,stock,product_type,category,track_inventory,variations');
  const rows = catalog || [];
  const findRow = (line) => {
    if (line.id) {
      const byId = rows.find((r) => String(r.id) === line.id);
      if (byId) return byId;
    }
    if (line.name) {
      return rows.find((r) => String(r.name || '').trim().toLowerCase() === line.name);
    }
    return null;
  };
  // How much leaves stock, for each product and for each of its choices.
  const needs = new Map();
  const count = (lines, sign) => collectLineQtys(lines).forEach((line) => {
    const row = findRow(line);
    if (!row) return;
    if (!needs.has(row.id)) needs.set(row.id, { row, qty: 0, choices: new Map() });
    const need = needs.get(row.id);
    need.qty += sign * line.qty;
    if (line.variationId) need.choices.set(line.variationId, (need.choices.get(line.variationId) || 0) + sign * line.qty);
  });
  count(oldLines, -1);
  count(newLines, 1);
  const moves = [];
  // Packs opened for a job leave part packs, so keep the sum clean.
  const left = (have, delta, name) => {
    const next = Number((have - delta).toFixed(4));
    if (delta > 0 && next < -0.0001 && !policy.allowNeg && !opts.allowShortage) {
      throw Object.assign(new Error(`Insufficient stock for ${name || 'item'}: available ${have}, required ${delta}`), { statusCode: 400 });
    }
    return policy.allowNeg ? next : Math.max(0, next);
  };
  for (const { row, qty, choices } of needs.values()) {
    if (!productTracksInventory(row) || isServiceProduct(row)) continue;
    const change = {};
    if (qty) change.stock = left(num(row.stock), qty, row.name);
    // Only the choices that count stock hold a quantity.
    const counted = new Set(mapProduct(row).variations.map((v) => String(v.id)));
    if ([...choices].some(([choiceId, delta]) => delta && counted.has(choiceId))) {
      change.variations = asArray(row.variations).map((v) => {
        const delta = counted.has(String(v.id)) ? choices.get(String(v.id)) : 0;
        return delta ? { ...v, stock: left(num(v.stock), delta, [row.name, v.name].filter(Boolean).join(' ')) } : v;
      });
    }
    if (Object.keys(change).length) moves.push({ row, change });
  }
  // Every item is checked before the first one moves, so a refused sale takes nothing.
  for (const { row, change } of moves) {
    const { error } = await supabase.from('products').update(change).eq('id', row.id);
    if (error) throw error;
  }
}

/** The unfinished order or purchase that still needs this product, or ''. */
async function openUseOfProduct(productId) {
  const holds = (line) => String(line.productId || line.product_id || '') === productId
    || asArray(line.costing?.materials).some((material) => String(material.productId || '') === productId);
  const orders = await readAll('orders', 'id,order_id,status,doc_type,remarks,products');
  const order = orders.find((row) => !isQuotation(row) && !isPosOrder(row) && !isDeliveredStatus(row.status)
    && !isCancelledStatus(row.status) && asArray(row.products).some(holds));
  if (order) return `order ${order.order_id || order.id}`;
  const purchases = await readAll('purchases', 'id,purchase_no,status,items');
  const purchase = purchases.find((row) => !isReceivedPurchaseStatus(row.status) && !/cancel|revers/i.test(String(row.status || ''))
    && asArray(row.items).some(holds));
  return purchase ? `purchase ${purchase.purchase_no || purchase.id}` : '';
}

/** What a product update did not send stays as it was saved. */
function withSavedProduct(body, existing) {
  const saved = mapProduct(existing);
  if (body.basePrice != null && body.rate == null) delete saved.rate;
  if (body.status != null && body.active == null) delete saved.active;
  if (existing.show_on_website != null) saved.showOnWebsite = existing.show_on_website;
  if (body.images != null) ['images', 'image', 'photo'].forEach((key) => delete saved[key]);
  return { ...saved, ...body };
}

async function persistOrderStock(row, { isPos = false, oldLines = [], deduct = false } = {}) {
  if (isPos || deduct) {
    await syncProductStock(oldLines, row.products, { allowShortage: false });
    return;
  }
  const catalog = await dbSelectSafe('products', 'id,name,stock,product_type,category,track_inventory,variations');
  row.products = annotateBackorders(row.products, catalog || []);
}

/** The items an order has taken out of stock: a counter sale at once, any other order when it is delivered. */
function stockTakenBy(order) {
  if (!order || isQuotation(order) || isCancelledStatus(order.status)) return [];
  return isPosOrder(order) || isDeliveredStatus(order.status) ? asArray(order.products) : [];
}

/** Corrects stock after an order changed from `before` to `after`. Returns a function that puts it back. */
async function moveOrderStock(before, after) {
  const taken = stockTakenBy(before);
  const needed = stockTakenBy(after);
  if (!taken.length && !needed.length) return async () => {};
  try {
    await syncProductStock(taken, needed, { allowShortage: !needed.length });
  } catch (err) {
    throw Object.assign(err, { statusCode: err.statusCode || 400 });
  }
  return () => syncProductStock(needed, taken, { allowShortage: true });
}

const fromOrder = (line) => !!String(line.sourceOrderId || line.source_order_id || line.orderId || line.order_id || '').trim();
/** Items sold on the invoice itself leave stock with it. Order items leave stock when the order is delivered. */
const invoiceStockLines = (items) => asArray(items).filter((line) => line.stockOut && !fromOrder(line));

/**
 * Marks which items of an invoice take stock. Items saved before this rule stay
 * unmarked, so changing an old invoice never moves stock it did not take.
 */
function markInvoiceStock(items, before = null, orderIds = []) {
  const lines = asArray(items);
  const sameProduct = (a, b) => String(a.productId || '') === String(b.productId || '')
    && String(a.variationId || '') === String(b.variationId || '')
    && (!!a.productId || String(a.name || '').trim().toLowerCase() === String(b.name || '').trim().toLowerCase());
  const left = asArray(before?.items).filter((line) => !fromOrder(line));
  // Without any marked order line it is not known which items came from the order.
  const unclear = !before && orderIds.length > 0 && !lines.some(fromOrder);
  return lines.map((line) => {
    const { stockOut, ...rest } = line;
    if (unclear || fromOrder(line)) return rest;
    const same = left.filter((saved) => sameProduct(saved, line));
    const saved = same.find((item) => num(item.quantity) === num(line.quantity)) || same[0];
    if (saved) left.splice(left.indexOf(saved), 1);
    return !saved || saved.stockOut ? { ...rest, stockOut: true } : rest;
  });
}

/** Moves stock for the items sold on an invoice itself. Returns a function that puts it back. */
async function moveInvoiceStock(before, after) {
  const taken = invoiceStockLines(before);
  const needed = invoiceStockLines(after);
  if (!taken.length && !needed.length) return async () => {};
  await syncProductStock(taken, needed, { allowShortage: !needed.length });
  return () => syncProductStock(needed, taken, { allowShortage: true });
}

const loadStockCatalog = async () => (await dbSelectSafe('products', 'id,name,stock,product_type,category,track_inventory,variations')) || [];

async function loadOrderStockShortages(order) {
  const catalog = await loadStockCatalog();
  const materials = jobLines(order.products).length && (await loadInventoryPolicy()).track ? jobShortages(order, catalog) : [];
  return [...orderDeliveryShortages(order, catalog), ...materials];
}

/** The order made from a quotation, or null. A cancelled one does not count, so the quotation can be used again. */
async function orderFromQuotation(quotationId) {
  if (!quotationId) return null;
  const { data, error } = await supabase.from('orders').select('*').eq('quotation_id', quotationId);
  if (error) throw error;
  return (data || []).find((row) => !isQuotation(row) && !isCancelledStatus(row.status)) || null;
}

/** A quotation with the order already made from it, if there is one. */
const mapQuotation = (row, order) => ({ ...mapOrder(row), madeOrder: order ? { id: order.id, orderId: order.order_id || '' } : null });

/**
 * Brings stock and vendor bills in line with the custom jobs on an order.
 * Call it just before the order is saved, then `finish()` after, or `undo()` if the save failed.
 */
async function settleJobs(saved, row, { deleting = false } = {}) {
  // A quotation is only an estimate: it takes no stock and owes no vendor.
  if (isQuotation(row)) return { finish: async () => '', undo: async () => {} };
  const savedProducts = saved ? asArray(saved.products) : [];
  // Cancelling already decided what comes back; deleting the cancelled order changes nothing more.
  if ((deleting && isCancelledStatus(saved.status)) || (!jobLines(savedProducts).length && !jobLines(row.products).length)) {
    return { finish: async () => '', undo: async () => {} };
  }
  const wasCancelled = !!saved && isCancelledStatus(saved.status);
  const cancelled = isCancelledStatus(row.status);
  let stockMode = 'take';
  let billMode = 'active';
  if (deleting) {
    stockMode = 'release';
    billMode = 'remove';
  } else if (cancelled) {
    const keep = wasCancelled || workStarted(saved?.status);
    stockMode = keep ? 'keep' : 'release';
    billMode = keep ? null : 'cancel';
  }
  const planBills = () => (billMode
    ? planJobBills(supabase, row, savedProducts, row.products, billMode)
    : { steps: [], notice: '' });
  // Refuses the change here, before anything moves, when a vendor was already paid.
  await planBills();
  const undo = await settleJobStock(supabase, savedProducts, row.products, {
    mode: stockMode, policy: await loadInventoryPolicy(), loadCatalog: loadStockCatalog,
  });
  return {
    undo,
    async finish() {
      let plan;
      try {
        plan = await planBills();
        await saveJobBills(supabase, dbWrite, plan);
        if (!deleting && !cancelled) await rememberMaterials(row.products);
      } catch (err) {
        console.error('job costing', dbErrorMessage(err));
        return 'The order was saved, but its vendor bill was not. Open the order and save it again.';
      }
      return plan.notice;
    },
  };
}

/** The pack price of a product: its purchase price, or the one typed in the calculator's paper list. */
async function packPrices() {
  const [prices, settings] = await Promise.all([loadPurchasePrices(), getSettingsObject()]);
  const setup = materialSetup(settings);
  return (productId) => prices[productId] || setup[productId]?.packCost || 0;
}

/** The lines as they are saved. What we paid is filled in here for staff, who never see it. */
async function jobLinesToSave(user, products, savedProducts = [], costsFrom = savedProducts) {
  const lines = prepareJobLines(products, savedProducts);
  if (isAdminRole(user) || !jobLines(lines).length) return lines;
  return fillBuyingPrices(lines, costsFrom, await packPrices());
}

/** The first job that uses a paper also fills in its pack size, so nobody types it twice. Its rate may be for that order only. */
async function rememberMaterials(products) {
  const setup = materialSetup(await getSettingsObject());
  const fresh = {};
  eachMaterial(products).forEach((m) => {
    if (m.unit !== 'own' && !setup[m.productId] && !fresh[m.productId]) {
      fresh[m.productId] = cleanMaterialSetup({ ...m, rate: 0, packCost: num(m.cost) * num(m.sheetsPerPack) });
    }
  });
  if (Object.keys(fresh).length) await saveSettingsObject({ [MATERIALS_KEY]: { ...setup, ...fresh } });
}

/** A service or market item written by hand. It is on the bill only, even when a product has the same name. */
const isTypedLine = (item) => !item.productId && item.productType === 'Service';

/** Brings `arrived` lines into stock and takes `returned` lines out. The same line in both changes nothing. */
async function movePurchaseStock(arrived, returned = []) {
  const rows = await dbSelect('products', 'id,name,stock,product_type,category,track_inventory,variations');
  const moves = new Map();
  for (const [items, sign] of [[arrived, 1], [returned, -1]]) {
    for (const item of asArray(items)) {
      if (isTypedLine(item)) continue;
      const row = findCatalogProduct(rows, item);
      if (!row || isServiceProduct(row) || !productTracksInventory(row)) continue;
      const key = `${row.id}|${item.variationId || item.variation_id || ''}`;
      moves.set(key, { row, item, qty: (moves.get(key)?.qty || 0) + num(item.quantity) * sign });
    }
  }
  for (const { row, item, qty } of moves.values()) {
    if (Math.abs(qty) < 1e-9) continue;
    const next = applyOnHandDelta(row, {
      variationId: item.variationId || item.variation_id || '',
      qty,
    });
    const patch = { stock: next.stock };
    if (Array.isArray(next.variations) && next.variations.length) patch.variations = next.variations;
    const { error } = await supabase.from('products').update(patch).eq('id', row.id);
    if (error) throw error;
    row.stock = next.stock;
    if (patch.variations) row.variations = patch.variations;
  }
}

function purchaseFromBody(b = {}, rid) {
  const items = Array.isArray(b.items) ? b.items : [];
  let total = num(b.total != null ? b.total : b.totalAmount);
  if (!(total > 0) && items.length) {
    total = items.reduce((s, it) => s + (num(it.quantity) * num(it.rate)), 0);
  }
  const autoPo = `PO-${today().replace(/-/g, '')}-${String(Date.now()).slice(-6)}`;
  return {
    id: rid || b.id || id('pur'),
    purchase_no: b.poNumber || b.purchaseNo || b.purchase_no || autoPo,
    date: dateKey(b.purchaseDate || b.date) || today(),
    vendor_id: b.vendorId || b.vendor_id || '',
    vendor_name: b.vendorName || b.vendor_name || '',
    vendor_invoice_number: b.vendorInvoiceNumber || '',
    expected_delivery_date: dateKey(b.expectedDeliveryDate) || '',
    actual_delivery_date: dateKey(b.actualDeliveryDate) || '',
    linked_order_id: b.linkedOrderId || b.linked_order_id || '',
    items,
    total,
    paid_amount: num(b.paidAmount != null ? b.paidAmount : b.paid_amount),
    status: b.status || 'Draft',
    notes: b.notes || '',
  };
}

const PURCHASE_COLS = 'id,purchase_no,date,vendor_id,vendor_name,vendor_invoice_number,expected_delivery_date,actual_delivery_date,linked_order_id,total,paid_amount,status,notes,created_at';

/** Every purchase, without the pictures: those are read with one order at a time. */
async function listPurchases() {
  const load = photosOf('purchases');
  return withPhotos('purchases', await dbSelect('purchases', PURCHASE_COLS, newestFirst),
    async (columns, ids) => (await load(columns, ids)).map((row) => ({ ...row, items: withoutPictures(row.items) })));
}

async function vendorOf(purchase) {
  if (!purchase.vendor_id) return null;
  const { data } = await supabase.from('vendors').select('id,name,phone,address').eq('id', purchase.vendor_id).maybeSingle();
  return data;
}

/** Moves stock for a purchase about to be saved. Returns how to undo that, and whether the goods arrived just now. */
async function applyPurchaseInventoryTransition(existing, row) {
  const wasIn = isReceivedPurchaseStatus(existing?.status) && purchaseHasStockApplied(existing);
  const nowReceived = isReceivedPurchaseStatus(row.status);
  const arrived = nowReceived && !isReceivedPurchaseStatus(existing?.status) && !purchaseHasStockApplied(existing);
  row.notes = withoutStockAppliedNote(row.notes);
  if (nowReceived && !row.actual_delivery_date) row.actual_delivery_date = today();
  // Screens read a delivery date as "received", so an order that is not received has none.
  if (!nowReceived) row.actual_delivery_date = '';
  if (nowReceived && (arrived || purchaseHasStockApplied(existing))) row.notes = withStockAppliedNote(row.notes);

  const before = wasIn ? existing.items : [];
  const after = arrived || (wasIn && nowReceived) ? row.items : [];
  await movePurchaseStock(after, before);
  return { arrived, undo: () => movePurchaseStock(before, after) };
}

/** What one unit of each product cost in these lines. A product on several lines gets their average. */
function unitCosts(items, catalog) {
  const bought = new Map();
  for (const item of asArray(items)) {
    const product = isTypedLine(item) ? null : findCatalogProduct(catalog, item);
    if (!product || isServiceProduct(product) || !(num(item.rate) > 0) || !(num(item.quantity) > 0)) continue;
    const { quantity, amount } = bought.get(product.id) || { quantity: 0, amount: 0 };
    bought.set(product.id, { quantity: quantity + num(item.quantity), amount: amount + num(item.quantity) * num(item.rate) });
  }
  return new Map([...bought].map(([productId, { quantity, amount }]) => [productId, Number((amount / quantity).toFixed(4))]));
}

/**
 * Goods that arrive set the purchase price of their products. The sale price is never touched.
 * Correcting an old purchase changes the price only while that purchase is where the price came from.
 */
async function rememberPurchasePrices(existing, row, arrived) {
  if (!isReceivedPurchaseStatus(row.status)) return;
  const catalog = await dbSelect('products', 'id,name,product_type,category');
  const costs = await loadPurchasePrices();
  const before = arrived ? new Map() : unitCosts(existing?.items, catalog);
  const changed = [...unitCosts(row.items, catalog)].filter(([productId, cost]) => {
    const saved = costs[productId];
    return cost !== saved && (arrived || saved == null || saved === before.get(productId));
  });
  if (changed.length) await savePurchasePrices(Object.fromEntries(changed), row.purchase_no || 'purchase');
}

/** Purchase prices from goods already received, newest first, for products that have none. Returns how many were filled. */
async function fillMissingPurchasePrices() {
  const [catalog, purchases, costs] = await Promise.all([
    dbSelect('products', 'id,name,product_type,category'),
    dbSelect('purchases', 'id,date,created_at,status,items'),
    loadPurchasePrices(),
  ]);
  const found = {};
  const newest = (row) => `${dateKey(row.date)} ${row.created_at || ''}`;
  const received = purchases.filter((row) => isReceivedPurchaseStatus(row.status)).sort((a, b) => newest(b).localeCompare(newest(a)));
  for (const purchase of received) {
    for (const [productId, cost] of unitCosts(purchase.items, catalog)) {
      if (!(costs[productId] > 0)) found[productId] ??= cost;
    }
  }
  const count = Object.keys(found).length;
  if (count) await savePurchasePrices(found, 'purchases');
  return count;
}

/** Saves a purchase with its stock. Stock goes back if the purchase could not be saved. */
async function savePurchase(existing, row, user) {
  const { arrived, undo } = await applyPurchaseInventoryTransition(existing, row);
  try {
    if (existing) await dbWrite('purchases', row, { mode: 'update', id: existing.id });
    else await dbWrite('purchases', row, { mode: 'insert' });
  } catch (err) {
    await undo();
    throw err;
  }
  await rememberPurchasePrices(existing, row, arrived)
    .catch((err) => console.error('purchase prices', dbErrorMessage(err)));
  return arrived ? markLinkedOrderReady({ id: existing?.id, ...row }, user) : false;
}

/** True when everything the order sells is here: nothing left to print, and nothing left to arrive. */
async function orderGoodsArrived(order, purchase) {
  const lines = asArray(order.products);
  if (!lines.length || jobLines(lines).length) return false;
  const ref = [order.order_id, order.id].map(String);
  const linked = await dbSelect('purchases', 'id,linked_order_id,status');
  const waiting = linked.some((other) => other.id !== purchase.id && ref.includes(String(other.linked_order_id))
    && !isReceivedPurchaseStatus(other.status) && !/cancel|revers/i.test(String(other.status || '')));
  if (waiting) return false;
  const catalog = await dbSelect('products', 'id,name,stock,product_type,category,track_inventory,variations');
  if (orderDeliveryShortages(order, catalog).length) return false;
  const bought = new Set(asArray(purchase.items).map((item) => findCatalogProduct(catalog, item)?.id).filter(Boolean));
  return lines.every((line) => {
    const product = findCatalogProduct(catalog, line);
    return product && !isServiceProduct(product) && (productTracksInventory(product) || bought.has(product.id));
  });
}

async function markLinkedOrderReady(purchase, user) {
  if (!purchase.linked_order_id) return false;
  const order = await loadOrderByRef(purchase.linked_order_id);
  if (!order || isCancelledStatus(order.status) || isDeliveredStatus(order.status)) return false;
  if (/^ready(\s+for\s+delivery)?$/i.test(String(order.status || '').trim())) return true;
  if (!(await orderGoodsArrived(order, purchase))) return false;
  const hist = Array.isArray(order.status_history) ? [...order.status_history] : [];
  hist.push(buildHistoryEntry({
    status: 'Ready for Delivery',
    at: `${today()} ${nowTime()}`,
    note: `PO ${purchase.purchase_no || purchase.id} received — eligible for delivery`,
    previousStatus: order.status,
    by: userLabel(user),
    process: 'purchase-received',
  }));
  const { error } = await supabase.from('orders').update({ status: 'Ready for Delivery', status_history: hist }).eq('id', order.id);
  if (error) return false;
  await emailStageChange({ ...order, status: 'Ready for Delivery' }, order.status);
  return true;
}

async function withInvoiceMeta(apiOrder) {
  if (!apiOrder) return apiOrder;
  const invoices = await readAll('invoices', 'id,order_id,order_ids,invoice_no,share_token,status');
  const keys = [apiOrder.orderId, apiOrder.id].filter(Boolean).map(String);
  const inv = (invoices || []).find((row) => {
    if (isCancelledStatus(row.status)) return false;
    const ids = collectOrderIds({}, row);
    return keys.some((k) => ids.includes(k) || String(row.order_id) === k);
  });
  if (inv) {
    apiOrder.invoiceId = inv.id || '';
    apiOrder.invoiceNumber = inv.invoice_no || '';
    apiOrder.shareToken = inv.share_token || '';
  } else {
    apiOrder.invoiceId = '';
    apiOrder.invoiceNumber = '';
    apiOrder.shareToken = '';
  }
  return apiOrder;
}

async function markOrdersEligibleForDelivery(invoice, user) {
  if (!invoice) return;
  const ids = collectOrderIds({}, invoice);
  for (const key of ids) {
    if (!key) continue;
    const order = await loadOrderByRef(key);
    if (!order || isCancelledStatus(order.status)) continue;
    const hist = Array.isArray(order.status_history) ? [...order.status_history] : [];
    const already = hist.some((h) => String(h.note || '') === INVOICE_ELIGIBLE_NOTE);
    if (already) continue;
    hist.push(buildHistoryEntry({
      status: order.status,
      at: `${today()} ${nowTime()}`,
      note: INVOICE_ELIGIBLE_NOTE,
      previousStatus: order.status,
      by: userLabel(user),
      process: 'invoice',
    }));
    await supabase.from('orders').update({ status_history: hist }).eq('id', order.id);
  }
}

async function confirmManualDelivery(order, user) {
  if (!order) throw Object.assign(new Error('Order not found'), { statusCode: 404 });
  if (isPosOrder(order)) {
    return order;
  }
  const holder = await findInvoiceHoldingOrder(order);
  const shortages = await loadOrderStockShortages(order);
  const gate = canDeliverOrder({
    hasInvoice: !!holder,
    status: order.status,
    docType: order.doc_type,
    remarks: order.remarks,
    shortages,
  });
  if (!gate.ok) {
    throw Object.assign(new Error(gate.message || INVOICE_REQUIRED_MESSAGE), { statusCode: 400 });
  }
  if (gate.already) return order;
  const jobs = await settleJobs(order, order);
  try {
    await persistOrderStock(order, { isPos: false, deduct: true });
  } catch (err) {
    await jobs.undo();
    throw Object.assign(new Error(err.message || STOCK_REQUIRED_MESSAGE), { statusCode: 400 });
  }
  const hist = Array.isArray(order.status_history) ? [...order.status_history] : [];
  const at = `${today()} ${nowTime()}`;
  hist.push(buildHistoryEntry({
    status: 'Delivered',
    at,
    note: MANUAL_DELIVER_NOTE,
    previousStatus: order.status,
    by: userLabel(user),
    process: 'manual-delivery',
  }));
  hist.push(buildHistoryEntry({
    status: 'Closed',
    at,
    note: 'Closed after delivery',
    previousStatus: 'Delivered',
    by: userLabel(user),
    process: 'manual-delivery',
  }));
  const { error: deliverError } = await supabase.from('orders').update({
    status: 'Delivered',
    status_history: hist,
    ...(jobLines(order.products).length ? { products: order.products } : {}),
  }).eq('id', order.id);
  if (deliverError) await jobs.undo();
  else await jobs.finish();
  if (!deliverError) await emailStageChange({ ...order, status: 'Delivered' }, order.status);
  const { data } = await supabase.from('orders').select('*').eq('id', order.id).maybeSingle();
  return data || { ...order, status: 'Delivered', status_history: hist };
}

async function restoreIncorrectDeliveries(user) {
  const fs = require('fs');
  const path = require('path');
  const [orders, invoices] = await Promise.all([readAll('orders'), readAll('invoices', 'id,order_id,order_ids')]);
  const backup = [];
  for (const order of (orders || [])) {
    if (!isDeliveredStatus(order.status) && !/^delivered$/i.test(String(order.status))) continue;
    const keys = [order.order_id, order.id].filter(Boolean).map(String);
    const hasInvoice = (invoices || []).some((inv) => {
      const ids = collectOrderIds({}, inv).map(String);
      return keys.some((k) => ids.includes(k) || String(inv.order_id) === k);
    });
    const decision = classifyIncorrectDelivery(order, { hasInvoice });
    backup.push({
      id: order.id,
      orderId: order.order_id,
      status: order.status,
      remarks: order.remarks || '',
      status_history: order.status_history,
      hasInvoice,
      decision,
    });
  }
  try {
    const dir = path.join(__dirname, '../../../.restore-backups');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `orders-delivery-${Date.now()}.json`), JSON.stringify({
      at: new Date().toISOString(),
      by: userLabel(user) || 'system',
      backup,
    }));
  } catch (err) {
    console.error('restore backup write failed', err.message);
  }

  const restored = [];
  const flagged = [];
  const skipped = [];
  for (const snapshot of backup) {
    const order = (orders || []).find((o) => o.id === snapshot.id);
    const decision = snapshot.decision;
    if (!order || decision.action === 'skip' || decision.action === 'keep') {
      skipped.push({ id: snapshot.id, orderId: snapshot.orderId, reason: decision.reason });
      continue;
    }
    const hist = Array.isArray(order.status_history) ? [...order.status_history] : [];
    const at = `${today()} ${nowTime()}`;
    if (decision.action === 'restore' || decision.action === 'reopen-ready') {
      const nextStatus = decision.restoreTo || 'Ready';
      hist.push(buildHistoryEntry({
        status: nextStatus,
        at,
        note: decision.action === 'reopen-ready' ? REOPEN_NOTE : RESTORE_NOTE,
        previousStatus: order.status,
        by: userLabel(user) || 'system',
        process: 'restore-auto-delivery',
      }));
      await supabase.from('orders').update({
        status: nextStatus,
        status_history: hist,
      }).eq('id', order.id);
      restored.push({
        id: order.id,
        orderId: order.order_id,
        from: order.status,
        to: nextStatus,
        reason: decision.reason,
        invoiceRequired: !!decision.invoiceRequired,
      });
      continue;
    }
    if (decision.action === 'flag') {
      const remarks = appendAdminReviewRemark(order.remarks, decision.reason);
      hist.push(buildHistoryEntry({
        status: order.status,
        at,
        note: `${decision.reason === 'genuine-no-invoice' ? 'Genuine delivery preserved' : 'ADMIN REVIEW'}: ${decision.reason}`,
        previousStatus: order.status,
        by: userLabel(user) || 'system',
        process: 'restore-auto-delivery',
      }));
      await supabase.from('orders').update({ remarks, status_history: hist }).eq('id', order.id);
      flagged.push({
        id: order.id,
        orderId: order.order_id,
        status: order.status,
        reason: decision.reason,
        previousStatus: decision.previousStatus || '',
        kept: true,
      });
    }
  }
  return { backupCount: backup.length, restored, flagged, skipped: skipped.length };
}

async function findOpenInvoiceForCustomer(order) {
  const cid = String(order.customer_id || '');
  const phone = String(order.customer_phone || '').replace(/\D/g, '').slice(-10);
  if (!cid && !phone) return null;
  const invoices = await readAll('invoices');
  const open = (invoices || []).filter((inv) => {
    if (!(invoiceRemaining(inv) > 0.009)) return false;
    if (cid && String(inv.customer_id || '') === cid) return true;
    const p = String(inv.customer_phone || '').replace(/\D/g, '').slice(-10);
    return !!(phone && p && phone === p);
  });
  if (!open.length) return null;
  open.sort((a, b) => String(a.date || a.created_at || '').localeCompare(String(b.date || b.created_at || '')));
  return open[0];
}

async function findOrCreateInvoiceForOrder(order) {
  if (isCancelledStatus(order?.status)) {
    throw Object.assign(new Error(CANCELLED_ORDER_INVOICE_MESSAGE), { statusCode: 400 });
  }
  const holder = await findInvoiceHoldingOrder(order);
  if (holder) return holder;
  const open = await findOpenInvoiceForCustomer(order);
  if (open) return addOrderOntoInvoice(open, order);
  const invoices = await readAll('invoices');
  const keys = [order.order_id, order.id].filter(Boolean).map(String);
  const existing = (invoices || []).find((row) => {
    if (isCancelledStatus(row.status)) return false;
    const ids = collectOrderIds({}, row);
    return keys.some((k) => ids.includes(k) || String(row.order_id) === k);
  });
  if (existing) return existing;
  const total = num(order.total_amount);
  const row = {
    id: id('inv'),
    invoice_no: await nextInvoiceNumber(),
    date: order.date || today(),
    due_date: '',
    order_id: order.order_id || order.id,
    order_ids: [order.order_id || order.id].filter(Boolean),
    customer_id: order.customer_id || '',
    customer_name: order.customer_name || '',
    customer_phone: order.customer_phone || '',
    customer_email: order.customer_email || '',
    customer_address: order.customer_address || '',
    items: orderLinesForInvoice(order),
    subtotal: total,
    tax_rate: 0,
    tax: 0,
    discount: 0,
    previous_balance: 0,
    total,
    paid: 0,
    status: invoiceStatusFromPaid(total, 0),
    notes: '',
    share_token: newShareToken(),
    payment_history: [],
  };
  const { error } = await supabase.from('invoices').insert(row);
  if (error) throw error;
  const withPayments = await settleInvoice(await attachOrderPayments(row, order));
  await syncLinkedOrderBalances(withPayments);
  await markOrdersEligibleForDelivery(withPayments);
  return withPayments;
}

async function ensureOrderInvoice(order) {
  const invoice = await findOrCreateInvoiceForOrder(order);
  if (order.customer_id) {
    const cust = await loadCustomer(order.customer_id);
    if (cust && num(cust.credit_balance) > 0.009) {
      await applyExistingCreditToInvoices(cust);
      const { data: refreshed } = await supabase.from('invoices').select('*').eq('id', invoice.id).maybeSingle();
      return refreshed || invoice;
    }
  }
  await markOrdersEligibleForDelivery(invoice);
  return invoice;
}

async function findInvoiceForCustomerRef(customer, ref) {
  const raw = String(ref || '').trim();
  if (!raw) return null;
  const tryOne = async (col, val) => {
    const { data } = await supabase.from('invoices').select('*').eq(col, val).maybeSingle();
    return data || null;
  };
  if (/^inv/i.test(raw) || raw.startsWith('invoice_')) {
    return (await tryOne('invoice_no', raw)) || (await tryOne('id', raw));
  }
  if (/^ord/i.test(raw) || raw.startsWith('order_')) {
    const { data: byOrder } = await supabase.from('invoices').select('*').eq('order_id', raw);
    const match = (byOrder || []).find((inv) => String(inv.customer_id) === String(customer.id)) || (byOrder || [])[0];
    if (match) return match;
    return (await tryOne('order_id', raw));
  }
  return (await tryOne('invoice_no', raw)) || (await tryOne('id', raw));
}

async function listOpenInvoicesForCustomer(customerId) {
  const { data } = await supabase.from('invoices').select('*').eq('customer_id', customerId);
  return (data || [])
    .filter((inv) => invoiceRemaining(inv) > 0.009)
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
}

async function applyExistingCreditToInvoices(customer) {
  const before = num(customer.credit_balance);
  let credit = before;
  if (!(credit > 0.009)) return { applied: 0, creditAfter: credit, invoices: [] };
  const open = await listOpenInvoicesForCustomer(customer.id);
  if (!open.length) return { applied: 0, creditAfter: credit, invoices: [] };
  const touched = [];
  for (const inv of open) {
    if (!(credit > 0.009)) break;
    const use = Math.min(credit, invoiceRemaining(inv));
    const saved = await saveInvoiceMoney(inv, {
      paid: num(inv.paid) + use,
      creditDelta: -use,
      history: [...historyOf(inv), {
        id: id('pay'),
        date: today(),
        amount: use,
        applied: use,
        extra: 0,
        method: 'Advance',
        notes: 'Allocated from customer credit / portal payment',
        locked: true,
      }],
    });
    await syncLinkedOrderBalances(saved, inv);
    credit = Math.max(0, credit - use);
    touched.push({ invoiceId: inv.id, invoiceNo: inv.invoice_no, allocated: use });
  }
  const { data: creditPays } = await supabase.from('payments')
    .select('*')
    .eq('customer_id', customer.id)
    .eq('category', 'Customer Credit');
  let leftover = credit;
  for (const pay of (creditPays || []).sort((a, b) => String(b.date).localeCompare(String(a.date)))) {
    const have = num(pay.balance_due != null ? pay.balance_due : pay.amount);
    if (!(have > 0.009)) continue;
    const keep = Math.min(have, leftover);
    leftover = Math.max(0, leftover - keep);
    await supabase.from('payments').update({
      balance_due: keep,
      notes: keep > 0.009
        ? (pay.notes || 'Unallocated customer payment')
        : `${pay.notes || 'Customer payment'} · applied to invoice`,
      category: keep > 0.009 ? pay.category : 'Invoice Payment',
      ref_id: keep > 0.009 ? pay.ref_id : (touched[0]?.invoiceNo || pay.ref_id),
    }).eq('id', pay.id);
  }
  return { applied: before - credit, creditAfter: credit, invoices: touched };
}

function orderLinesForInvoice(order) {
  const products = Array.isArray(order.products) ? order.products : asArray(order.products);
  const oid = order.order_id || order.id;
  return products.map((p) => ({
    productId: p.productId || p.product_id || '',
    name: p.name || '',
    quantity: num(p.quantity) || 1,
    rate: num(p.rate),
    size: p.size || '',
    material: p.material || '',
    description: p.description || p.notes || '',
    notes: p.description || p.notes || '',
    productType: p.productType || p.product_type || 'Product',
    sourceOrderId: oid,
  }));
}

async function findInvoiceHoldingOrder(order, exceptId = '') {
  const keys = [order.order_id, order.id].filter(Boolean).map(String);
  const invoices = await readAll('invoices');
  return (invoices || []).find((inv) => {
    if (exceptId && String(inv.id) === String(exceptId)) return false;
    if (isCancelledStatus(inv.status)) return false;
    const ids = collectOrderIds({}, inv).map(String);
    return keys.some((k) => ids.includes(k) || String(inv.order_id) === k);
  }) || null;
}

const CANCELLED_ORDER_INVOICE_MESSAGE = 'Cancelled orders cannot be invoiced.';

async function assertOrdersNotCancelled(orderIds) {
  const ids = uniqueStrings(orderIds || []);
  for (const key of ids) {
    if (!key) continue;
    const order = await loadOrderByRef(key);
    if (order && isCancelledStatus(order.status)) {
      throw Object.assign(new Error(CANCELLED_ORDER_INVOICE_MESSAGE), { statusCode: 400 });
    }
  }
}

function repriceInvoice(invoice, items) {
  const sum = (lines) => lines.reduce((amount, item) => amount + num(item.quantity) * num(item.rate), 0);
  const round = (amount) => Number(amount.toFixed(2));
  const difference = sum(items) - sum(asArray(invoice.items));
  const subtotal = round(Math.max(0, num(invoice.subtotal) + difference));
  const tax = round(num(invoice.tax) + difference * num(invoice.tax_rate) / 100);
  const total = round(Math.max(0, num(invoice.total) + difference + tax - num(invoice.tax)));
  return { items, subtotal, tax, total, status: invoiceStatusFromPaid(total + num(invoice.previous_balance), num(invoice.paid)) };
}

function splitInvoiceOrderItems(invoice, order) {
  const items = asArray(invoice.items);
  const keys = new Set([order.id, order.order_id].filter(Boolean).map(String));
  const source = (item) => String(item.sourceOrderId || item.source_order_id || item.orderId || item.order_id || '');
  if (items.some((item) => keys.has(source(item)))) return items.filter((item) => !keys.has(source(item)));
  const signature = (line) => JSON.stringify([
    String(line.name || '').trim().toLowerCase(), num(line.quantity), num(line.rate),
  ]);
  const expected = asArray(order.products).map(signature);
  const matching = items.filter((item) => !source(item) && expected.includes(signature(item)));
  if (JSON.stringify(matching.map(signature).sort()) !== JSON.stringify(expected.sort())) {
    throw Object.assign(new Error('The linked invoice items could not be matched to this order.'), { statusCode: 409 });
  }
  return items.filter((item) => !matching.includes(item));
}

async function syncInvoiceAfterOrderCancelled(order) {
  const holder = await findInvoiceHoldingOrder(order);
  if (!holder) return { action: 'none', message: '', onInvoice: 0, credited: 0 };
  const orderIds = remainingOrderIds(holder, order);
  if (!orderIds.length && !invoiceStockLines(holder.items).length) {
    const cancelled = await updateLinkedInvoice(holder, { status: 'Cancelled' });
    let credited;
    try {
      credited = await creditCancelledInvoice(cancelled, order);
    } catch (err) {
      await updateLinkedInvoice(cancelled, { status: holder.status });
      throw err;
    }
    return { action: 'cancelled-invoice', invoiceNo: holder.invoice_no, onInvoice: credited, credited, message: 'Invoice ' + holder.invoice_no + ' was cancelled.' };
  }
  const linked = [...new Map((await Promise.all(collectOrderIds({}, holder).map(loadOrderByRef))).filter(Boolean)
    .map((item) => [String(item.id), item])).values()];
  const onInvoice = allocatePaidToOrders(holder, linked)[linked.findIndex((item) => String(item.id) === String(order.id))] || 0;

  const shorter = await updateLinkedInvoice(holder, {
    ...repriceInvoice(holder, splitInvoiceOrderItems(holder, order)),
    order_ids: orderIds,
    order_id: orderIds[0] || '',
  });
  // Money above the smaller bill goes to the customer's credit; the rest still pays the other items.
  const invoice = await settleInvoice(shorter);
  await syncLinkedOrderBalances(invoice, holder);
  return {
    action: 'removed-from-invoice',
    invoiceNo: holder.invoice_no,
    onInvoice,
    credited: Math.max(0, num(shorter.paid) - num(invoice.paid)),
    message: 'Cancelled order items were removed from invoice ' + holder.invoice_no + '.',
  };
}

/** Puts what the customer paid on a cancelled order into their credit, and says so. */
async function settleCancelledOrder(order, invoiceSync) {
  const paid = num(order.advance_payment);
  const saved = await creditCancelledOrder(order, invoiceSync.onInvoice);
  const credited = Number((num(invoiceSync.credited) + saved.credited).toFixed(2));
  const notes = [invoiceSync.message];
  if (credited > 0.009) {
    notes.push(`Rs ${credited} that the customer paid is now in their credit. Use it on the next order, or give it back in Payments, under Customers with credit.`);
  } else if (invoiceSync.onInvoice > 0.009) {
    notes.push('What was paid stays on that invoice for the other items.');
  } else if (paid > 0.009 && (!order.customer_id || order.customer_id === 'cust_walkin')) {
    notes.push(`Rs ${paid} was paid on this walk-in sale. If you gave it back, add it as Money Out in Payments.`);
  }
  return { order: saved.order, invoiceSync: { ...invoiceSync, credited, message: notes.filter(Boolean).join(' ') } };
}

/** What a cancelled order owes once it is opened again. Money that stayed on another bill is not counted twice. */
async function moneyWhenReopened(order, total) {
  const keys = [order.order_id, order.id].filter(Boolean).map(String);
  const usedElsewhere = (await readAll('invoices', 'id,status,payment_history'))
    .filter((invoice) => !isCancelledStatus(invoice.status))
    .flatMap((invoice) => asArray(invoice.payment_history))
    .filter((entry) => !entry.moved && keys.includes(String(entry.orderId || '')))
    .reduce((sum, entry) => sum + num(entry.applied != null ? entry.applied : entry.amount), 0);
  const paid = Math.max(0, num(order.advance_payment) - usedElsewhere);
  return { advance_payment: paid, balance_amount: Math.max(0, num(total) - paid) };
}

/** An order was opened again: its payment comes back from the customer's credit, as far as that is unspent. */
async function bringBackPayment(orderId) {
  const { data, error } = await supabase.from('orders').select('*').eq('id', orderId).single();
  if (error) throw error;
  return settleOrder(data);
}

/**
 * Items of an order that were changed on its invoice, carried back to the order,
 * so both always show the same items and prices. Saves nothing.
 */
function ordersAfterInvoiceEdit(orders, items, linesBefore, isNew = () => false) {
  const lineKey = (line) => JSON.stringify([
    String(line.productId || line.product_id || ''), String(line.name || '').trim(), num(line.quantity), num(line.rate),
  ]);
  const amountOf = (lines) => lines.reduce((sum, line) => sum + num(line.quantity) * num(line.rate), 0);
  const changes = [];
  for (const order of orders) {
    const keys = [order.order_id, order.id].filter(Boolean).map(String);
    const mine = (lines) => asArray(lines).filter((line) => keys.includes(String(line.sourceOrderId || '')));
    const before = mine(linesBefore(order));
    const after = mine(items);
    // Older invoices do not say which order a line came from.
    if (isCancelledStatus(order.status) || !before.length) continue;
    if (JSON.stringify(before.map(lineKey)) === JSON.stringify(after.map(lineKey))) continue;
    // A request that names the order but does not mark its lines cannot be compared.
    if (!after.length && isNew(order)) continue;
    const label = order.order_id || order.id;
    if (!after.length) {
      throw Object.assign(new Error(`Every item of order ${label} was removed. Take the order off the invoice instead.`), { statusCode: 409 });
    }
    const left = [...asArray(order.products)];
    const take = (test) => {
      const index = left.findIndex(test);
      return index < 0 ? null : left.splice(index, 1)[0];
    };
    const productOf = (line) => String(line.productId || line.product_id || '');
    const nameOf = (line) => String(line.name || '').trim();
    const sameItem = (line) => (saved) => productOf(saved) === productOf(line) && nameOf(saved) === nameOf(line);
    // Another size of the same product has another name.
    const sameProduct = (line) => (saved) => !!productOf(line) && productOf(saved) === productOf(line);
    const found = after.map((line) => take((saved) => sameItem(line)(saved) && num(saved.quantity) === num(line.quantity) && num(saved.rate) === num(line.rate)));
    const products = after.map((line, index) => {
      const saved = found[index] || take(sameItem(line)) || take(sameProduct(line));
      if (!saved) {
        const { sourceOrderId, ...added } = line;
        return added;
      }
      if (jobLines([saved]).length && (num(saved.quantity) !== num(line.quantity) || Math.abs(num(saved.rate) - num(line.rate)) > 0.009)) {
        throw Object.assign(new Error(`"${saved.name}" is a print job. Change its quantity or price on order ${label}; the invoice follows.`), { statusCode: 409 });
      }
      if (jobLines([saved]).length) return saved;
      const { variationId = '', variationName = '', options = [] } = line;
      return {
        ...saved,
        ...(nameOf(saved) === nameOf(line) ? {} : { name: line.name, variationId, variationName, options }),
        quantity: num(line.quantity),
        rate: num(line.rate),
      };
    });
    const removedJob = jobLines(left)[0];
    if (removedJob) {
      throw Object.assign(new Error(`"${removedJob.name}" is a print job. Remove it on order ${label}; the invoice follows.`), { statusCode: 409 });
    }
    const total = Number(Math.max(0, num(order.total_amount) + amountOf(products) - amountOf(asArray(order.products))).toFixed(2));
    changes.push({ order, next: { ...order, products, total_amount: total } });
  }
  return changes;
}

/** Saves what ordersAfterInvoiceEdit found, together with the stock of delivered orders. */
async function saveOrdersAfterInvoiceEdit(changes) {
  const undo = [];
  const undoAll = async () => { for (const step of undo.reverse()) await step(); };
  try {
    for (const { order, next } of changes) {
      undo.push(await moveOrderStock(order, next));
      const { error } = await supabase.from('orders').update({ products: next.products, total_amount: next.total_amount }).eq('id', order.id);
      if (error) throw error;
      undo.push(() => supabase.from('orders').update({ products: order.products, total_amount: order.total_amount }).eq('id', order.id));
    }
  } catch (err) {
    await undoAll();
    throw err;
  }
  return undoAll;
}

async function assertOrderCanBeDelivered(order) {
  if (isPosOrder(order)) return true;
  if (!(await findInvoiceHoldingOrder(order))) {
    throw Object.assign(new Error(INVOICE_REQUIRED_MESSAGE), { statusCode: 400 });
  }
  const shortages = await loadOrderStockShortages(order);
  const gate = canDeliverOrder({
    hasInvoice: true,
    status: order.status,
    docType: order.doc_type,
    remarks: order.remarks,
    shortages,
  });
  if (!gate.ok) {
    throw Object.assign(new Error(gate.message || STOCK_REQUIRED_MESSAGE), { statusCode: 400 });
  }
  return true;
}

async function addOrderOntoInvoice(invoice, order) {
  if (isCancelledStatus(order?.status)) {
    throw Object.assign(new Error(CANCELLED_ORDER_INVOICE_MESSAGE), { statusCode: 400 });
  }
  const oid = order.order_id || order.id;
  const existingIds = collectOrderIds({}, invoice).map(String);
  if (existingIds.includes(String(oid)) || existingIds.includes(String(order.id))) {
    return invoice;
  }
  const items = [...asArray(invoice.items), ...orderLinesForInvoice(order)];
  const addTotal = num(order.total_amount);
  const nextSub = num(invoice.subtotal) + addTotal;
  const nextTotal = num(invoice.total != null ? invoice.total : invoice.total_amount) + addTotal;
  const nextIds = uniqueStrings([...existingIds, oid]);
  const extended = await updateLinkedInvoice(invoice, {
    items,
    subtotal: nextSub,
    total: nextTotal,
    order_id: nextIds[0] || invoice.order_id,
    order_ids: nextIds,
    customer_id: invoice.customer_id || order.customer_id,
    customer_name: invoice.customer_name || order.customer_name,
    customer_phone: invoice.customer_phone || order.customer_phone,
    status: invoiceStatusFromPaid(nextTotal + num(invoice.previous_balance), num(invoice.paid)),
  });
  const finalInv = await settleInvoice(await attachOrderPayments(extended, order));
  await syncLinkedOrderBalances(finalInv, invoice);
  await markOrdersEligibleForDelivery(finalInv);
  return finalInv;
}

async function combineOpenInvoices(ids) {
  const rows = [];
  for (const raw of ids) {
    const { data } = await supabase.from('invoices').select('*').eq('id', raw).maybeSingle();
    if (data) rows.push(data);
  }
  if (rows.length < 2) throw new Error('Select at least two open invoices');
  const cid = String(rows[0].customer_id || '');
  const phone = String(rows[0].customer_phone || '').replace(/\D/g, '').slice(-10);
  const sameCustomer = rows.every((r) => {
    if (cid && String(r.customer_id || '') === cid) return true;
    const p = String(r.customer_phone || '').replace(/\D/g, '').slice(-10);
    return !!(phone && p && phone === p);
  });
  if (!sameCustomer) {
    throw new Error('Only invoices of the same customer can be combined');
  }
  const open = rows.filter((r) => invoiceRemaining(r) > 0.009);
  if (open.length < 2) throw new Error('Select open (unpaid / partial) invoices only');
  const target = open.slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))[0];
  const sources = open.filter((r) => r.id !== target.id);
  const allIds = uniqueStrings(open.flatMap((r) => collectOrderIds({}, r)));
  const allItems = open.flatMap((r) => asArray(r.items));
  const total = open.reduce((s, r) => s + num(r.total != null ? r.total : r.total_amount), 0);
  const subtotal = open.reduce((s, r) => s + num(r.subtotal != null ? r.subtotal : r.total), 0);
  const paid = open.reduce((s, r) => s + num(r.paid), 0);
  const history = open.flatMap((r) => (Array.isArray(r.payment_history) ? r.payment_history : []));
  const prev = num(target.previous_balance);
  const sum = (key) => open.reduce((total, row) => total + num(row[key]), 0);
  const { error: combineError } = await supabase.from('invoices').update({
    items: allItems,
    order_ids: allIds,
    order_id: allIds[0] || target.order_id,
    subtotal,
    tax: sum('tax'),
    discount: sum('discount'),
    total,
    paid,
    previous_balance: prev,
    payment_history: history,
    status: invoiceStatusFromPaid(total + prev, paid),
    notes: `${target.notes || ''}${sources.length ? ` | Combined ${sources.map((s) => s.invoice_no).join(', ')}` : ''}`.trim(),
  }).eq('id', target.id);
  // The other invoices are removed only once everything is on the first one.
  if (combineError) throw combineError;
  for (const src of sources) {
    await supabase.from('invoices').delete().eq('id', src.id);
  }
  const { data } = await supabase.from('invoices').select('*').eq('id', target.id).maybeSingle();
  await syncLinkedOrderBalances(data);
  await markOrdersEligibleForDelivery(data);
  return data;
}

async function applyCustomerReceipt(customer, body = {}, user) {
  const amount = num(body.amount);
  if (!(amount > 0)) throw new Error('Enter a valid payment amount');
  const ref = body.invoiceId || body.invoice_id || body.linkedInvoiceId
    || body.linkedOrderId || body.orderId || body.order_id || body.reference || '';
  const target = await findInvoiceForCustomerRef(customer, ref);
  if (target && String(target.customer_id || '') !== String(customer.id)) {
    throw Object.assign(new Error('The referenced invoice belongs to a different customer or has no customer assigned'), { statusCode: 400 });
  }
  if (ref && !target) {
    const order = await loadOrderByRef(ref);
    if (order && !isQuotation(order) && !isCancelledStatus(order.status) && String(order.customer_id || '') === String(customer.id)) {
      const holder = await findInvoiceHoldingOrder(order);
      if (holder) return applyCustomerReceipt(customer, { ...body, invoiceId: holder.id, orderId: order.order_id }, user);
      const saved = await recordOrderPayment(order, body, user);
      return {
        customer: mapCustomer(await loadCustomer(customer.id)),
        payment: mapPayment(saved.payment),
        invoice: null,
        applied: saved.applied,
        extra: saved.extra,
        allocations: [{ orderId: order.order_id, invoiceNo: order.order_id, allocated: saved.applied }],
      };
    }
  }
  const queue = [];
  if (target && invoiceRemaining(target) > 0.009) queue.push(target);
  else {
    const open = await listOpenInvoicesForCustomer(customer.id);
    queue.push(...open);
  }
  let left = amount;
  const applied = [];
  for (const inv of queue) {
    if (left <= 0.009) break;
    const due = invoiceRemaining(inv);
    const use = Math.min(left, due);
    if (!(use > 0)) continue;
    const result = await recordInvoicePayment(inv.id, { ...body, amount: use, customerId: customer.id }, user);
    applied.push(result);
    left = Math.max(0, left - use);
  }
  if (left <= 0.009) {
    const { data: fresh } = await supabase.from('customers').select('*').eq('id', customer.id).maybeSingle();
    return {
      customer: attachCustomerLedger(fresh || customer, [], applied.map((a) => a.invoice).filter(Boolean), applied.map((a) => a.payment).filter(Boolean)),
      payment: applied[0]?.payment || null,
      invoice: applied[0]?.invoice || null,
      applied: amount,
      extra: 0,
      allocations: applied.map((a) => ({
        invoiceId: a.invoice?.id,
        invoiceNo: a.invoice?.invoiceNumber || a.invoice?.invoiceNo,
        allocated: a.applied,
      })),
    };
  }
  const payRow = {
    id: id('pay'),
    date: body.date || today(),
    type: 'inflow',
    category: 'Customer Credit',
    ref_id: customer.id,
    customer_name: customer.name,
    customer_id: customer.id,
    party_phone: customer.phone,
    amount: left,
    method: body.method || 'Cash',
    notes: body.notes || 'Unallocated customer payment',
    balance_due: left,
    total_amount: left,
  };
  await insertPayment(payRow);
  try {
    await adjustCredit(customer.id, left);
  } catch (err) {
    await removePayment(payRow.id);
    throw err;
  }
  const latest = await loadCustomer(customer.id);
  return {
    customer: mapCustomer(latest || customer),
    payment: applied[0]?.payment || mapPayment(payRow),
    invoice: applied[0]?.invoice || null,
    applied: amount - left,
    extra: left,
    unallocated: left > 0.009,
    allocations: applied.map((a) => ({
      invoiceId: a.invoice?.id,
      invoiceNo: a.invoice?.invoiceNumber || a.invoice?.invoiceNo,
      allocated: a.applied,
    })),
  };
}

async function recordInvoicePayment(invoiceId, body = {}, user) {
  const amount = num(body.amount);
  if (!(amount > 0)) throw new Error('Enter a valid payment amount');
  let { data: inv } = await supabase.from('invoices').select('*').eq('id', invoiceId).maybeSingle();
  if (!inv) {
    const { data: byNo } = await supabase.from('invoices').select('*').eq('invoice_no', invoiceId).maybeSingle();
    inv = byNo;
  }
  if (!inv) throw new Error('Invoice not found');
  if (isCancelledStatus(inv.status)) {
    throw Object.assign(new Error('A cancelled invoice cannot receive payment.'), { statusCode: 409 });
  }
  if (body.customerId && String(inv.customer_id || '') !== String(body.customerId)) {
    throw Object.assign(new Error('The invoice does not match the payment customer'), { statusCode: 400 });
  }
  const repeat = await findDuplicateInvoice(inv);
  if (repeat) {
    throw Object.assign(new Error(`The same order is on ${inv.invoice_no} and ${repeat.invoice_no}, so this payment could be counted twice. An administrator can clear the extra invoice at the top of the Payments page.`), { statusCode: 409 });
  }
  const totalDue = invoiceLimit(inv);
  const paidBefore = num(inv.paid);
  const balanceBefore = Math.max(0, totalDue - paidBefore);
  const applied = Math.min(amount, balanceBefore);
  const extra = Math.max(0, amount - applied);
  const paidAfter = paidBefore + applied;
  const balanceAfter = Math.max(0, totalDue - paidAfter);
  const payDate = body.date || today();
  const history = [...historyOf(inv)];
  const payId = id('pay');
  history.push({
    id: payId,
    date: payDate,
    amount,
    applied,
    extra,
    method: body.method || 'Cash',
    notes: body.notes || '',
    orderId: body.orderId || body.order_id || body.linkedOrderId || '',
    by: userLabel(user),
    locked: true,
  });

  const paymentRow = {
    id: payId,
    date: payDate,
    type: 'inflow',
    category: body.category || 'Invoice Payment',
    ref_id: body.refId || body.reference || inv.invoice_no || inv.id,
    customer_name: inv.customer_name || '',
    customer_id: inv.customer_id || '',
    party_phone: inv.customer_phone || '',
    amount,
    method: body.method || 'Cash',
    notes: body.notes || (`Invoice payment — ${inv.invoice_no || inv.id}`),
    balance_due: balanceAfter,
    total_amount: totalDue,
  };
  await insertPayment(paymentRow);
  let invAfter;
  try {
    invAfter = await saveInvoiceMoney(inv, { paid: paidAfter, history, creditDelta: extra });
  } catch (err) {
    await removePayment(payId);
    throw err;
  }
  const linkedOrder = await syncLinkedOrderBalances(invAfter, inv);
  return {
    invoice: mapInvoice(invAfter),
    payment: mapPayment(paymentRow),
    order: linkedOrder ? await withInvoiceMeta(mapOrder(linkedOrder)) : null,
    applied,
    extra,
    recordedBy: userLabel(user),
  };
}

const orderSourceSuffix = process.env.ERP_LOCAL_POSTGREST === '1' ? 'DEX' : 'ONL';

async function nextOrderId(prefix = 'ORD') {
  const number = await bumpDocumentSeq(`seq_${String(prefix).toLowerCase()}`, prefix, 4);
  return prefix === 'QTN' ? number : `${number}${orderSourceSuffix}`;
}

/** Five digits, so a new number never repeats an older four-digit one. */
async function nextInvoiceNumber() {
  const year = today().slice(0, 4);
  const number = await bumpDocumentSeq(`seq_inv_${year}`, `INV-${year}`, 5);
  return orderSourceSuffix === 'DEX' ? `${number}DEX` : number;
}

const newShareToken = () => `share_${randomBytes(12).toString('hex')}`;

async function nextTrackingNumber() {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const sourceLetters = orderSourceSuffix === 'DEX' ? letters.slice(0, 13) : letters.slice(13);
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = String(randomInt(100)).padStart(2, '0')
      + letters[randomInt(26)] + letters[randomInt(26)] + sourceLetters[randomInt(13)];
    const { data, error } = await supabase.from('orders').select('id').eq('tracking_number', code).limit(1);
    if (error) throw error;
    if (!data.length) return code;
  }
  throw Object.assign(new Error('Could not assign a tracking code. Try again.'), { statusCode: 503 });
}

async function bumpDocumentSeq(seqId, prefix, pad) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const { data: counter, error } = await supabase.from('counters')
      .select('last_number').eq('id', seqId).maybeSingle();
    if (error) throw error;
    if (!counter) {
      const { data: rows, error: readError } = await supabase.from('orders')
        .select('order_id').ilike('order_id', `${prefix}-%`).order('created_at', { ascending: false }).limit(1000);
      if (readError) throw readError;
      const matches = new RegExp(`^${prefix}-([0-9]+)(?:DEX|ONL)?$`, 'i');
      const last = (rows || []).reduce((max, row) =>
        Math.max(max, Number(String(row.order_id || '').match(matches)?.[1] || 0)), 0);
      const { error: insertError } = await supabase.from('counters').upsert({
        id: seqId, counter_name: seqId, prefix, last_number: last, status: 'Active',
      }, { onConflict: 'id', ignoreDuplicates: true });
      if (insertError) throw insertError;
      continue;
    }
    const next = num(counter.last_number) + 1;
    const { data: written, error: updateError } = await supabase.from('counters')
      .update({ last_number: next }).eq('id', seqId).eq('last_number', counter.last_number)
      .select('id').maybeSingle();
    if (updateError) throw updateError;
    if (written) return `${prefix}-${String(next).padStart(pad, '0')}`;
  }
  throw new Error('Order number is busy. Please try again.');
}

async function findOrderByTrackingCode(code) {
  const key = String(code || '').trim();
  if (!/^[a-z0-9-]{1,80}$/i.test(key)) return null;
  const { data, error } = await supabase.from('orders').select('*').ilike('tracking_number', key).limit(2);
  if (error) throw error;
  const eligible = (data || []).filter((row) => String(row.doc_type || 'order').toLowerCase() !== 'quotation');
  return eligible.length === 1 ? eligible[0] : null;
}

async function applyCustomerAdvance({ customerId, amount, orderId, invoiceId, invoiceNo, method, notes, date }) {
  const applied = num(amount);
  if (!(applied > 0) || !customerId) return { applied: 0, creditAfter: 0 };
  const cust = await loadCustomer(customerId);
  if (!cust) return { applied: 0, creditAfter: 0 };
  const available = num(cust.credit_balance);
  const use = Math.min(applied, available);
  if (!(use > 0)) return { applied: 0, creditAfter: available };
  await adjustCredit(cust.id, -use);
  const creditAfter = Math.max(0, available - use);
  const ref = invoiceId || orderId || cust.id;
  const { data: dup } = await supabase.from('payments')
    .select('id')
    .eq('ref_id', ref)
    .eq('category', 'Advance Applied')
    .eq('amount', use)
    .limit(1);
  if (dup && dup.length) {
    return { applied: use, creditAfter, payment: null, duplicate: true };
  }
  const payRow = {
    id: id('pay'),
    date: date || today(),
    type: 'adjustment',
    category: 'Advance Applied',
    ref_id: ref,
    customer_name: cust.name,
    customer_id: cust.id,
    party_phone: cust.phone,
    amount: use,
    method: method || 'Advance',
    notes: notes || `Advance applied${invoiceNo ? ` to ${invoiceNo}` : ''}${orderId ? ` / ${orderId}` : ''}`,
    balance_due: 0,
    total_amount: use,
  };
  await supabase.from('payments').insert(payRow);
  return { applied: use, creditAfter, payment: mapPayment(payRow) };
}

async function upsertCustomerFromOrder(body) {
  const phone = String(body.customerPhone || '').trim();
  const name = String(body.customerName || '').trim();
  if (!phone && !name) return null;
  const nameNorm = name.toLowerCase().replace(/[\s_-]+/g, '');
  if (nameNorm === 'walkin' || nameNorm === 'walking') return ensureWalkIn();

  if (phone) {
    const { data: found } = await supabase.from('customers').select('*').eq('phone', phone).limit(1);
    if (found && found[0]) {
      const updates = {
        name: name || found[0].name,
        email: body.customerEmail || found[0].email,
        address: body.customerAddress || found[0].address,
      };
      await supabase.from('customers').update(updates).eq('id', found[0].id);
      return mapCustomer({ ...found[0], ...updates });
    }
  }
  const row = {
    id: id('cust'),
    name: name || 'Customer',
    phone,
    email: body.customerEmail || '',
    address: body.customerAddress || '',
    in_crm: false,
    notify_whatsapp: true,
    notify_email: true,
  };
  await supabase.from('customers').insert(row);
  return mapCustomer(row);
}

const phoneDigits = (value) => String(value || '').replace(/\D/g, '').slice(-10);

function customerWithPhone(customers, phone) {
  const key = phoneDigits(phone);
  return key.length < 7 ? null : customers.find((row) => phoneDigits(row.phone) === key) || null;
}

/** A payment note without the staff names and reasons kept for the office. */
const noteForCustomer = (note) => String(note || '').replace(/Cancelled \d{4}-.*$/s, 'Cancelled').replace(/ · by [^·]*/g, '').trim();

async function customerHasHistory(customer) {
  if (customer.id === 'cust_walkin' || Math.abs(num(customer.credit_balance)) > 0.009) return true;
  const phone = phoneDigits(customer.phone);
  const found = await Promise.all(['orders', 'invoices', 'payments'].map(async (table) => {
    const column = table === 'payments' ? 'party_phone' : 'customer_phone';
    const rows = await readAll(table, `id,customer_id,${column}`);
    return rows.some((row) => String(row.customer_id || '') === String(customer.id)
      || (phone.length === 10 && phoneDigits(row[column]) === phone));
  }));
  return found.some(Boolean);
}

async function savePortalPassword(customer, password) {
  const portal = makePortalPassword(password);
  const { error } = await supabase.from('customers').update({ portal_password: portal }).eq('id', customer.id);
  if (!error) return;
  if (missingSchemaColumn(error) !== 'portal_password') throw error;
  const notes = `${String(customer.notes || '').replace(/\s*<!--portal:[^>]*-->/g, '')}\n<!--portal:${portal}-->`.trim();
  const { error: notesError } = await supabase.from('customers').update({ notes }).eq('id', customer.id);
  if (notesError) throw notesError;
}

/** Look a public code up without reading whole tables. */
async function findByPublicCode(table, columns, code) {
  const exact = code.replace(/[\\%_]/g, '\\$&');
  const results = await Promise.all(columns.map((column) => supabase.from(table).select('*').ilike(column, exact).limit(1)));
  const failed = results.find((result) => result.error);
  if (failed) throw failed.error;
  return results.map((result) => (result.data || [])[0]).find(Boolean) || null;
}

/** Reads one of the routes below as the signed-in user, for the assistant's lookups. */
async function readRoute(token, path, query = {}) {
  const answer = await new Promise((resolve, reject) => {
    const res = { headersSent: false, setHeader() {}, status() { return res; }, json(payload) { res.headersSent = true; resolve(payload); } };
    dispatch({ method: 'GET', query: { ...query, path, token }, headers: {}, body: {} }, res).catch(reject);
  });
  if (answer?._status >= 400) throw Object.assign(new Error(answer.message), { statusCode: answer._status });
  return answer;
}

async function dispatch(req, res) {
  try {
    const path = String(req.query.path || '/').trim() || '/';
    let method = String(req.query._method || req.method || 'GET').toUpperCase();
    const token = req.query.token || req.headers['x-auth-token'] || '';
    const body = req.body && typeof req.body === 'object' ? req.body : {};

    // Health
    if (path === '/health' || path === '/') {
      return send(res, { ok: true, backend: 'supabase', service: 'amz-erp-api' });
    }

    // Auth login (public)
    if (method === 'POST' && path === '/auth/login') {
      const result = await handleLogin(body, addressOf(req));
      if (result.error) return sendError(res, result.error, result.status || 401);
      return send(res, result);
    }

    // Public routes
    if (path.startsWith('/public/')) {
      // The link an employee gets by email. The token comes in the body, so it stays out of logs.
      if (method === 'POST' && path === '/public/staff-link') return send(res, await readLink(body.token));
      if (method === 'POST' && path === '/public/agreement') {
        const company = await companyDetails();
        const { name, address, phone, email, website, logo } = company;
        return send(res, { ...(await readAgreement(body.token, company)), company: { name, address, phone, email, website, logo } });
      }
      if (method === 'POST' && path === '/public/agreement/sign') {
        const company = await companyDetails();
        const { employee, copy } = await signAgreement(body.token, body, company);
        // Signed and saved. What follows can be done again by an admin, so it never fails the signing.
        const request = await requestAfterSigning(employee, company).catch((err) => { console.error('access after signing', err.message); return false; });
        if (!request) await tellOffice(employee, company);
        return send(res, { signed: true, ...copy, accessEmailSent: !!request?.emailSent });
      }
      if (method === 'POST' && path === '/public/staff-link/accept') return send(res, await acceptLink(body.token, body.password));
      if (method === 'POST' && path === '/public/forgot-password') return send(res, forgotPassword(body.email, await companyDetails()));
      if (method === 'GET' && (path === '/public/catalog.js' || path === '/catalog.js')) {
        if (typeof res.setHeader === 'function') {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          // This is just code (no product data), and WordPress busts the URL's
          // ?ver= with the plugin file's own mtime, so it is safe to cache longer.
          res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300');
          res.setHeader('Access-Control-Allow-Origin', '*');
        }
        res.statusCode = 200;
        const host = (req.get && req.get('host')) || req.headers?.host || 'api.amzprints.com';
        return res.end(websiteCatalogSyncScript(`https://${host}`));
      }
      if (method === 'GET' && path === '/public/branding') {
        const settings = await getSettingsObject();
        if (typeof res.setHeader === 'function') {
          res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=60, stale-while-revalidate=60');
        }
        return send(res, publicBrand(settings));
      }
      if (method === 'GET' && path.startsWith('/public/invoice/')) {
        const share = decodeURIComponent(path.replace('/public/invoice/', ''));
        const { data, error } = await supabase.from('invoices').select('*').eq('share_token', share).maybeSingle();
        if (error || !data) return sendError(res, 'Invoice not found', 404);
        const invoice = mapInvoice(data);
        const refs = collectOrderIds(invoice, data);
        let linkedOrderProgress = [];
        if (refs.length) {
          const matches = await Promise.all(['id', 'order_id'].map((column) =>
            supabase.from('orders').select('id,order_id,status,doc_type').in(column, refs)));
          const orders = new Map(matches.flatMap((result) => result.data || []).map((row) => [row.id, row]));
          linkedOrderProgress = [...orders.values()].map((row) => ({
            orderId: row.order_id,
            status: row.status,
            kind: /^pos$/i.test(row.doc_type || '') ? 'pos' : 'order',
          }));
        }
        return send(res, { ...invoice, linkedOrderProgress, ...(await documentImages()) });
      }
      if (method === 'GET' && path.startsWith('/public/purchase/')) {
        const purchaseId = purchaseIdFromCode(decodeURIComponent(path.replace('/public/purchase/', '')));
        if (!purchaseId) return sendError(res, 'Purchase order not found', 404);
        const { data, error } = await supabase.from('purchases').select('*').eq('id', purchaseId).maybeSingle();
        if (error) throw error;
        if (!data) return sendError(res, 'Purchase order not found', 404);
        return send(res, { ...vendorCopy(data, await vendorOf(data), { serviceBill: isJobBill(purchaseId) }), ...(await documentImages()) });
      }
      if (method === 'POST' && /^\/public\/track\/.+\/deliver$/.test(path)) {
        const staffTok = token || String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '').trim();
        const staff = await validateToken(staffTok);
        if (!staff) return sendError(res, 'Staff login required to confirm delivery', 401);
        const tracking = decodeURIComponent(path.replace('/public/track/', '').replace(/\/deliver$/i, '')).trim().toLowerCase();
        const order = await findOrderByTrackingCode(tracking);
        if (!order) return sendError(res, `Order not found for: ${tracking}`, 404);
        try {
          const delivered = await confirmManualDelivery(order, staff);
          const mapped = await withInvoiceMeta(mapOrder(delivered));
          return send(res, {
            ok: true,
            orderId: mapped.orderId,
            status: mapped.status,
            delivered: true,
            closed: true,
            invoiceNumber: mapped.invoiceNumber || '',
          });
        } catch (err) {
          return sendError(res, err.message || INVOICE_REQUIRED_MESSAGE, err.statusCode || 400);
        }
      }
      if (method === 'GET' && path.startsWith('/public/track/')) {
        const tracking = decodeURIComponent(path.replace('/public/track/', '')).trim().toLowerCase();
        const order = await findOrderByTrackingCode(tracking);
        if (!order) return sendError(res, `Order not found for: ${tracking}`, 404);
        const api = mapOrder(order);
        const privateDetails = !/^[0-9]{2}[A-Z]{3}$/i.test(tracking);
        const holder = await findInvoiceHoldingOrder(order);
        const delivered = isDeliveredStatus(api.status);
        const status = String(api.status || '');
        const isWeb = /^WEB[-_]/i.test(String(api.orderId || '')) || /website/i.test(String(api.remarks || api.notes || ''));
        const pipeline = (isWeb || /^pending$|^new$/i.test(status))
          ? ['Pending', 'Order Received', 'Designing', 'Proof Approval', 'Printing', 'Ready for Delivery', 'Delivered']
          : ['Order Received', 'Designing', 'Proof Approval', 'Printing', 'Ready for Delivery', 'Delivered'];
        const cancelled = /cancel/i.test(status);
        let idx = cancelled ? -1 : pipeline.indexOf(status);
        if (idx < 0 && /^pending$|^new$/i.test(status)) idx = pipeline.indexOf('Pending');
        if (idx < 0 && /ready/i.test(status)) idx = pipeline.indexOf('Ready for Delivery');
        if (idx < 0 && delivered) idx = pipeline.indexOf('Delivered');
        const timeline = pipeline.map((s, i) => ({
          status: s,
          done: !cancelled && idx >= 0 && i <= idx,
          current: !cancelled && (s === status || (s === 'Ready for Delivery' && /ready/i.test(status)) || (s === 'Delivered' && delivered && i === idx)),
        }));
        return send(res, {
          id: api.id,
          orderId: api.orderId,
          trackingNumber: api.trackingNumber || api.orderId,
          status: api.status,
          cancelled,
          customerName: privateDetails ? api.customerName : '',
          // What was ordered, never its rate or what a job is made of.
          products: (api.products || []).filter((p) => p.name)
            .map((p) => ({ name: p.name, quantity: num(p.quantity), size: p.size || '' })),
          timeline,
          trackCode: api.trackingNumber || api.orderId || api.id,
          hasInvoice: !!holder,
          invoiceRequired: !holder && !cancelled && !delivered,
          invoiceRequiredMessage: INVOICE_REQUIRED_MESSAGE,
          canDeliver: !!holder && !cancelled && !delivered,
          companyNote: 'For questions, contact Amazon Printing Services with your Order ID.',
        });
      }
      if (method === 'GET' && path.startsWith('/public/verify/')) {
        const rawCode = decodeURIComponent(path.replace('/public/verify/', '')).trim();
        const key = rawCode.toLowerCase();
        if (/^(?:ORD|POS|WEB)-[0-9]+(?:DEX|ONL)?$/i.test(rawCode) || /^order_/i.test(rawCode)) return sendError(res, 'Use the tracking ID on the slip or message', 404);
        if (!key) return sendError(res, 'Missing verification code', 400);

        const invoiceRow = await findByPublicCode('invoices', ['share_token', 'invoice_no', 'id'], rawCode);
        if (invoiceRow) {
          const inv = mapInvoice(invoiceRow);
          const answer = {
            kind: 'invoice',
            verified: true,
            code: rawCode,
            invoiceNumber: inv.invoiceNumber || '',
            date: inv.date || '',
            totalAmount: inv.totalAmount,
            status: inv.status || '',
          };
          // Invoice numbers can be guessed, so only the private link code shows whose bill it is.
          if (String(inv.shareToken || '').toLowerCase() === key) {
            Object.assign(answer, { customerName: inv.customerName || '', paidAmount: inv.paidAmount, shareToken: inv.shareToken });
          }
          return send(res, answer);
        }

        const orderRow = await findOrderByTrackingCode(rawCode);
        if (orderRow) {
          const api = mapOrder(orderRow);
          if (/^[0-9]{2}[A-Z]{3}$/i.test(rawCode)) {
            return send(res, { kind: 'order', verified: true, code: rawCode, trackingNumber: api.trackingNumber, status: api.status });
          }
          return send(res, {
            kind: String(api.docType || '').toUpperCase() === 'POS' ? 'pos' : 'order',
            verified: true,
            code: rawCode,
            orderId: api.orderId || '',
            trackingNumber: api.trackingNumber || api.orderId || '',
            date: api.date || '',
            customerName: api.customerName || '',
            status: api.status || '',
            totalAmount: api.totalAmount,
            items: (api.products || []).map((p) => p.name).filter(Boolean),
          });
        }

        const paymentRow = await findByPublicCode('payments', ['id'], rawCode);
        if (paymentRow) {
          const pay = mapPayment(paymentRow);
          return send(res, {
            kind: 'payment',
            verified: true,
            code: rawCode,
            date: pay.date || '',
            type: pay.type || '',
            category: pay.category || '',
            party: pay.party || pay.customerName || '',
            amount: pay.amount,
            method: pay.method || '',
            reference: pay.refId || pay.id || rawCode,
          });
        }

        return sendError(res, `Document not found for: ${rawCode}`, 404);
      }
      if (method === 'GET' && path === '/public/products') {
        const { products, live } = await getPublicProducts();
        // Only a good answer may be kept by browsers and the CDN.
        if (live && typeof res.setHeader === 'function') {
          res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=300');
        }
        return send(res, { products, generatedAt: new Date().toISOString() });
      }
      if (method === 'GET' && path.startsWith('/public/products/')) {
        const pid = decodeURIComponent(path.replace('/public/products/', '')).trim();
        const { products, live } = await getPublicProducts();
        const pub = products.find((product) => String(product.id) === pid);
        if (!pub) return sendError(res, 'Product not available', 404);
        if (live && typeof res.setHeader === 'function') {
          res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=300');
        }
        return send(res, pub);
      }
      if (method === 'POST' && path === '/public/lead') {
        const field = (value, max) => String(value ?? '').trim().slice(0, max);
        const name = field(body.name, 150);
        const phone = field(body.phone, 40);
        const email = field(body.email, 150);
        if (!name && !phone) return sendError(res, 'Name or phone is required', 400);
        const request = [
          ['Item', body.product || body.service],
          ['Quantity', body.quantity],
          ['Needed by', body.neededBy],
          ['Details', body.details || body.message],
        ].map(([label, value]) => [label, field(value, 1200)]).filter(([, value]) => value)
          .map(([label, value]) => `${label}: ${value}`);
        const sender = [
          ['Name', name], ['Phone', phone], ['Email', email],
          ['Company', field(body.company, 150)], ['Address', field(body.address, 500)],
          ['From', field(body.source, 60)],
        ].filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`);

        const saved = customerWithPhone(await readAll('customers', 'id,phone,in_crm,stage'), phone);
        const lead = { in_crm: true, stage: 'lead', stage_updated_at: new Date().toISOString() };
        const customerId = saved ? saved.id : id('cust');
        if (saved) {
          // Anyone can send this form, so only the CRM stage changes, never the customer's own details.
          const { error: leadError } = await supabase.from('customers').update(lead).eq('id', customerId);
          if (leadError) throw leadError;
        } else {
          await dbWrite('customers', {
            id: customerId,
            name: name || 'Customer',
            phone,
            email,
            address: field(body.address, 500),
            notes: request.join(' | ').slice(0, 2000),
            notify_whatsapp: true,
            notify_email: true,
            ...lead,
          }, { mode: 'insert' });
        }
        // The board must show the lead at once, not after the shared list runs out.
        clearCache('customers:list');

        const oldStage = saved?.in_crm ? String(saved.stage || 'lead') : '';
        const { error: noteError } = await supabase.from('crm_notes').insert({
          id: id('note'),
          customer_id: customerId,
          note: [
            'Website lead',
            ...sender,
            ...request,
            oldStage && oldStage !== 'lead' ? `Stage before this request: ${oldStage}` : '',
          ].filter(Boolean).join('\n').slice(0, 4000),
          created_at: new Date().toISOString(),
          created_by: 'website',
        });
        if (noteError) throw noteError;
        return send(res, { ok: true, customerId, stage: 'lead' });
      }
      if (method === 'POST' && path === '/public/customer/register') {
        const regName = String(body.name || '').trim();
        const regPhone = String(body.phone || '').trim();
        const regEmail = String(body.email || '').trim().toLowerCase();
        const regPass = String(body.password || '');
        if (!regName || !regPhone) return sendError(res, 'Name and phone are required', 400);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(regEmail)) return sendError(res, 'Valid email is required', 400);
        if (regPass.length < 6) return sendError(res, 'Password must be at least 6 characters', 400);
        const allCust = await readAll('customers');
        const taken = 'An account with this email or phone already exists. Please login.';
        if (allCust.some((c) => String(c.email || '').trim().toLowerCase() === regEmail && portalPasswordFromRow(c))) {
          return sendError(res, taken, 400);
        }
        let customer = customerWithPhone(allCust, regPhone);
        if (customer) {
          // A phone number is no proof of identity, so records with business in them are opened by staff only.
          // The person may still order: the order reaches the ERP and nothing of the customer's is shown.
          if (portalPasswordFromRow(customer) || customer.address || await customerHasHistory(customer)) {
            const typed = {
              name: regName.slice(0, 150), phone: regPhone.slice(0, 40), email: regEmail.slice(0, 150), address: String(body.address || '').trim().slice(0, 500),
            };
            return send(res, { ok: true, orderOnly: true, token: issueOrderOnlyToken(customer, typed), customer: typed });
          }
        } else {
          customer = {
            id: id('cust'),
            name: regName,
            phone: regPhone,
            email: regEmail,
            address: body.address || '',
            city: body.city || '',
            notes: 'Website portal account',
            in_crm: false,
            notify_whatsapp: true,
            notify_email: true,
          };
          await dbWrite('customers', customer, { mode: 'insert' });
        }
        await savePortalPassword(customer, regPass);
        if (!customer.email) {
          customer.email = regEmail;
          await supabase.from('customers').update({ email: regEmail }).eq('id', customer.id);
        }
        return send(res, { ok: true, token: issueCustomerToken(customer), customer: sanitizePortalCustomer(customer) });
      }
      if (method === 'POST' && path === '/public/customer/login') {
        const loginId = String(body.email || body.phone || body.username || '').trim().toLowerCase();
        const loginPass = String(body.password || '');
        if (!loginId || !loginPass) return sendError(res, 'Email/phone and password are required', 400);
        const needlePhone = loginId.includes('@') ? '' : phoneDigits(loginId);
        const loginCust = (await readAll('customers')).find((c) => {
          const known = String(c.email || '').trim().toLowerCase() === loginId
            || (needlePhone.length >= 7 && phoneDigits(c.phone) === needlePhone);
          return known && checkPortalPassword(portalPasswordFromRow(c), loginPass);
        });
        if (!loginCust) return sendError(res, 'Invalid email/phone or password', 401);
        return send(res, { ok: true, token: issueCustomerToken(loginCust), customer: sanitizePortalCustomer(loginCust) });
      }
      if ((method === 'GET' || method === 'POST') && path === '/public/customer/me') {
        const headerTok = String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '').trim();
        const meTok = String(body.token || body.customerToken || req.query.token || headerTok || '').trim();
        const payload = parseCustomerToken(meTok);
        if (!payload || payload.orderOnly) return sendError(res, 'Login required', 401);
        const me = await loadCustomer(payload.id);
        if (!me) return sendError(res, 'Unauthorized', 401);
        const wantCid = String(req.query.c || req.query.cid || body.customerId || '').trim();
        if (wantCid && wantCid !== String(me.id)) {
          return sendError(res, 'This QR belongs to a different customer account. Please login with the matching account.', 403);
        }
        const [orders, invoices, payments] = await Promise.all([
          dbSelectSafe('orders', LEAN_ORDER_COLS),
          dbSelectSafe('invoices', LEAN_INVOICE_COLS),
          dbSelectSafe('payments', LEAN_PAYMENT_COLS),
        ]);
        const led = computeCustomerLedger(me, orders || [], invoices || [], payments || []);
        const theirs = (row) => belongsToCustomer(row, me);
        const relatedOrders = (orders || []).filter((o) => !isQuotation(o) && theirs(o));
        const relatedInvoices = (invoices || []).filter(theirs);
        const relatedPayments = (payments || []).filter(theirs);
        return send(res, {
          ok: true,
          customer: {
            ...sanitizePortalCustomer(me),
            customerCode: me.customer_code || me.id,
            outstanding: led.outstanding,
            creditBalance: led.creditBalance,
          },
          ledger: {
            ...led,
            statement: led.statement.map((line) => ({ ...line, particular: noteForCustomer(line.particular), notes: noteForCustomer(line.notes) })),
          },
          orders: relatedOrders.map((o) => {
            const { remarks, soldBy, assignedDesigner, ...api } = mapOrder(o);
            api.statusHistory = asArray(api.statusHistory).map(({ status, at }) => ({ status, at }));
            api.products = withoutCosting(api.products);
            const keys = [o.order_id, o.id].filter(Boolean).map(String);
            const inv = (relatedInvoices || []).find((row) => {
              const ids = collectOrderIds({}, row);
              return keys.some((k) => ids.includes(k) || String(row.order_id) === k);
            });
            api.hasInvoice = !!inv;
            api.invoiceId = inv ? (inv.id || '') : '';
            api.invoiceNumber = inv ? (inv.invoice_no || '') : '';
            return api;
          }),
          invoices: relatedInvoices.map(mapInvoice),
          payments: relatedPayments.map(mapPayment).map((p) => ({ ...p, notes: noteForCustomer(p.notes) })),
          portalUrl: `/portal?c=${encodeURIComponent(me.id)}`,
        });
      }
      if (method === 'POST' && (path === '/public/orders' || path === '/public/checkout')) {
        const orderTok = String(body.token || body.customerToken || req.query.token || '').trim();
        const payload = parseCustomerToken(orderTok);
        if (!payload) return sendError(res, 'Login required to place an order', 401);
        const orderCust = await loadCustomer(payload.id);
        if (!orderCust) return sendError(res, 'Login required to place an order', 401);
        // Without a login, the order carries what the person typed and never the saved details.
        const typed = payload.orderOnly ? payload.typed || {} : null;
        if (typed && isBlocked(orderCust)) return sendError(res, 'We cannot take this order online. Please contact us.', 403);
        assertCustomerNotBlocked(orderCust);
        const buyer = typed || orderCust;
        if (!body.acceptPolicy && body.policyAccepted !== true) {
          return sendError(res, 'Please accept the Order Processing Policy before placing the order', 400);
        }
        const linesIn = Array.isArray(body.products) ? body.products : (Array.isArray(body.items) ? body.items : []);
        if (!linesIn.length) return sendError(res, 'Cart is empty', 400);
        const catalog = await dbSelect('products', 'id,name,product_type,rate,sale_price,status,variations');
        const products = [];
        let subtotal = 0;
        for (const line of linesIn) {
          const { productId: pid, choiceIds } = splitSelection(String(line.productId || line.id || '').trim());
          const qty = Math.max(1, num(line.quantity) || 1);
          let match = pid ? (catalog || []).find((p) => String(p.id) === pid) : null;
          if (!match && line.name) {
            match = (catalog || []).find((p) => String(p.name || '').trim().toLowerCase() === String(line.name).trim().toLowerCase());
          }
          if (!match) return sendError(res, `Product not found: ${line.name || pid || 'unknown'}`, 400);
          const api = mapProduct(match);
          if (!api || api.active === false) return sendError(res, `Product not available: ${api && api.name ? api.name : 'item'}`, 400);
          const chosen = lineForSelection(api, choiceIds);
          const amount = chosen.rate * qty;
          subtotal += amount;
          products.push({
            productId: api.id,
            productType: api.productType,
            ...chosen,
            quantity: qty,
            amount,
          });
        }
        const paymentMethodRaw = String(body.paymentMethod || body.payment_method || 'Cash on Delivery').trim();
        const isCod = /cod|cash\s*on\s*delivery/i.test(paymentMethodRaw);
        const webNotes = [typed && 'Ordered without login, call this phone to confirm', body.notes, body.remarks].map((s) => String(s || '').trim()).filter(Boolean).join(' · ');
        const row = orderFromBody({
          customerId: orderCust.id,
          customerName: buyer.name,
          customerPhone: buyer.phone,
          customerEmail: buyer.email,
          customerAddress: body.deliveryAddress || body.customerAddress || buyer.address,
          deliveryAddress: body.deliveryAddress || body.customerAddress || buyer.address,
          products,
          totalAmount: subtotal,
          advancePayment: 0,
          paymentMethod: isCod ? 'Cash on Delivery' : 'Online Payment',
          remarks: webNotes ? `Website · ${webNotes}` : 'Website order',
          status: 'Pending',
          docType: 'Order',
        });
        row.order_id = await nextOrderId();
        row.tracking_number = await nextTrackingNumber();
        row.status_history = [{ status: row.status, at: `${today()} ${nowTime()}`, note: 'Website order — pending confirmation' }];
        await persistOrderStock(row, { isPos: false });
        try {
          await dbWrite('orders', row, { mode: 'insert' });
        } catch (webOrdErr) {
          throw webOrdErr;
        }
        const { data: savedWeb } = await supabase.from('orders').select('*').eq('id', row.id).maybeSingle();
        const order = mapOrder(savedWeb || row);
        if (typed) order.customerId = '';
        return send(res, { ok: true, order });
      }
      if (method === 'GET' && path.startsWith('/public/employee/')) {
        const code = decodeURIComponent(path.replace('/public/employee/', '')).trim().toLowerCase();
        if (!code) return sendError(res, 'Employee code required', 400);
        const rows = await readAll('employees');
        const row = (rows || []).find((e) => {
          const keys = [e.id, e.employee_code]
            .map((v) => String(v || '').trim().toLowerCase())
            .filter(Boolean);
          return keys.includes(code);
        });
        if (!row) return sendError(res, 'Employee not found', 404);
        const api = mapEmployee(row);
        const status = String(api.status || 'Active');
        let expired = false;
        // The card is good through its last day, Pakistan time.
        const lastDay = String(api.validUntil || '').slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(lastDay)) expired = lastDay < today();
        const active = status.toLowerCase() === 'active' && !expired;
        return send(res, {
          verified: true,
          employeeCode: api.employeeCode || api.id || '',
          name: api.name || '',
          designation: api.designation || api.role || '',
          department: api.department || '',
          joinDate: api.joinDate || '',
          endDate: api.endDate || '',
          validFrom: api.validFrom || '',
          validUntil: api.validUntil || '',
          status,
          active,
          expired,
          companyNote: 'Verified employment record — Amazon Printing / AMZ Prints.',
        });
      }
      return sendError(res, 'Not found', 404);
    }

    // Auth required
    const orderSyncRead = method === 'GET' && (path === '/orders/sync' || path === '/orders/revision');
    const user = await validateToken(token);
    if (!user) return sendError(res, 'Unauthorized', 401);
    // Every other answer leaves without what things cost us.
    res.showCosts = isAdminRole(user);

    // The same as /public/branding, with the stamp and signature that staff print on documents.
    if (method === 'GET' && path === '/branding') {
      const settings = await getSettingsObject();
      const { stamp, signature } = imagesOf(settings);
      if (typeof res.setHeader === 'function') res.setHeader('Cache-Control', 'private, no-store');
      return send(res, { ...publicBrand(settings), companyStamp: stamp, companySignature: signature });
    }

    if (method === 'GET' && path === '/auth/me') return send(res, sanitizeUser(user));
    if (method === 'POST' && path === '/auth/logout') return send(res, { success: true });

    if (orderSyncRead) {
      const rawCursor = req.query?.since;
      if (rawCursor != null && (typeof rawCursor !== 'string' || !/^\d{1,18}$/.test(rawCursor))) {
        return sendError(res, 'Invalid order revision', 400);
      }
      res.setHeader('Cache-Control', 'private, no-store');
      try {
        return send(res, await loadOrderSync(rawCursor ?? null, path === '/orders/revision'));
      } catch (error) {
        if (['PGRST202', '42883'].includes(error?.code)) {
          return sendError(res, 'Order sync migration is required', 404);
        }
        throw error;
      }
    }

    if (path === '/assistant/status' && method === 'GET') return send(res, assistantStatus(sanitizeUser(user)));
    if (path === '/assistant/chat' && method === 'POST') {
      return send(res, await assistantStep(body, sanitizeUser(user), {
        read: (route, query) => readRoute(token, route, query),
        stockCountAllowed: allowManualInventoryStock,
        lessons: async () => lessonsOf(await getSettingsObject()),
      }));
    }
    if (path === '/assistant/lessons' && ['GET', 'POST'].includes(method)) {
      if (!isAdminRole(user)) return sendError(res, 'Only an admin can teach the AI Agent.', 403);
      // Read fresh: a change made from an old copy would drop someone else's lesson.
      const { data, error } = await supabase.from('settings').select('value').eq('key', LESSONS_KEY).maybeSingle();
      if (error) throw error;
      const lessons = lessonsOf({ [LESSONS_KEY]: data?.value });
      if (method === 'GET') return send(res, lessons);
      const next = changeLessons(lessons, body, user.name || user.username);
      const saved = await supabase.from('settings').upsert({ key: LESSONS_KEY, value: next, updated_at: new Date().toISOString() });
      if (saved.error) throw saved.error;
      clearCache('settings:all');
      return send(res, next);
    }

    if (path === '/backups' || path === '/backups/file') {
      if (!isAdminRole(user)) return sendError(res, 'Only an administrator can use the backups.', 403);
      if (method === 'GET' && path === '/backups') return send(res, backupStatus());
      if (method === 'POST' && path === '/backups') {
        await runBackup();
        return send(res, backupStatus());
      }
      if (method === 'GET' && typeof res.sendFile === 'function') {
        const file = backupFile(String(req.query.name || ''));
        if (!file) return sendError(res, 'Backup file not found.', 404);
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Cache-Control', 'private, no-store');
        return res.sendFile(file, { dotfiles: 'allow' });
      }
    }

    if (path === '/company-worth') {
      if (!isAdminRole(user)) return sendError(res, 'Company worth requires administrator access.', 403);
      if (method !== 'GET') return sendError(res, 'Method not allowed', 405);
      return send(res, await companyWorth());
    }
    if (path === '/company-assets' || path.startsWith('/company-assets/')) {
      if (!isAdminRole(user)) return sendError(res, 'Company assets require administrator access.', 403);
      const fields = 'id,name,category,quantity,purchase_date,purchase_cost,supplier,slip_name';
      if (method === 'GET' && path === '/company-assets') {
        const { data, error } = await supabase.from('company_assets').select(fields).order('created_at', { ascending: false });
        if (error) throw error;
        return send(res, data);
      }
      if (method === 'GET' && /^\/company-assets\/asset_[a-z0-9_]+\/slip$/i.test(path)) {
        const { data, error } = await supabase.from('company_assets').select('slip_name,slip_data').eq('id', path.split('/')[2]).maybeSingle();
        if (error) throw error;
        if (!data?.slip_data) return sendError(res, 'Purchase slip not found.', 404);
        res.setHeader('Cache-Control', 'private, no-store');
        return send(res, data);
      }
      if (method === 'POST' && path === '/company-assets') {
        const name = String(body.name || '').trim().slice(0, 150);
        const category = String(body.category || '').trim().slice(0, 60);
        const quantity = Number(body.quantity);
        const cost = Number(body.purchaseCost);
        const date = String(body.purchaseDate || '');
        const slip = String(body.slipData || '');
        if (!name || !category || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000000
          || !Number.isFinite(cost) || cost < 0 || cost >= 1e12 || (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))) {
          return sendError(res, 'Enter valid asset and purchase details.', 400);
        }
        if (slip && (slip.length > 2800000 || !/^data:(?:application\/pdf|image\/(?:png|jpeg|webp));base64,[a-z0-9+/]+={0,2}$/i.test(slip))) {
          return sendError(res, 'Choose a PDF, JPG, PNG or WebP slip up to 2 MB.', 400);
        }
        const { data, error } = await supabase.from('company_assets').insert({
          id: id('asset'), name, category, quantity, purchase_date: date || null, purchase_cost: cost,
          supplier: String(body.supplier || '').trim().slice(0, 150),
          slip_name: slip ? String(body.slipName || 'purchase-slip').slice(0, 150) : '', slip_data: slip,
        }).select(fields).single();
        if (error) throw error;
        return send(res, data);
      }
      return sendError(res, 'Method not allowed', 405);
    }

    // Dashboard
    if (method === 'GET' && (path === '/dashboard/stats' || path === '/dashboard/bootstrap')) {
      const from = String(req.query?.from || '').slice(0, 10);
      const to = String(req.query?.to || '').slice(0, 10);
      const inRange = (raw) => {
        if (!from && !to) return true;
        const dk = dateKey(raw);
        if (!dk) return true;
        if (from && dk < from) return false;
        if (to && dk > to) return false;
        return true;
      };
      const { orders, customers, purchases, invoices, payments, ...related } = await getDashboardRawData();
      const expenses = withoutBillPayments(related.expenses, purchases);
      const quotations = (orders || []).filter((o) => isQuotation(o) && inRange(o.date));
      const realOrders = (orders || []).filter((o) => !isQuotation(o) && inRange(o.date) && !isCancelledStatus(o.status));
      const allDatedOrders = (orders || []).filter((o) => !isQuotation(o) && inRange(o.date));
      const expenseRows = (expenses || []).filter((e) => inRange(e.date) && expenseIsApproved(e));
      const purchaseRows = (purchases || []).filter((p) => inRange(billDate(p)));
      const invoiceRows = (invoices || []).filter((inv) => inRange(inv.date) && !isCancelledStatus(inv.status));
      const paymentRows = (payments || []).filter((p) => inRange(p.date));
      const revenue = realOrders.reduce((s, o) => s + num(o.total_amount), 0);
      const expenseSum = expenseRows.reduce((s, e) => s + num(e.amount), 0) + purchaseSpending(purchaseRows);
      const payables = purchaseRows.reduce((s, p) => s + purchaseOutstanding(p), 0);
      const statusMap = {};
      realOrders.forEach((o) => {
        const key = o.status || 'Unknown';
        statusMap[key] = (statusMap[key] || 0) + 1;
      });
      const designingOrders = realOrders.filter((o) => /design|proof/i.test(String(o.status || ''))).length;
      const printingOrders = realOrders.filter((o) => /print|finish|pack/i.test(String(o.status || ''))).length;
      const readyOrders = realOrders.filter((o) => /^ready/i.test(String(o.status || ''))).length;
      const completedOrders = realOrders.filter((o) => isDeliveredStatus(o.status)).length;
      const pendingOrders = allDatedOrders.filter((o) => !isDeliveredStatus(o.status) && !isCancelledStatus(o.status)).length;
      const { cashIn, cashOut } = cashTotals(paymentRows);
      const collected = cashIn;
      let receivables = 0;
      try {
        receivables = computeCompanyReceivables(orders || [], invoices || [], customers || [], payments || []);
      } catch (err) {
        console.error('dashboard receivables', dbErrorMessage(err));
        receivables = (customers || []).reduce((s, c) => s + Math.max(0, num(c.credit_balance) * -1), 0);
        receivables += realOrders.reduce((s, o) => s + num(o.balance_amount), 0);
      }
      const fulfillmentRate = realOrders.length ? Math.round((completedOrders / realOrders.length) * 100) : 0;
      const collectionRate = revenue > 0 ? Math.round((Math.min(collected, revenue) / revenue) * 100) : 0;
      const stats = {
        totalQuotations: quotations.length,
        totalOrders: realOrders.length,
        totalInvoices: invoiceRows.length,
        pendingOrders,
        completedOrders,
        readyOrders,
        designingOrders,
        printingOrders,
        revenue,
        expenses: expenseSum,
        receivables,
        collected,
        payables,
        vendorPayables: payables,
        cashIn,
        cashOut,
        cashNet: cashIn - cashOut,
        // For a period: the customers who ordered in it, not everyone on file.
        activeCustomers: from || to
          ? new Set(realOrders.map((o) => o.customer_id || o.customer_phone || o.customer_name).filter(Boolean)).size
          : (customers || []).length,
        fulfillmentRate,
        collectionRate,
        from: from || '',
        to: to || '',
      };
      const attention = realOrders
        .filter((o) => {
          const ready = /^ready/i.test(String(o.status || ''));
          const overdue = o.delivery_date && String(o.delivery_date).slice(0, 10) < today() && !isDeliveredStatus(o.status);
          const unpaid = num(o.balance_amount) > 0.009;
          return ready || overdue || unpaid;
        })
        .sort((a, b) => num(b.balance_amount) - num(a.balance_amount))
        .slice(0, 12)
        .map(mapOrder)
        .filter(Boolean);
      if (path === '/dashboard/bootstrap') {
        return send(res, {
          stats,
          recentOrders: realOrders.slice(-8).reverse().map(mapOrder).filter(Boolean),
          recentExpenses: expenseRows.slice(-6).reverse().map(mapExpense).filter(Boolean),
          charts: {
            monthlySales: buildMonthlySales(orders || [], expenses, purchases),
            dailySales: from && to ? buildDailySales(realOrders, from, to) : [],
            orderStatus: Object.keys(statusMap).map((name) => ({ name, value: statusMap[name] })),
          },
          attention,
        });
      }
      return send(res, stats);
    }
    if (method === 'GET' && path === '/dashboard/charts') {
      const { orders, expenses, purchases } = await getDashboardRawData();
      const monthly = buildMonthlySales(orders || [], withoutBillPayments(expenses, purchases), purchases);
      return send(res, { sales: monthly, expenses: monthly, monthlySales: monthly });
    }
    if (method === 'GET' && path === '/dashboard/recent-orders') {
      const { data: rows } = await supabase.from('orders').select(LEAN_ORDER_COLS).order('date', { ascending: false }).limit(20);
      return send(res, (rows || []).filter((o) => String(o.doc_type || '').toLowerCase() !== 'quotation').map(mapOrder));
    }

    // Settings
    if (path === '/settings') {
      if (method === 'GET') {
        const { [LESSONS_KEY]: lessons, [TEMPLATES_KEY]: savedJobs, [COSTS_KEY]: oldCosts, [MATERIALS_KEY]: papers, [RATES_KEY]: rates, ...settings } = await getSettingsObject();
        return send(res, settings);
      }
      if (method === 'PUT' || method === 'POST') {
        const staff = sanitizeUser(user);
        const mayChange = (key) => isAdminRole(user) || key === 'posCartLayout'
          || (SETTINGS_BY_MODULE[key] || []).some((module) => canUse(staff, module));
        const sent = Object.entries(body).filter(([key]) => !OWN_SCREEN_KEYS.includes(key) && !key.startsWith('agreement'));
        const rest = Object.fromEntries(sent.filter(([key]) => mayChange(key)));
        if (sent.length && !Object.keys(rest).length) return sendError(res, 'Only an administrator can change these settings.', 403);
        const { [LESSONS_KEY]: lessons, [TEMPLATES_KEY]: savedJobs, [COSTS_KEY]: oldCosts, [MATERIALS_KEY]: papers, [RATES_KEY]: rates, ...settings } = await saveSettingsObject(rest);
        return send(res, settings);
      }
    }

    // The Cost Calculator's paper, plate and profit rates. Empty until an admin has saved them.
    if (path === '/calculator-rates' && method === 'GET') {
      if (!['calculator', 'assistant'].some((key) => canUse(sanitizeUser(user), key))) return sendError(res, 'You do not have access to the Cost Calculator.', 403);
      return send(res, (await getSettingsObject())[RATES_KEY] || {});
    }
    if (path === '/calculator-rates' && method === 'PUT') {
      if (!isAdminRole(user)) return sendError(res, 'Only an admin can change the saved rates.', 403);
      const value = { ...cleanRates(body), by: user.name || user.username, at: new Date().toISOString() };
      const { error } = await supabase.from('settings').upsert({ key: RATES_KEY, value, updated_at: value.at });
      if (error) throw error;
      clearCache('settings:all');
      return send(res, value);
    }

    // What material, printing and finishing cost, shared by every calculated product.
    if (path === '/cost-rates' || path.startsWith('/cost-rates/')) {
      if (!isAdminRole(user)) return sendError(res, 'Only an admin can open the cost rates.', 403);
      if (path === '/cost-rates' && method === 'GET') return send(res, await listRates());
      const [, , kind, rateId] = path.split('/').map(decodeURIComponent);
      if (kind && (rateId ? method === 'PUT' : method === 'POST')) {
        try {
          return send(res, await saveRate(kind, rateId, body, userLabel(user)));
        } catch (err) {
          if (!err.statusCode) throw err;
          return sendError(res, err.message, err.statusCode);
        }
      }
      return sendError(res, `Not found: ${path}`, 404);
    }

    if (path === '/job-materials' && method === 'GET') {
      return send(res, materialSetup(await getSettingsObject()));
    }
    if (path.startsWith('/job-materials/') && method === 'PUT') {
      const materialId = decodeURIComponent(path.split('/')[2] || '').trim();
      const { data: product, error } = await supabase.from('products').select('id').eq('id', materialId).maybeSingle();
      if (error) throw error;
      if (!product) return sendError(res, 'Product not found', 404);
      let entry;
      try { entry = cleanMaterialSetup(body); } catch (err) { return sendError(res, err.message, 400); }
      const setup = materialSetup(await getSettingsObject());
      if (!isAdminRole(user)) entry.packCost = num(setup[materialId]?.packCost);
      await saveSettingsObject({ [MATERIALS_KEY]: { ...setup, [materialId]: entry } });
      return send(res, entry);
    }

    // Saved print jobs, used on orders, quotations and the price calculator.
    if (path === '/job-templates' || path.startsWith('/job-templates/')) {
      if (method === 'GET') return send(res, templatesOf(await getSettingsObject()));
      // Read fresh: a change made from an old copy would drop someone else's saved job.
      const { data, error } = await supabase.from('settings').select('value').eq('key', TEMPLATES_KEY).maybeSingle();
      if (error) throw error;
      const list = templatesOf({ [TEMPLATES_KEY]: data?.value });
      let next;
      if (method === 'POST') {
        if (!isAdminRole(user)) {
          const packPriceOf = await packPrices();
          asArray(body.materials).filter(Boolean).forEach((m) => { m.cost = buyingPrice(m, packPriceOf); });
        }
        try {
          next = addTemplate(list, body, { id: id('job'), by: user.name || user.username }).list;
        } catch (err) { return sendError(res, err.message, err.statusCode || 400); }
      } else if (method === 'DELETE') {
        const templateId = decodeURIComponent(path.split('/')[2] || '');
        next = list.filter((t) => t.id !== templateId);
      } else return sendError(res, 'Method not allowed', 405);
      const saved = await supabase.from('settings').upsert({ key: TEMPLATES_KEY, value: next, updated_at: new Date().toISOString() });
      if (saved.error) throw saved.error;
      clearCache('settings:all');
      return send(res, next);
    }

    if (path === '/pos/register' || path.startsWith('/pos/register/')) {
      const settings = await getSettingsObject();
      const store = (settings.posRegister && typeof settings.posRegister === 'object')
        ? settings.posRegister
        : { current: null, history: [] };
      if (!Array.isArray(store.history)) store.history = [];

      const shiftTotals = async (openedAt) => {
        // Only sales made after this register was opened. Comparing dates alone
        // counted the first shift's sales again in a second shift that day.
        const { data: orders, error: ordersError } = await supabase.from('orders')
          .select('id,order_id,date,created_at,doc_type,total_amount,advance_payment,payment_method,remarks,status')
          .gte('created_at', openedAt);
        if (ordersError) throw ordersError;
        const rows = (orders || []).filter((o) => {
          const dt = String(o.doc_type || '').toLowerCase();
          const pos = dt === 'pos' || /pos\s*sale/i.test(String(o.remarks || ''));
          return pos && !isCancelledStatus(o.status);
        });
        const byMethod = {};
        let sales = 0;
        let cashSales = 0;
        let due = 0;
        rows.forEach((o) => {
          // The drawer holds what was collected, not what was billed.
          const amt = num(o.advance_payment);
          sales += num(o.total_amount);
          due += Math.max(0, num(o.total_amount) - amt);
          if (!(amt > 0)) return;
          const method = String(o.payment_method || '').trim() || (/card/i.test(String(o.remarks || '')) ? 'Card' : 'Cash');
          byMethod[method] = (byMethod[method] || 0) + amt;
          if (/^cash$/i.test(method)) cashSales += amt;
        });
        return { count: rows.length, sales, cashSales, due, byMethod, tickets: rows.map((o) => o.order_id || o.id) };
      };

      // Cash In / Cash Out drawer movements recorded against the current
      // register — kept as a plain list on store.current so they travel
      // with that register into `history` once it's closed.
      const cashMovementTotals = (current) => {
        const transactions = (current && Array.isArray(current.transactions)) ? current.transactions : [];
        let cashIn = 0;
        let cashOut = 0;
        transactions.forEach((t) => {
          const amt = num(t.amount);
          if (t.type === 'in') cashIn += amt;
          else if (t.type === 'out') cashOut += amt;
        });
        return { cashIn, cashOut, net: cashIn - cashOut, transactions };
      };

      if (method === 'GET' && path === '/pos/register') {
        const totals = store.current ? await shiftTotals(store.current.openedAt) : { count: 0, sales: 0, cashSales: 0, byMethod: {} };
        const cashMovements = cashMovementTotals(store.current);
        return send(res, { ...store, totals, cashMovements });
      }
      if (method === 'GET' && path === '/pos/register/x-report') {
        if (!store.current) return sendError(res, 'No open register — X-report requires an open shift', 400);
        const totals = await shiftTotals(store.current.openedAt);
        const openingFloat = num(store.current.openingFloat);
        const cashMovements = cashMovementTotals(store.current);
        return send(res, {
          type: 'X',
          generatedAt: new Date().toISOString(),
          register: store.current,
          totals,
          cashMovements,
          expectedCash: openingFloat + totals.cashSales + cashMovements.net,
          note: 'X-report is a mid-shift snapshot. The drawer stays open (IAS 2 / retail cash control).',
        });
      }
      if (method === 'POST' && path === '/pos/register/open') {
        if (store.current && store.current.status === 'open') {
          return sendError(res, 'Register already open. Close the current shift first.', 400);
        }
        const openingFloat = num(body.openingFloat);
        if (openingFloat < 0) return sendError(res, 'Opening float cannot be negative', 400);
        store.current = {
          id: id('posreg'),
          status: 'open',
          openedAt: new Date().toISOString(),
          openedBy: body.openedBy || userLabel(user),
          openingFloat,
          note: body.note || '',
          transactions: [],
        };
        await saveSettingsObject({ posRegister: store });
        return send(res, { ok: true, current: store.current, history: store.history });
      }
      if (method === 'POST' && (path === '/pos/register/cash-in' || path === '/pos/register/cash-out')) {
        if (!store.current || store.current.status !== 'open') {
          return sendError(res, 'No open register — open a register before recording cash movements', 400);
        }
        const amount = num(body.amount);
        if (!(amount > 0)) return sendError(res, 'Enter a valid amount', 400);
        const reason = String(body.reason || '').trim();
        if (!reason) return sendError(res, 'Reason is required', 400);
        const type = path === '/pos/register/cash-in' ? 'in' : 'out';
        if (type === 'out') {
          const already = cashMovementTotals(store.current);
          const openingFloat = num(store.current.openingFloat);
          const shiftSoFar = await shiftTotals(store.current.openedAt);
          const available = openingFloat + shiftSoFar.cashSales + already.cashIn - already.cashOut;
          if (amount > available) {
            return sendError(res, `Cash out exceeds drawer balance (available: ${available.toFixed(2)})`, 400);
          }
        }
        if (!Array.isArray(store.current.transactions)) store.current.transactions = [];
        const tx = {
          id: id('postx'),
          type,
          amount,
          reason,
          note: body.note || '',
          at: new Date().toISOString(),
          user: body.user || userLabel(user),
          registerId: store.current.id,
        };
        store.current.transactions.push(tx);
        await saveSettingsObject({ posRegister: store });
        return send(res, { ok: true, transaction: tx, current: store.current, cashMovements: cashMovementTotals(store.current) });
      }
      if (method === 'POST' && path === '/pos/register/close') {
        if (!store.current || store.current.status !== 'open') {
          return sendError(res, 'No open register to close', 400);
        }
        const totals = await shiftTotals(store.current.openedAt);
        const cashMovements = cashMovementTotals(store.current);
        if (body.countedCash == null || String(body.countedCash).trim() === '') {
          return sendError(res, 'Count the drawer and enter the cash amount before closing.', 400);
        }
        const countedCash = num(body.countedCash);
        const openingFloat = num(store.current.openingFloat);
        const expectedCash = openingFloat + totals.cashSales + cashMovements.net;
        const variance = Math.round((countedCash - expectedCash) * 100) / 100;
        const closed = {
          ...store.current,
          status: 'closed',
          closedAt: new Date().toISOString(),
          closedBy: body.closedBy || userLabel(user),
          countedCash,
          expectedCash,
          variance,
          totals,
          cashMovements,
          closeNote: body.note || '',
          confirmed: body.confirmed === true,
        };
        store.history = [closed, ...store.history].slice(0, 80);
        store.current = null;
        await saveSettingsObject({ posRegister: store });
        return send(res, { ok: true, closed, history: store.history, current: null });
      }
      return sendError(res, `Not found: ${path}`, 404);
    }

    // Users
    if (path === '/users' || path.startsWith('/users/')) {
      if (!isAdminRole(user)) return sendError(res, 'Only an administrator can manage staff logins.', 403);
      const answer = ({ user: login, ...email }) => send(res, { ...mapUser(login), ...email });
      if (path === '/users' && method === 'GET') {
        return send(res, (await readAll('users')).map(mapUser));
      }
      if (path === '/users' && method === 'POST') return answer(await createLogin(body, await companyDetails()));
      const [, , rawId, action] = path.split('/');
      const uid = decodeURIComponent(rawId || '');
      if (action === 'link' && method === 'POST') return answer(await sendLinkAgain(uid, await companyDetails()));
      if (method === 'PUT') return answer(await changeLogin(uid, body, user, await companyDetails()));
      if (method === 'DELETE') {
        if (uid === String(user.id)) return sendError(res, 'You cannot delete your own login.', 409);
        const { error } = await supabase.from('users').delete().eq('id', uid);
        clearSessionUserCache();
        if (error) throw error;
        return send(res, { success: true });
      }
    }

    // Customers + CRM
    if (path === '/customers' || path.startsWith('/customers/')) {
      if (path === '/customers' && method === 'GET') {
        // Called from 15+ pages (CRM, POS, Orders, Invoices, Quotations,
        // Payments, the sidebar, etc.), and every call fans out into four
        // full-table reads just to compute each customer's running ledger.
        // The result is identical for every authenticated user, so a short
        // shared cache collapses repeated bursts of this four-way fan-out
        // into one. Any write to one of the four tables drops it (db.js).
        const result = await cachedRead('customers:list', async () => {
          const [data, orders, invoices, payments] = await Promise.all([
            dbSelectSafe('customers', CUSTOMER_COLS, newestFirst)
              .then((rows) => withPhotos('customers', rows, photosOf('customers'))),
            dbSelectSafe('orders', LEAN_ORDER_COLS),
            dbSelectSafe('invoices', LEAN_INVOICE_COLS),
            dbSelectSafe('payments', LEAN_PAYMENT_COLS),
          ]);
          const index = buildLedgerIndex(orders, invoices, payments);
          return (data || []).map((c) => attachCustomerLedger(c, orders, invoices, payments, index));
        }, 20000);
        return send(res, result);
      }
      if (path === '/customers' && method === 'POST') {
        const nameNorm = String(body.name || '').toLowerCase().replace(/[\s_-]+/g, '');
        if (nameNorm === 'walkin' || nameNorm === 'walking') return send(res, await ensureWalkIn());
        // Block duplicate registrations instead of silently merging into an
        // existing record — a mistaken re-add should surface as an error the
        // staff member sees immediately, not quietly overwrite someone else's
        // customer record.
        const allCustomers = await readAll('customers', 'id,name,phone');
        const dupe = findDuplicateContact(allCustomers, { name: body.name, phone: body.phone });
        if (dupe) return sendError(res, duplicateContactMessage('Customer', dupe.fields), 409);
        const row = withCustomerPhoto({
          id: id('cust'),
          name: body.name || '',
          phone: body.phone || '',
          email: body.email || '',
          address: body.address || '',
          city: body.city || '',
          notes: body.notes || '',
          in_crm: body.inCrm === true,
          stage: body.inCrm === true ? (body.stage || 'lead') : '',
          stage_updated_at: body.inCrm === true ? new Date().toISOString() : '',
          notify_whatsapp: truthy(body.notifyWhatsApp, true),
          notify_email: truthy(body.notifyEmail, true),
        }, body.photo || body.image || '');
        await dbWrite('customers', row, { mode: 'insert' });
        return send(res, mapCustomer(row));
      }

      const parts = path.split('/').filter(Boolean); // customers, id, ...
      const cid = parts[1];
      if (parts[2] === 'notes') {
        if (!parts[3] && method === 'GET') {
          const { data } = await supabase.from('crm_notes').select('*').eq('customer_id', cid).order('created_at', { ascending: false });
          return send(res, (data || []).map((n) => ({
            id: n.id, customerId: n.customer_id, note: n.note, createdAt: n.created_at, createdBy: n.created_by,
          })));
        }
        if (!parts[3] && method === 'POST') {
          const row = {
            id: id('note'),
            customer_id: cid,
            note: String(body.note || body.text || '').trim(),
            created_at: new Date().toISOString(),
            created_by: userLabel(user),
          };
          if (!row.note) return sendError(res, 'Note text required', 400);
          if (!await loadCustomer(cid)) return sendError(res, 'Customer not found', 404);
          const { error } = await supabase.from('crm_notes').insert(row);
          if (error) throw error;
          return send(res, { id: row.id, customerId: cid, note: row.note, createdAt: row.created_at, createdBy: row.created_by });
        }
        if (parts[3] && method === 'DELETE') {
          const { error } = await supabase.from('crm_notes').delete().eq('id', parts[3]).eq('customer_id', cid);
          if (error) throw error;
          return send(res, { success: true });
        }
      }
      const saveCrm = async (updates) => {
        const { data, error } = await supabase.from('customers').update(updates).eq('id', cid).select('*').maybeSingle();
        if (error) throw error;
        return data ? send(res, mapCustomer(data)) : sendError(res, 'Customer not found', 404);
      };
      if (parts[2] === 'crm' && (method === 'PUT' || method === 'POST')) {
        const enable = !(body.inCrm === false);
        return saveCrm({
          in_crm: enable,
          stage: enable ? (body.stage || 'lead') : '',
          stage_updated_at: enable ? new Date().toISOString() : '',
        });
      }
      if (parts[2] === 'stage' && (method === 'PUT' || method === 'POST')) {
        return saveCrm({ stage: body.stage || 'lead', stage_updated_at: new Date().toISOString(), in_crm: true });
      }
      if (parts[2] === 'block' && method === 'POST') {
        const { data: prev } = await supabase.from('customers').select('*').eq('id', cid).maybeSingle();
        if (!prev) return sendError(res, 'Customer not found', 404);
        if (String(prev.id) === 'cust_walkin') return sendError(res, 'Walk-in customer cannot be blocked', 400);
        const reason = String(body.blockReason || body.reason || '').trim();
        if (!reason) return sendError(res, 'Block reason is required', 400);
        const { error } = await supabase.from('customers').update({
          blocked: true,
          block_reason: reason,
          blocked_at: new Date().toISOString(),
          blocked_by: userLabel(user),
        }).eq('id', cid);
        if (error) throw error;
        const { data } = await supabase.from('customers').select('*').eq('id', cid).maybeSingle();
        return send(res, mapCustomer(data));
      }
      if (parts[2] === 'unblock' && method === 'POST') {
        if (!isAdminRole(user)) return sendError(res, 'Only Admin with Settings access can unblock customers', 403);
        const { error } = await supabase.from('customers').update({
          blocked: false,
          block_reason: '',
          blocked_at: '',
          blocked_by: '',
        }).eq('id', cid);
        if (error) throw error;
        const { data } = await supabase.from('customers').select('*').eq('id', cid).maybeSingle();
        return send(res, mapCustomer(data));
      }
      if (parts[2] === 'payment' && method === 'POST') {
        const { data: customer } = await supabase.from('customers').select('*').eq('id', cid).maybeSingle();
        if (!customer) return sendError(res, 'Customer not found', 404);
        const amount = num(body.amount);
        if (!(amount > 0)) return sendError(res, 'Enter a valid payment amount', 400);
        const result = await applyCustomerReceipt(customer, { ...body, amount }, user);
        const [fresh, orders, invoices, payments] = await Promise.all([
          loadCustomer(cid),
          dbSelectSafe('orders', LEAN_ORDER_COLS),
          dbSelectSafe('invoices', LEAN_INVOICE_COLS),
          dbSelectSafe('payments', LEAN_PAYMENT_COLS),
        ]);
        return send(res, {
          ...result,
          customer: attachCustomerLedger(fresh || customer, orders || [], invoices || [], payments || []),
        });
      }
      if (parts[2] === 'refund' && method === 'POST') {
        if (!isAdminRole(user)) return sendError(res, 'Only an administrator can return customer credit.', 403);
        const customer = await loadCustomer(cid);
        if (!customer) return sendError(res, 'Customer not found', 404);
        return send(res, { payment: mapPayment(await refundCredit(customer, body, user)) });
      }
      if (parts[2] === 'allocate' && method === 'POST') {
        const { data: customer } = await supabase.from('customers').select('*').eq('id', cid).maybeSingle();
        if (!customer) return sendError(res, 'Customer not found', 404);
        const allocations = (Array.isArray(body.allocations) ? body.allocations : [])
          .map((item) => ({ invoiceId: item.invoiceId || item.invoice_id, amount: num(item.amount) }))
          .filter((item) => item.amount > 0);
        if (!allocations.length) return sendError(res, 'Select at least one invoice to allocate', 400);
        const { data: payment } = body.paymentId
          ? await supabase.from('payments').select('*').eq('id', body.paymentId).maybeSingle()
          : { data: null };
        if (body.paymentId && !payment) return sendError(res, 'Payment not found', 404);
        if (payment && (String(payment.customer_id || '') !== String(cid)
          || payment.type !== 'inflow' || payment.category !== 'Customer Credit')) {
          return sendError(res, 'Select an unallocated receipt belonging to this customer', 400);
        }
        const remainingStart = payment ? num(payment.balance_due != null ? payment.balance_due : payment.amount) : num(customer.credit_balance);
        const wanted = allocations.reduce((sum, item) => sum + item.amount, 0);
        if (wanted > remainingStart + 0.009) return sendError(res, 'Allocated amount exceeds available payment', 400);
        const invoiceIds = allocations.map((item) => item.invoiceId);
        if (invoiceIds.some((invoiceId) => !invoiceId) || new Set(invoiceIds).size !== invoiceIds.length) {
          return sendError(res, 'Select each invoice once', 400);
        }
        const { data: invoiceRows, error: invoiceError } = await supabase.from('invoices').select('*')
          .eq('customer_id', cid).in('id', invoiceIds);
        if (invoiceError) throw invoiceError;
        if (invoiceRows.length !== invoiceIds.length) return sendError(res, 'All invoices must belong to this customer', 400);
        const invoicesById = new Map(invoiceRows.map((invoice) => [String(invoice.id), invoice]));
        const results = [];
        let remaining = remainingStart;
        for (const item of allocations) {
          const inv = invoicesById.get(String(item.invoiceId));
          const due = invoiceRemaining(inv);
          const use = Math.min(item.amount, due, remaining);
          if (!(use > 0)) continue;
          const history = Array.isArray(inv.payment_history) ? [...inv.payment_history] : [];
          const payId = id('pay');
          history.push({
            id: payId,
            date: today(),
            amount: use,
            applied: use,
            extra: 0,
            method: (payment && payment.method) || 'Advance',
            notes: `Allocated from unallocated payment${payment ? ` ${payment.id}` : ''}`,
            locked: true,
          });
          const allocated = await saveInvoiceMoney(inv, { paid: num(inv.paid) + use, history, creditDelta: -use });
          await syncLinkedOrderBalances(allocated, inv);
          remaining -= use;
          results.push({ invoiceId: inv.id, invoiceNo: inv.invoice_no, allocated: use });
        }
        if (payment) {
          await supabase.from('payments').update({
            balance_due: remaining,
            notes: `${payment.notes || 'Unallocated customer payment'} · allocated ${Number(remainingStart - remaining).toFixed(0)}`,
          }).eq('id', payment.id);
        }
        const creditAfter = num((await loadCustomer(cid))?.credit_balance);
        return send(res, {
          ok: true,
          allocations: results,
          remaining,
          creditBalance: creditAfter,
        });
      }
      if (parts[2] === 'ledger' && method === 'GET') {
        const { data: customer } = await supabase.from('customers').select('*').eq('id', cid).maybeSingle();
        if (!customer) return sendError(res, 'Customer not found', 404);
        const [orders, invoices, payments] = await Promise.all([
          dbSelectSafe('orders', LEAN_ORDER_COLS),
          dbSelectSafe('invoices', '*'),
          dbSelectSafe('payments', LEAN_PAYMENT_COLS),
        ]);
        const theirs = (row) => belongsToCustomer(row, customer);
        const relatedOrders = (orders || []).filter((o) => !isQuotation(o) && theirs(o));
        const relatedInvoices = (invoices || []).filter(theirs);
        const relatedPayments = (payments || []).filter(theirs);
        const led = computeCustomerLedger(customer, orders || [], invoices || [], payments || []);
        return send(res, {
          customer: attachCustomerLedger(customer, orders || [], invoices || [], payments || []),
          invoices: relatedInvoices.map(mapInvoice),
          orders: relatedOrders.map(mapOrder),
          payments: relatedPayments.map(mapPayment),
          ...led,
        });
      }
      if (method === 'GET') {
        const { data } = await supabase.from('customers').select('*').eq('id', cid).maybeSingle();
        if (!data) return sendError(res, 'Customer not found', 404);
        const [orders, invoices, payments] = await Promise.all([
          dbSelectSafe('orders', LEAN_ORDER_COLS),
          dbSelectSafe('invoices', LEAN_INVOICE_COLS),
          dbSelectSafe('payments', LEAN_PAYMENT_COLS),
        ]);
        return send(res, attachCustomerLedger(data, orders || [], invoices || [], payments || []));
      }
      if (method === 'PUT') {
        const { data: prev } = await supabase.from('customers').select('*').eq('id', cid).maybeSingle();
        if (!prev) return sendError(res, 'Customer not found', 404);
        // Bills are also found by phone, so two customers with one number would both show the same balance.
        if (normPhone(body.phone) && normPhone(body.phone) !== normPhone(prev.phone)) {
          const others = (await readAll('customers', 'id,name,phone')).filter((row) => String(row.id) !== String(cid));
          const same = findDuplicateContact(others, { phone: body.phone });
          if (same) return sendError(res, `This number is already saved for ${same.row.name || 'another customer'}.`, 409);
        }
        const updates = {
          name: body.name,
          phone: body.phone,
          email: body.email,
          address: body.address,
          city: body.city,
          notes: body.notes,
          notify_whatsapp: body.notifyWhatsApp,
          notify_email: body.notifyEmail,
        };
        if (body.inCrm != null) updates.in_crm = !!body.inCrm;
        if (body.stage != null) updates.stage = body.stage;
        Object.keys(updates).forEach((k) => updates[k] === undefined && delete updates[k]);
        const photoVal = body.photo != null ? body.photo : (body.image != null ? body.image : customerPhoto(prev));
        const packed = withCustomerPhoto(
          { notes: updates.notes != null ? updates.notes : prev.notes },
          photoVal,
        );
        updates.notes = packed.notes;
        updates.photo = packed.photo;
        updates.image = packed.image;
        await dbWrite('customers', updates, { mode: 'update', id: cid });
        const { data } = await supabase.from('customers').select('*').eq('id', cid).maybeSingle();
        return send(res, mapCustomer(data));
      }
      if (parts[2] === 'portal-password' && method === 'POST') {
        if (!isAdminRole(user)) return sendError(res, 'Only an administrator can set a website password.', 403);
        const customer = await loadCustomer(cid);
        if (!customer) return sendError(res, 'Customer not found', 404);
        const password = String(body.password || '');
        if (password.length < 6) return sendError(res, 'Password must be at least 6 characters', 400);
        await savePortalPassword(customer, password);
        return send(res, { ok: true });
      }
      if (method === 'DELETE') {
        const customer = await loadCustomer(cid);
        if (!customer) return sendError(res, 'Customer not found', 404);
        if (await customerHasHistory(customer)) {
          return sendError(res, 'This customer has orders, invoices or payments, so the record must stay. Block the customer instead.', 409);
        }
        const { error } = await supabase.from('customers').delete().eq('id', cid);
        if (error) throw error;
        return send(res, { success: true });
      }
    }

    // Generic collection helper
    async function handleCollection(table, base, mapper, toRow) {
      if (path === base && method === 'GET') {
        return send(res, (await readAll(table, '*', newestFirst)).map(mapper));
      }
      if (path === base && method === 'POST') {
        const row = toRow(body);
        await dbWrite(table, row, { mode: 'insert' });
        return send(res, mapper(row));
      }
      const rid = path.split('/')[2];
      if (method === 'GET') {
        const { data } = await supabase.from(table).select('*').eq('id', rid).maybeSingle();
        if (!data) return sendError(res, 'Not found', 404);
        return send(res, mapper(data));
      }
      if (method === 'PUT') {
        const row = toRow(body, rid);
        delete row.id;
        await dbWrite(table, row, { mode: 'update', id: rid });
        const { data } = await supabase.from(table).select('*').eq('id', rid).maybeSingle();
        return send(res, mapper(data));
      }
      if (method === 'DELETE') {
        const { error } = await supabase.from(table).delete().eq('id', rid);
        if (error) throw error;
        return send(res, { success: true });
      }
      return null;
    }

    if (path === '/agreements' || path.startsWith('/agreements/')) {
      if (!canUse(sanitizeUser(user), 'hr')) return sendError(res, 'You do not have access to HR.', 403);
      if (path === '/agreements' && method === 'GET') return send(res, await agreementStates());
      if (path === '/agreements/letter') {
        if (method === 'GET') return send(res, await letterText());
        if (!isAdminRole(user)) return sendError(res, 'Only an admin can change the agreement letter.', 403);
        if (method === 'PUT') return send(res, await saveLetterText(body.text));
      }
      const [, , rawId, action] = path.split('/');
      const employeeId = decodeURIComponent(rawId || '');
      if (action === 'send' && method === 'POST') return send(res, await sendAgreementTo(employeeId, await companyDetails()));
      if (!action && method === 'GET') {
        const copy = await signedCopy(employeeId);
        return copy ? send(res, copy) : sendError(res, 'This employee has not signed yet.', 404);
      }
      return sendError(res, 'Not found', 404);
    }

    if (path === '/employees' || path.startsWith('/employees/')) {
      if (!canUse(sanitizeUser(user), 'hr')) {
        if (method !== 'GET') return sendError(res, 'You do not have access to HR.', 403);
        // Other screens only need to know who works here, such as to give someone a task.
        const rows = (await readAll('employees')).map(mapEmployee)
          .map(({ id: empId, name, role, designation, department, status }) => ({ id: empId, name, role, designation, department, status }));
        if (path === '/employees') return send(res, rows);
        const one = rows.find((row) => String(row.id) === decodeURIComponent(path.split('/')[2]));
        return one ? send(res, one) : sendError(res, 'Not found', 404);
      }
      const empId = decodeURIComponent(path.split('/')[2] || '');
      if (method === 'PUT' && path.split('/')[3] === 'active') {
        return send(res, mapEmployee(await setEmployeeActive(empId, body.active === true, user)));
      }
      if (empId && ['PUT', 'DELETE'].includes(method)) {
        const updateLogin = await checkEmployeeChange(empId, method, body, user);
        if (updateLogin) await updateLogin();
      }
      const employeeRow = (b, rid) => {
        const packed = withCustomerPhoto({ notes: b.notes || '' }, b.photo != null ? b.photo : (b.image || ''));
        return {
          id: rid || b.id || id('emp'),
          employee_code: b.employeeCode || b.employee_code || '',
          name: b.name || '',
          phone: b.phone || '',
          email: b.email || '',
          cnic: b.cnic || '',
          role: b.role || 'Staff',
          designation: b.designation || '',
          department: b.department || 'General',
          join_date: b.joinDate || b.join_date || '',
          end_date: b.endDate || b.end_date || '',
          valid_from: b.validFrom || b.valid_from || '',
          valid_until: b.validUntil || b.valid_until || '',
          salary: num(b.salary),
          status: b.status || 'Active',
          address: b.address || '',
          city: b.city || '',
          emergency_contact: b.emergencyContact || b.emergency_contact || '',
          emergency_phone: b.emergencyPhone || b.emergency_phone || '',
          notes: packed.notes,
          photo: packed.photo || '',
          image: packed.image || '',
        };
      };
      // A new employee, or one whose email is new, gets the agreement letter at once.
      if ((path === '/employees' && method === 'POST') || (empId && method === 'PUT')) {
        const row = employeeRow(body, empId);
        let before = null;
        if (empId) {
          const found = await supabase.from('employees').select('id,email').eq('id', empId).maybeSingle();
          if (found.error) throw found.error;
          if (!found.data) return sendError(res, 'Not found', 404);
          before = found.data;
          const { id: _id, ...changes } = row;
          await dbWrite('employees', changes, { mode: 'update', id: empId });
          // Their status decides whether their login works.
          clearSessionUserCache();
          clearCache('lab:people');
        } else await dbWrite('employees', row, { mode: 'insert' });
        const { data: saved, error } = await supabase.from('employees').select('*').eq('id', row.id).maybeSingle();
        if (error) throw error;
        const sameEmail = String(before?.email || '').trim().toLowerCase() === String(saved.email || '').trim().toLowerCase();
        let agreement = null;
        if (isEmail(saved.email) && !sameEmail && !hasLeft(saved)) {
          const { data: logins, error: loginError } = await supabase.from('users').select('id,status').eq('employee_id', saved.id);
          if (loginError) throw loginError;
          // Whoever signs in already is not asked again because of a new address.
          if (!(logins || []).some(isActiveUser) && !await isSigned(saved.id)) agreement = await sendAgreement(saved, await companyDetails());
        }
        return send(res, { ...mapEmployee(saved), agreement });
      }
      const done = await handleCollection('employees', '/employees', mapEmployee, employeeRow);
      if (done !== null) return done;
    }

    if (path === '/products' || path.startsWith('/products/')) {
      if (path === '/products/inventory' && method === 'GET') {
        const products = await cachedRead('products:inventory', async () => {
          const data = await readAll('products', 'id,name,category,product_type,track_inventory,stock,variations');
          return data.map((row) => {
            const { id, name, category, productType, trackInventory, stock, variations } = mapProduct(row);
            return { id, name, category, productType, trackInventory, stock, variations };
          });
        }, 10000);
        return send(res, products);
      }
      if (path === '/products' && method === 'GET') {
        // Fetched from more than a dozen pages — POS, Orders, Invoices,
        // Purchases, Inventory, Quotations, the sidebar, etc. — often
        // several times a minute across different staff sessions, and the
        // response (including embedded base64 images, capped at ~220KB per
        // product) is identical for every authenticated user. getProductsRaw
        // shares one short-lived cached read with the public catalog feed
        // below instead of each re-querying the same table separately.
        const products = await withCosts((await getProductsRaw()).map(mapProduct));
        // Order and invoice forms only need names and prices, not embedded photos.
        if (req.query.photos === '0') {
          return send(res, products.map((product) => ({ ...product, image: '', photo: '', images: [] })));
        }
        return send(res, products);
      }
      // Tells staff that a price is too low, without telling them the cost.
      if (path === '/products/price-check' && method === 'POST') {
        const cost = (await loadPurchasePrices())[String(body.productId || '')];
        return send(res, { tooLow: cost > 0 && num(body.price) > 0 && num(body.price) <= cost });
      }
      if (path === '/products/fill-purchase-prices' && method === 'POST') {
        if (!isAdminRole(user)) return sendError(res, 'Only an admin can fill the purchase prices.', 403);
        return send(res, { filled: await fillMissingPurchasePrices() });
      }
      if (path === '/products/publish-website' && (method === 'POST' || method === 'PUT')) {
        const data = await readAll('products');
        const sync = await syncWebsiteCatalogFlags(data || []);
        const products = (data || []).map(mapProduct).filter((p) => isListedOnWebsite(p));
        return send(res, { ...sync, count: products.length, products });
      }
      if (body.replaceMedia === true) {
        if (!Array.isArray(body.images) || body.images.length > 8 || body.images.some((src) => {
          try {
            const url = new URL(src);
            return typeof src !== 'string' || src.length > 4096 || !['http:', 'https:'].includes(url.protocol) || url.username || url.password;
          } catch {
            return true;
          }
        })) return sendError(res, 'Provide up to eight valid media links.', 400);
      }
      if (path === '/products' && method === 'POST') {
        const repeated = await savedAlready('products', body.id);
        if (repeated) return send(res, await withCosts(mapProduct(repeated)));
        const row = preserveProductStock({ ...productFromBody(body), variations: variationRowsFromBody(body) }, null, {
          allowManualStock: await allowManualInventoryStock(),
        });
        if (!row.id) row.id = id('prod');
        await saveProductRow(row, { mode: 'insert', replaceMedia: body.replaceMedia === true });
        const { data: created } = await supabase.from('products').select('*').eq('id', row.id).maybeSingle();
        await syncWebsiteCatalogFlags(created ? [created] : [row]);
        await saveProductCost(row.id, body, user);
        return send(res, await withCosts(mapProduct(created || row)));
      }
      const rid = decodeURIComponent(String(path.split('/')[2] || '').trim());
      if (!rid) return sendError(res, 'Product id required', 400);
      if (path.split('/')[3] === 'variations' && (method === 'PUT' || method === 'PATCH' || method === 'POST')) {
        const { data: existing } = await supabase.from('products').select('*').eq('id', rid).maybeSingle();
        if (!existing) return sendError(res, 'Not found', 404);
        const variations = variationRowsFromBody(body, asArray(existing.variations));
        const locked = preserveProductStock({ ...existing, variations }, existing, {
          allowManualStock: await allowManualInventoryStock(),
        }).variations;
        const { error } = await supabase.from('products').update({ variations: locked }).eq('id', rid);
        if (error) throw error;
        const { data } = await supabase.from('products').select('*').eq('id', rid).maybeSingle();
        await syncWebsiteCatalogFlags(data ? [data] : [existing]);
        return send(res, mapProduct(data || { ...existing, variations: locked }));
      }
      if (method === 'GET') {
        const { data } = await supabase.from('products').select('*').eq('id', rid).maybeSingle();
        if (!data) return sendError(res, 'Not found', 404);
        return send(res, await withCosts(mapProduct(data)));
      }
      if (method === 'PUT' || method === 'PATCH') {
        const { data: existing } = await supabase.from('products').select('*').eq('id', rid).maybeSingle();
        if (!existing) return sendError(res, 'Not found', 404);
        const savedRows = asArray(existing.variations);
        const sendsChoices = body.optionGroups != null || body.variations != null;
        const row = preserveProductStock({
          ...productFromBody(withSavedProduct(body, existing), rid),
          variations: sendsChoices ? variationRowsFromBody(body, savedRows) : savedRows,
        }, existing, { allowManualStock: await allowManualInventoryStock() });
        delete row.id;
        const sendsPhotos = ['images', 'gallery', 'image', 'photo'].some((key) => body[key] != null);
        if (body.replaceMedia === true) {
          if (Object.hasOwn(existing, 'image')) row.image = '';
          if (Object.hasOwn(existing, 'photo')) row.photo = '';
        }
        if (body.replaceMedia === false || !sendsPhotos) {
          delete row.images;
          await dbWrite('products', row, { mode: 'update', id: rid });
        } else {
          await saveProductRow(row, { mode: 'update', id: rid, replaceMedia: body.replaceMedia === true });
        }
        const { data } = await supabase.from('products').select('*').eq('id', rid).maybeSingle();
        await syncWebsiteCatalogFlags(data ? [data] : [{ ...row, id: rid }]);
        await saveProductCost(rid, body, user);
        const product = await withCosts(mapProduct(data || row));
        // The product itself is saved by now, so a problem here is told, not thrown.
        const renamed = await renameProductEverywhere(rid, existing.name, row.name).catch((err) => {
          console.error('product rename', dbErrorMessage(err));
          return { failed: true };
        });
        return send(res, { ...product, renamed });
      }
      if (method === 'DELETE') {
        const use = await openUseOfProduct(rid);
        if (use) return sendError(res, `This product is on ${use}, which is not finished yet. Finish or cancel it first.`, 409);
        const { error } = await supabase.from('products').delete().eq('id', rid);
        if (error) throw error;
        return send(res, { success: true });
      }
      return sendError(res, `Not found: ${path}`, 404);
    }

    if (path === '/vendors' || path.startsWith('/vendors/')) {
      const account = path.match(/^\/vendors\/([^/]+)\/statement$/);
      if (account && method === 'GET') {
        if (!['vendors', 'purchases', 'accounts'].some((key) => canUse(sanitizeUser(user), key))) return sendError(res, 'You do not have access to vendor accounts.', 403);
        const [{ vendor, ...statement }, accountPaymentsEnabled] = await Promise.all([vendorStatement(decodeURIComponent(account[1])), accountPaymentsReady()]);
        return send(res, { accountPaymentsEnabled, vendor: mapVendor({ ...vendor, outstanding_balance: statement.payable }), ...statement });
      }
      const vendorPayment = path.match(/^\/vendors\/([^/]+)\/(payables|pay)$/);
      if (vendorPayment) {
        if (!canRecordVendorPayment(user)) return sendError(res, 'You do not have permission to record vendor payments', 403);
        const vendorId = decodeURIComponent(vendorPayment[1]);
        if (method === 'GET' && vendorPayment[2] === 'payables') return send(res, { purchases: await vendorBills(vendorId) });
        if (method === 'POST' && vendorPayment[2] === 'pay') {
          if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(body.requestId || '')
            || !Number.isSafeInteger(body.amountCents) || body.amountCents <= 0
            || !/^\d{4}-\d{2}-\d{2}$/.test(body.date || '')
            || typeof body.method !== 'string' || !body.method.trim() || body.method.trim().length > 100
            || !Array.isArray(body.allocations) || !body.allocations.length) {
            return sendError(res, 'Enter a valid payment amount, date and method', 400);
          }
          if (!await accountPaymentsReady()) return sendError(res, 'Vendor payment service is not ready', 503);
          const payment = await payVendor({
            vendorId,
            requestId: body.requestId,
            amountCents: body.amountCents,
            date: body.date,
            method: body.method.trim(),
            notes: String(body.notes || '').trim().slice(0, 2000),
            allocations: body.allocations,
          });
          return send(res, {
            payment: mapPayment(payment),
            allocations: payment.vendor_allocations,
            whatsapp: await notifyVendorPayment(payment, getSettingsObject),
          });
        }
        return sendError(res, 'Not found', 404);
      }
      if (method === 'GET' && path === '/vendors') {
        const vendors = await dbSelect('vendors', '*', (query) => query.order('created_at', { ascending: false }));
        return send(res, await loadVendorPayables(vendors));
      }
      if (method === 'GET' && /^\/vendors\/[^/]+$/.test(path)) {
        const vid = decodeURIComponent(path.split('/')[2]);
        const vendors = await loadVendorPayables(await dbSelect('vendors', '*'));
        const vendor = vendors.find((row) => row.id === vid);
        return vendor ? send(res, vendor) : sendError(res, 'Not found', 404);
      }
      if (method === 'POST' && path === '/vendors') {
        const repeated = await savedAlready('vendors', body.id);
        if (repeated) return send(res, mapVendor(repeated));
        const allVendors = await readAll('vendors', 'id,name,phone');
        const dupe = findDuplicateContact(allVendors, { name: body.name, phone: body.phone });
        if (dupe) return sendError(res, duplicateContactMessage('Vendor', dupe.fields), 409);
      }
      if (method === 'DELETE') {
        const vid = decodeURIComponent(path.split('/')[2] || '');
        const [bills, payments] = await Promise.all([
          supabase.from('purchases').select('id').eq('vendor_id', vid).limit(1),
          supabase.from('payments').select('id').eq('customer_id', vid).limit(1),
        ]);
        if (bills.error || payments.error) throw bills.error || payments.error;
        if (bills.data.length || payments.data.length) {
          return sendError(res, 'This vendor has purchase orders or payments, so it cannot be deleted.', 409);
        }
      }
      const done = await handleCollection('vendors', '/vendors', mapVendor, (b, rid) => ({
        id: rid || b.id || id('vend'),
        name: b.name || '',
        phone: b.phone || '',
        email: b.email || '',
        address: b.address || '',
        notes: b.notes || '',
        contact_person: b.contactPerson || '',
        category: b.category || '',
        payment_terms: b.paymentTerms || '',
        tax_id: b.taxId || '',
      }));
      if (done !== null) return done;
    }

    if (path === '/purchases' || path.startsWith('/purchases/')) {
      const payMatch = path.match(/^\/purchases\/([^/]+)\/pay$/);
      if (payMatch && method === 'POST') {
        const pid = decodeURIComponent(payMatch[1]);
        const amount = num(body.amount);
        if (!(amount > 0)) return sendError(res, 'Enter a valid payment amount', 400);
        const requestId = String(body.requestId || '');
        if (requestId && !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(requestId)) {
          return sendError(res, 'Invalid payment reference', 400);
        }
        const data = await payPurchase({
          purchaseId: pid,
          paymentId: requestId ? `pay_po_${requestId}` : id('pay'),
          amount,
          date: body.date,
          method: body.method,
          notes: body.notes,
        });
        return send(res, {
          purchase: mapPurchase(data.purchase),
          payment: mapPayment(data.payment),
          whatsapp: await notifyVendorPayment(data.payment, getSettingsObject),
        });
      }
      if (path === '/purchases' && method === 'POST') {
        const repeated = await savedAlready('purchases', body.id);
        if (repeated) return send(res, mapPurchase(repeated));
        const row = purchaseFromBody(body);
        row.items = linesToSave(row.items);
        // Money is entered as a payment on the saved bill, never typed into it.
        row.paid_amount = 0;
        const linkedOrderReady = await savePurchase(null, row, user);
        return send(res, { ...mapPurchase(row), linkedOrderReady });
      }
      if (path === '/purchases' && method === 'GET') return send(res, (await listPurchases()).map(mapPurchase));
      const purId = path.split('/')[2];
      if (purId && method === 'GET') {
        const { data, error } = await supabase.from('purchases').select('*').eq('id', purId).maybeSingle();
        if (error) throw error;
        if (!data) return sendError(res, 'Not found', 404);
        const vendor = await vendorOf(data);
        return send(res, { ...mapPurchase(data), items: linesOf(data), vendorPhone: vendor?.phone || '', vendorAddress: vendor?.address || '' });
      }
      if (isJobBill(purId) && (method === 'PUT' || method === 'DELETE')) {
        const { data: jobBill } = await supabase.from('purchases').select('*').eq('id', purId).maybeSingle();
        if (jobBill && await loadOrderByRef(jobBill.linked_order_id)) {
          return sendError(res, `This bill comes from the services on order ${jobBill.linked_order_id}. Change it in that order.`, 409);
        }
      }
      if (purId && method === 'PUT') {
        const { data: existing } = await supabase.from('purchases').select('*').eq('id', purId).maybeSingle();
        if (!existing) return sendError(res, 'Not found', 404);
        const row = purchaseFromBody(body, purId);
        delete row.id;
        row.items = linesToSave(row.items, existing.items);
        assertPaidStays(existing, row);
        // The page may be older than the last payment, so the paid amount is never taken from it.
        delete row.paid_amount;
        const linkedOrderReady = await savePurchase(existing, row, user);
        const { data } = await supabase.from('purchases').select('*').eq('id', purId).maybeSingle();
        return send(res, { ...mapPurchase(data || { ...existing, ...row }), linkedOrderReady });
      }
      if (purId && method === 'DELETE') {
        const { data: existing } = await supabase.from('purchases').select('*').eq('id', purId).maybeSingle();
        if (!existing) return sendError(res, 'Not found', 404);
        assertPaidStays(existing, null);
        const { error } = await supabase.from('purchases').delete().eq('id', purId);
        if (error) throw error;
        if (isReceivedPurchaseStatus(existing.status) && purchaseHasStockApplied(existing)) {
          await movePurchaseStock([], existing.items);
        }
        return send(res, { success: true });
      }
      return sendError(res, `Not found: ${path}`, 404);
    }

    if (path === '/expenses' || path.startsWith('/expenses/')) {
      const expParts = path.split('/').filter(Boolean);
      if (expParts[2] === 'approve' && method === 'POST') {
        if (!isAdminRole(user)) return sendError(res, 'Only Admin with Settings access can approve expenses', 403);
        const { data: prev } = await supabase.from('expenses').select('*').eq('id', expParts[1]).maybeSingle();
        if (!prev) return sendError(res, 'Expense not found', 404);
        const reject = body.approved === false || String(body.action || '').toLowerCase() === 'reject';
        await supabase.from('expenses').update({
          approved: !reject,
          approved_by: userLabel(user),
          approved_at: `${today()} ${nowTime()}`,
        }).eq('id', prev.id);
        const { data } = await supabase.from('expenses').select('*').eq('id', prev.id).maybeSingle();
        return send(res, mapExpense(data));
      }
      if (method === 'PUT' || method === 'DELETE') {
        const { data: saved, error } = await supabase.from('expenses').select('*').eq('id', expParts[1]).maybeSingle();
        if (error) throw error;
        if (!saved) return sendError(res, 'Expense not found', 404);
        if (String(saved.id).startsWith(PAYMENT_EXPENSE)) {
          return sendError(res, 'This expense belongs to a Money Out entry. Change or delete it in Payments.', 409);
        }
        if (expenseIsApproved(saved) && !isAdminRole(user)) {
          return sendError(res, 'An approved expense can only be changed by an administrator.', 403);
        }
      }
      if ((method === 'PUT' || path === '/expenses') && method !== 'GET' && !(num(body.amount) > 0)) {
        return sendError(res, 'Enter an amount above 0.', 400);
      }
      if (path === '/expenses' && method === 'POST') {
        const admin = isAdminRole(user);
        const row = {
          id: id('exp'),
          date: body.date || today(),
          category: body.category || '',
          amount: num(body.amount),
          description: body.description || '',
          payment_method: body.paymentMethod || body.method || '',
          paid_to: body.paidTo || '',
          notes: body.notes || '',
          approved: admin,
          approved_by: admin ? userLabel(user) : '',
          approved_at: admin ? `${today()} ${nowTime()}` : '',
        };
        const { error: expenseError } = await supabase.from('expenses').insert(row);
        if (expenseError) throw expenseError;
        return send(res, mapExpense(row));
      }
      const done = await handleCollection('expenses', '/expenses', mapExpense, (b, rid) => ({
        id: rid || b.id || id('exp'),
        date: b.date || today(),
        category: b.category || '',
        amount: num(b.amount),
        description: b.description || '',
        payment_method: b.paymentMethod || b.method || '',
        paid_to: b.paidTo || '',
        notes: b.notes || '',
      }));
      if (done !== null) return done;
    }

    if (path === '/payments' || path.startsWith('/payments/')) {
      const ledgerId = path.split('/')[2] || body.id;
      if (method !== 'GET' && path.split('/')[3] !== 'cancel' && /^vpay_/i.test(String(ledgerId || ''))) {
        return sendError(res, 'This payment settles purchase orders. Cancel it with a reason and enter the correct one.', 409);
      }
      const paymentRow = (b, rid) => ({
        id: rid || b.id || id('pay'),
        date: b.date || today(),
        type: b.type || 'inflow',
        category: b.category || '',
        ref_id: b.refId || b.reference || '',
        customer_name: b.customerName || b.party || '',
        customer_id: b.customerId || '',
        party_phone: b.partyPhone || b.phone || b.customerPhone || '',
        amount: num(b.amount),
        method: b.method || '',
        notes: b.notes || '',
        balance_due: num(b.balanceDue),
        total_amount: num(b.totalAmount),
      });

      if (method === 'POST' && path === '/payments' && body.vendorBill === true
        && body.type === 'outflow' && body.category === 'Purchase Payment' && num(body.amount) > 0) {
        const { payment } = await payPurchase({
          purchaseId: String(body.refId || ''), paymentId: id('pay'),
          amount: body.amount, date: body.date, method: body.method, notes: body.notes,
        });
        return send(res, { ...mapPayment(payment), whatsapp: await notifyVendorPayment(payment, getSettingsObject) });
      }
      if (path === '/payments/mismatches' && method === 'GET') {
        if (!isAdminRole(user)) return sendError(res, 'Only an administrator can review payment differences.', 403);
        return send(res, await listMismatches());
      }
      if (path.split('/')[3] === 'cancel' && method === 'POST') {
        if (!isAdminRole(user)) return sendError(res, 'Only an administrator can cancel a payment.', 403);
        const result = await cancelPayment(ledgerId, body.reason, user);
        return send(res, { payment: mapPayment(result.payment), reversal: mapPayment(result.reversal) });
      }
      if (method === 'PUT' || method === 'DELETE') {
        const { data: saved, error } = await supabase.from('payments').select('*').eq('id', ledgerId).maybeSingle();
        if (error) throw error;
        if (!saved) return sendError(res, 'Payment not found', 404);
        if (await isLinkedPayment(saved)) {
          return sendError(res, 'This payment is linked to an order, invoice, vendor bill or customer credit. Cancel it with a reason and enter the correct one.', 409);
        }
        if (method === 'PUT' && !(num(body.amount) > 0)) return sendError(res, 'Enter an amount above 0.', 400);
        const expense = isOutflow(saved) ? await findExpenseOfPayment(saved) : null;
        if (method === 'DELETE') {
          const { error: deleteError } = await supabase.from('payments').delete().eq('id', saved.id);
          if (deleteError) throw deleteError;
          if (expense) {
            const { error: expenseError } = await supabase.from('expenses').delete().eq('id', expense.id);
            if (expenseError) throw expenseError;
          }
          return send(res, { success: true });
        }
        const next = { ...saved, ...paymentRow(body, saved.id) };
        await dbWrite('payments', paymentRow(body, saved.id), { mode: 'update', id: saved.id });
        if (expense && (!isOutflow(next) || NOT_AN_EXPENSE.includes(next.category))) {
          const { error: expenseError } = await supabase.from('expenses').delete().eq('id', expense.id);
          if (expenseError) throw expenseError;
        } else if (expense) {
          const { date, category, amount, description, payment_method, paid_to, notes } = expenseOfPayment(next, user);
          const { error: expenseError } = await supabase.from('expenses')
            .update({ date, category, amount, description, payment_method, paid_to, notes }).eq('id', expense.id);
          if (expenseError) throw expenseError;
        }
        return send(res, mapPayment(next));
      }
      if (method === 'POST' && path === '/payments') {
        if (!(num(body.amount) > 0)) return sendError(res, 'Enter an amount above 0.', 400);
        const row = paymentRow(body);
        const payer = !isOutflow(row) && row.category === 'Invoice Payment' && row.customer_id !== 'cust_walkin'
          ? await loadCustomer(row.customer_id) : null;
        if (payer) {
          // Money from a customer always lowers what that customer owes: oldest bills first, the rest is credit.
          const receipt = await applyCustomerReceipt(payer, body, user);
          return send(res, {
            ...receipt.payment, amount: num(body.amount), extra: receipt.extra, allocations: receipt.allocations,
          });
        }
        await dbWrite('payments', row, { mode: 'insert' });
        let expenseNotice = '';
        if (body.recordExpense === true && isOutflow(row) && !NOT_AN_EXPENSE.includes(row.category)) {
          const { error: expenseError } = await supabase.from('expenses').insert(expenseOfPayment(row, user));
          if (expenseError) {
            console.error('payment expense', dbErrorMessage(expenseError));
            expenseNotice = 'The payment was saved, but not its expense. Add it on the Expenses page.';
          } else expenseNotice = isAdminRole(user) ? 'Also recorded in Expenses.' : 'Also sent to Expenses, waiting for approval.';
        }
        return send(res, { ...mapPayment(row), expenseNotice });
      }
      const done = await handleCollection('payments', '/payments', mapPayment, paymentRow);
      if (done !== null) return done;
    }

    // Orders
    /** Says who has a new order. The order is saved already, so a problem here is only a notice. */
    async function giveNewOrder(order, chosen) {
      try {
        const names = await assignNewOrder(order, user, chosen);
        if (names) order.assigned_designer = names;
        return '';
      } catch (err) {
        console.error('lab assignment', dbErrorMessage(err));
        return 'The order is saved, but it is not given to anyone yet. An admin can do that in Printing Lab.';
      }
    }

    if (path === '/orders') {
      if (method === 'GET') {
        const [data, invoices] = await Promise.all([
          readAll('orders', '*', newestFirst),
          readAll('invoices', 'id,order_id,order_ids,invoice_no,status'),
        ]);
        const list = data.filter((o) => String(o.doc_type || 'Order').toLowerCase() !== 'quotation');
        return send(res, list.map((o) => {
          const api = mapOrder(o);
          const keys = [api.orderId, api.id].filter(Boolean).map(String);
          const inv = (invoices || []).find((row) => {
            if (isCancelledStatus(row.status)) return false;
            const ids = collectOrderIds({}, row);
            return keys.some((k) => ids.includes(k) || String(row.order_id) === k);
          });
          api.invoiceId = inv ? (inv.id || '') : '';
          api.invoiceNumber = inv ? (inv.invoice_no || '') : '';
          return api;
        }));
      }
      if (method === 'POST') {
        const docType = String(body.docType || body.doctype || 'Order').toLowerCase();
        let posCustomerRow = null;
        if (docType === 'pos') {
          // The till sends its own sale id, so a repeated tap or a retry after a
          // dropped connection finds the saved sale instead of selling twice.
          const [customerRow, saved, trackingNumber] = await Promise.all([
            loadCustomer(body.customerId),
            body.id
              ? supabase.from('orders').select('*').eq('id', body.id).maybeSingle()
              : { data: null, error: null },
            nextTrackingNumber(),
          ]);
          if (saved.error) throw saved.error;
          if (saved.data) return send(res, await withInvoiceMeta(mapOrder(saved.data)));
          posCustomerRow = customerRow;
          body.trackingNumber = trackingNumber;
          const posCust = customerRow ? mapCustomer(customerRow) : await ensureWalkIn();
          const total = num(body.totalAmount);
          const received = num(body.advancePayment);
          if (received < 0 || received > total + 0.009) {
            return sendError(res, 'The amount paid cannot be more than the bill.', 400);
          }
          const walkIn = posCust.id === 'cust_walkin'
            || /^walk(in|ing)$/.test(String(posCust.name || '').toLowerCase().replace(/[\s_-]+/g, ''));
          if (walkIn && total - received > 0.009) {
            return sendError(res, 'A walk-in customer must pay in full. Select a saved customer to leave a balance.', 400);
          }
          body.customerId = posCust.id;
          body.customerName = posCust.name || 'Walk-in';
          if (!body.customerPhone) body.customerPhone = posCust.phone || '';
        } else if (body.customerPhone || body.customerName) {
          const repeated = await savedAlready('orders', body.id);
          if (repeated) return send(res, await withInvoiceMeta(mapOrder(repeated)));
          const made = await orderFromQuotation(body.quotationId);
          if (made) return send(res, { ...(await withInvoiceMeta(mapOrder(made))), alreadyMade: true });
          const cust = await upsertCustomerFromOrder(body);
          if (cust) body.customerId = cust.id;
        }
        if (body.customerId) {
          const custRow = posCustomerRow || await loadCustomer(body.customerId);
          assertCustomerNotBlocked(custRow);
        }
        if (docType !== 'pos') body.trackingNumber = await nextTrackingNumber();
        const row = orderFromBody(body);
        const quoted = body.quotationId && jobLines(row.products).length ? await loadOrderByRef(body.quotationId) : null;
        row.products = await jobLinesToSave(user, row.products, [], quoted?.products);
        if (docType === 'pos') {
          const soldBy = String(body.soldBy || body.cashier || '').trim();
          if (soldBy && !/\bBy\s+/i.test(String(row.remarks || ''))) {
            row.remarks = `${row.remarks || 'POS Sale'} · By ${soldBy}`;
          }
        }
        row.order_id = await nextOrderId(docType === 'pos' ? 'POS' : 'ORD');
        const cashAdvance = docType === 'pos' ? 0 : num(row.advance_payment);
        if (cashAdvance > num(row.total_amount) + 0.009) {
          return sendError(res, 'The advance cannot be more than the order total.', 400);
        }
        row.balance_amount = Math.max(0, num(row.total_amount) - num(row.advance_payment));
        if (!row.status_history || !row.status_history.length) {
          row.status_history = [{ status: row.status, at: `${today()} ${nowTime()}`, note: 'Created' }];
        }
        let usedCredit = null;
        const applyWanted = num(body.applyCredit != null ? body.applyCredit : body.creditApplied);
        if (applyWanted > 0 && row.customer_id && docType !== 'pos') {
          const due = Math.max(0, num(row.total_amount) - num(row.advance_payment));
          const adv = await applyCustomerAdvance({
            customerId: row.customer_id,
            amount: Math.min(applyWanted, due),
            orderId: row.order_id,
            notes: `Advance applied to order ${row.order_id}`,
            date: row.date,
          });
          if (adv.applied > 0) {
            usedCredit = adv;
            row.advance_payment = num(row.advance_payment) + adv.applied;
            row.balance_amount = Math.max(0, num(row.total_amount) - num(row.advance_payment));
            row.remarks = `${row.remarks || ''}${row.remarks ? ' | ' : ''}Advance applied ${adv.applied}`.trim();
          }
        }
        if (docType !== 'pos' && isDeliveredStatus(row.status)) {
          return sendError(res, INVOICE_REQUIRED_MESSAGE, 400);
        }
        await persistOrderStock(row, { isPos: docType === 'pos' });
        let jobs;
        try {
          jobs = await settleJobs(null, row);
        } catch (err) {
          if (usedCredit?.payment) {
            await adjustCredit(row.customer_id, usedCredit.applied);
            await removePayment(usedCredit.payment.id);
          }
          throw err;
        }
        const { error } = await supabase.from('orders').insert(row);
        if (error) {
          await jobs.undo();
          if (docType === 'pos') {
            try { await syncProductStock(row.products, []); } catch { /* keep original insert error */ }
          }
          if (usedCredit?.payment) {
            await adjustCredit(row.customer_id, usedCredit.applied);
            await removePayment(usedCredit.payment.id);
          }
          throw error;
        }
        const jobNotice = [await jobs.finish(), docType === 'order' && await giveNewOrder(row, body.assignees)].filter(Boolean).join(' ');
        if (row.quotation_id && !isQuotation(row)) {
          const { error: quoteError } = await supabase.from('orders').update({ status: 'Accepted' })
            .eq('id', row.quotation_id).eq('doc_type', 'Quotation');
          if (quoteError) console.error('quotation status', dbErrorMessage(quoteError));
        }
        if (docType === 'pos' && num(row.advance_payment) > 0) {
          try {
            await insertPayment({
              id: id('pay'),
              date: row.date || today(),
              type: 'inflow',
              category: 'POS Sale',
              ref_id: posReceiptRef(row.order_id || row.id),
              customer_name: row.customer_name || 'Walk-in',
              customer_id: row.customer_id || '',
              party_phone: row.customer_phone || '',
              amount: num(row.advance_payment),
              method: row.payment_method || body.paymentMethod || 'Cash',
              notes: `POS Sale ${row.order_id || row.id}`,
              balance_due: row.balance_amount,
              total_amount: num(row.total_amount),
            });
          } catch (payErr) {
            // The sale is saved; tell the cashier its payment entry is missing.
            console.error('POS payment row failed', dbErrorMessage(payErr));
            row._paymentError = `Sale ${row.order_id} was saved, but its payment entry was not. Check it in Payments.`;
          }
        }
        if (cashAdvance > 0) {
          try {
            await insertPayment(orderReceiptRow(row, { amount: cashAdvance, method: row.payment_method, date: row.date, user }));
          } catch (payErr) {
            // The order is saved; its receipt is added when the invoice is made.
            console.error('order advance receipt', dbErrorMessage(payErr));
          }
        }
        await emailStageChange(row, '');
        // A sale saved a moment ago cannot be on an invoice yet.
        const mapped = docType === 'pos' ? mapOrder(row) : await withInvoiceMeta(mapOrder(row));
        if (row._paymentError) mapped._paymentError = row._paymentError;
        mapped.creditApplied = num(body.applyCredit);
        if (row._invoiceError) mapped._invoiceError = row._invoiceError;
        if (row._invoiceNo) mapped.invoiceNumber = row._invoiceNo;
        if (row._invoiceId) mapped.invoiceId = row._invoiceId;
        return send(res, { ...mapped, jobNotice, emailNotice: waitingEmail(row.id) });
      }
    }

    if (path === '/orders/restore-auto-deliveries' && method === 'POST') {
      if (!isAdminRole(user)) return sendError(res, 'Only an administrator can restore auto-delivered orders', 403);
      const result = await restoreIncorrectDeliveries(user);
      return send(res, { ok: true, ...result });
    }

    let undoJobs = null;
    if (path.startsWith('/orders/')) {
      const oid = path.split('/')[2];
      const action = path.split('/')[3];
      const { data: existing } = await supabase.from('orders').select('*').eq('id', oid).maybeSingle();
      if (!existing && action !== 'duplicate') {
        // also try by order_id
        const { data: byCode } = await supabase.from('orders').select('*').eq('order_id', oid).maybeSingle();
        if (!byCode) return sendError(res, 'Order not found', 404);
        return await runOrderAction(byCode, action, method, body, res);
      }
      return await runOrderAction(existing, action, method, body, res);
    }

    async function runOrderAction(...args) {
      try {
        return await handleOrderByRow(...args);
      } catch (err) {
        if (undoJobs) await undoJobs();
        throw err;
      }
    }

    async function handleOrderByRow(existing, action, method, body, res) {
      if (action === 'clear-deleted-pos-payment' && method === 'POST') {
        if (!isAdminRole(user)) return sendError(res, 'Only an administrator can correct POS payments.', 403);
        if (String(existing.doc_type).toLowerCase() !== 'pos' || isCancelledStatus(existing.status)) {
          return sendError(res, 'An active POS sale is required.', 409);
        }
        if (await findInvoiceHoldingOrder(existing)) {
          return sendError(res, 'This sale has a linked invoice. Review payment on that invoice.', 409);
        }
        const ref = posReceiptRef(existing.order_id || existing.id);
        const { data: payments, error: paymentError } = await supabase.from('payments')
          .select('id').in('ref_id', [...new Set([ref, existing.order_id, existing.id].filter(Boolean))]).limit(1);
        if (paymentError) throw paymentError;
        if (payments.length) return sendError(res, 'A payment is still linked to this sale.', 409);
        const { data: updated, error: updateError } = await supabase.from('orders')
          .update({ advance_payment: 0, balance_amount: num(existing.total_amount) })
          .eq('id', existing.id).eq('advance_payment', existing.advance_payment)
          .select('*').maybeSingle();
        if (updateError) throw updateError;
        if (!updated) return sendError(res, 'The order changed. Reload it and try again.', 409);
        return send(res, mapOrder(updated));
      }

      if (action === 'status' && (method === 'PATCH' || method === 'POST')) {
        const status = body.status || existing.status;
        if (isDeliveredStatus(status) && !isPosOrder(existing)) {
          try {
            const delivered = await confirmManualDelivery(existing, user);
            return send(res, { ...(await withInvoiceMeta(mapOrder(delivered))), emailNotice: waitingEmail(existing.id) });
          } catch (err) {
            return sendError(res, err.message, err.statusCode || 400);
          }
        }
        const hist = Array.isArray(existing.status_history) ? [...existing.status_history] : [];
        hist.push(buildHistoryEntry({
          status,
          at: `${today()} ${nowTime()}`,
          note: 'Status update',
          previousStatus: existing.status,
          by: userLabel(user),
          process: 'status-update',
        }));
        const wasCancelled = isCancelledStatus(existing.status);
        const nowCancelled = isCancelledStatus(status);
        const reopened = wasCancelled && !nowCancelled && !isQuotation(existing)
          ? await moneyWhenReopened(existing, existing.total_amount) : {};
        const undoStock = await moveOrderStock(existing, { ...existing, status });
        undoJobs = undoStock;
        let invoiceSync = null;
        if (!wasCancelled && nowCancelled) {
          invoiceSync = await syncInvoiceAfterOrderCancelled(existing);
        }
        const jobRow = { ...existing, status, products: structuredClone(asArray(existing.products)) };
        const jobs = await settleJobs(existing, jobRow);
        undoJobs = async () => { await jobs.undo(); await undoStock(); };
        const orderPatch = { status, status_history: hist, ...reopened };
        if (jobLines(jobRow.products).length) orderPatch.products = jobRow.products;
        if (!wasCancelled && nowCancelled) {
          orderPatch.balance_amount = 0;
        }
        const { error: statusError } = await supabase.from('orders').update(orderPatch).eq('id', existing.id);
        if (statusError) throw statusError;
        undoJobs = null;
        if (invoiceSync && !isQuotation(existing)) {
          const { data: closed, error: closedError } = await supabase.from('orders').select('*').eq('id', existing.id).single();
          if (closedError) throw closedError;
          ({ invoiceSync } = await settleCancelledOrder(closed, invoiceSync));
        } else if (reopened.advance_payment != null) await bringBackPayment(existing.id);
        const jobNotice = [await jobs.finish(), approvalNotice(existing.status, jobRow)].filter(Boolean).join(' ');
        const { data } = await supabase.from('orders').select('*').eq('id', existing.id).maybeSingle();
        await emailStageChange({ ...existing, status }, existing.status);
        return send(res, { ...(await withInvoiceMeta(mapOrder(data))), invoiceSync, jobNotice, emailNotice: waitingEmail(existing.id) });
      }
      if (action === 'job-approval' && (method === 'PATCH' || method === 'POST')) {
        if (isCancelledStatus(existing.status) || isDeliveredStatus(existing.status)) {
          return sendError(res, 'This order is closed. Its approvals cannot be changed.', 409);
        }
        const products = approveJob(existing.products, body.productId, body.approved === false
          ? null : { by: userLabel(user), at: `${today()} ${nowTime()}` });
        const { error: approvalError } = await supabase.from('orders').update({ products }).eq('id', existing.id);
        if (approvalError) throw approvalError;
        return send(res, await withInvoiceMeta(mapOrder({ ...existing, products })));
      }
      if (action === 'deliver' && (method === 'PATCH' || method === 'POST')) {
        try {
          const delivered = await confirmManualDelivery(existing, user);
          return send(res, { ...(await withInvoiceMeta(mapOrder(delivered))), emailNotice: waitingEmail(existing.id) });
        } catch (err) {
          return sendError(res, err.message, err.statusCode || 400);
        }
      }
      if (action === 'duplicate' && method === 'POST') {
        if (isQuotation(existing)) return sendError(res, 'Copy a quotation from the Quotations page.', 400);
        assertCustomerNotBlocked(await loadCustomer(existing.customer_id));
        const api = mapOrder(existing);
        // A copy is a new order of today: only the customer, the items and the note come along.
        const copy = orderFromBody({
          docType: 'Order',
          status: 'Order Received',
          customerId: api.customerId,
          customerName: api.customerName,
          customerPhone: api.customerPhone,
          customerEmail: api.customerEmail,
          customerAddress: api.customerAddress,
          deliveryAddress: api.deliveryAddress,
          assignedDesigner: api.assignedDesigner,
          products: api.products,
          totalAmount: api.totalAmount,
          advancePayment: 0,
          remarks: String(api.remarks || '').split(/\s*\|\s*/)
            .filter((note) => note && !/^(advance applied|pos sale)/i.test(note)).join(' | '),
          statusHistory: [buildHistoryEntry({
            status: 'Order Received',
            at: `${today()} ${nowTime()}`,
            note: `Copied from ${existing.order_id || existing.id}`,
            by: userLabel(user),
            process: 'duplicate',
          })],
        });
        copy.id = id('order');
        copy.order_id = await nextOrderId();
        copy.tracking_number = await nextTrackingNumber();
        copy.products = prepareJobLines(copy.products);
        await persistOrderStock(copy);
        const jobs = await settleJobs(null, copy);
        const { error: copyError } = await supabase.from('orders').insert(copy);
        if (copyError) {
          await jobs.undo();
          throw copyError;
        }
        const jobNotice = [await jobs.finish(), await giveNewOrder(copy)].filter(Boolean).join(' ');
        return send(res, { ...mapOrder(copy), jobNotice });
      }
      if (action === 'invoice' && method === 'POST') {
        if (String(existing.doc_type || '').toLowerCase() === 'quotation') {
          return sendError(res, 'Quotations are estimates only. Convert to an order before creating an invoice.', 400);
        }
        if (isCancelledStatus(existing.status)) {
          return sendError(res, CANCELLED_ORDER_INVOICE_MESSAGE, 400);
        }
        const inv = await ensureOrderInvoice(existing);
        await markOrdersEligibleForDelivery(inv, user);
        const { data: refreshed } = await supabase.from('orders').select('*').eq('id', existing.id).maybeSingle();
        return send(res, await withInvoiceMeta(mapOrder(refreshed || existing)));
      }
      if (action === 'payment' && method === 'POST') {
        if (body.customerId && existing.customer_id && String(existing.customer_id) !== String(body.customerId)) {
          return sendError(res, 'The order does not match the payment customer', 400);
        }
        if (String(existing.doc_type || '').toLowerCase() === 'quotation') {
          return sendError(res, 'Quotations are estimates only. Convert to an order before recording payment.', 400);
        }
        const invoiceForPay = await findInvoiceHoldingOrder(existing);
        if (!invoiceForPay) {
          const saved = await recordOrderPayment(existing, body, user);
          return send(res, {
            invoice: null,
            payment: mapPayment(saved.payment),
            order: await withInvoiceMeta(mapOrder(saved.order)),
            applied: saved.applied,
            extra: saved.extra,
            recordedBy: userLabel(user),
          });
        }
        const extra = num(body.amount);
        if (!(extra > 0)) {
          return send(res, { invoice: mapInvoice(invoiceForPay), order: await withInvoiceMeta(mapOrder(existing)) });
        }
        const invPayResult = await recordInvoicePayment(invoiceForPay.id, {
          ...body,
          customerId: existing.customer_id || body.customerId,
          orderId: existing.order_id || existing.id,
        }, user);
        return send(res, invPayResult);
      }
      if (method === 'GET') return send(res, await withInvoiceMeta(mapOrder(existing)));
      if (method === 'PUT') {
        const row = orderFromBody(body, existing);
        row.id = existing.id;
        row.order_id = existing.order_id;
        row.tracking_number = existing.tracking_number;
        row.products = await jobLinesToSave(user, row.products, existing.products);
        const quotation = String(existing.doc_type || '').toLowerCase() === 'quotation';
        // The order form knows only orders; a counter sale stays a counter sale.
        row.doc_type = existing.doc_type || 'Order';
        const isPos = isPosOrder(existing);
        const wasCancelled = isCancelledStatus(existing.status);
        const nowCancelled = isCancelledStatus(row.status);
        if (!quotation) {
          if (Math.abs(num(row.advance_payment) - num(existing.advance_payment)) > 0.009) {
            return sendError(res, 'The payment on this order was changed elsewhere. Reload the order. To add money use Receive Payment; to fix a mistake cancel the payment.', 409);
          }
          row.advance_payment = existing.advance_payment;
          row.balance_amount = num(row.total_amount) === num(existing.total_amount)
            ? existing.balance_amount
            : Math.max(0, num(row.total_amount) - num(existing.advance_payment));
          if (nowCancelled) row.balance_amount = 0;
          else if (wasCancelled) Object.assign(row, await moneyWhenReopened(existing, row.total_amount));
          if (isPos && !nowCancelled && num(existing.advance_payment) > 0 && num(row.total_amount) !== num(existing.total_amount)
            && (!existing.customer_id || String(existing.customer_id) === 'cust_walkin')) {
            return sendError(res, 'A walk-in sale is already paid. To change its amount, cancel this sale and make a new one.', 409);
          }
        }
        const jobs = await settleJobs(existing, row);
        // Until the order row is saved, any error has to put the sheets back.
        undoJobs = jobs.undo;
        if (isDeliveredStatus(row.status) && !isPos && !quotation) {
          try {
            await assertOrderCanBeDelivered({ ...existing, products: row.products });
            const delivered = await confirmManualDelivery({ ...existing, ...row, status: existing.status, status_history: existing.status_history }, user);
            row.status = delivered.status || 'Delivered';
            row.status_history = delivered.status_history || existing.status_history;
            if (jobLines(row.products).length && Array.isArray(delivered.products)) row.products = delivered.products;
            // The delivery itself saved the order with these sheets.
            if (!isDeliveredStatus(existing.status)) undoJobs = null;
          } catch (err) {
            await jobs.undo();
            undoJobs = null;
            return sendError(res, err.message, err.statusCode || 400);
          }
        }
        const activeOrder = !wasCancelled && !nowCancelled && !quotation;
        const itemsChanged = activeOrder && JSON.stringify(orderLinesForInvoice(row)) !== JSON.stringify(orderLinesForInvoice(existing));
        let holder = itemsChanged ? await findInvoiceHoldingOrder(existing) : null;
        const updatedInvoice = holder && itemsChanged
          ? repriceInvoice(holder, [...splitInvoiceOrderItems(holder, existing), ...orderLinesForInvoice(row)])
          : null;
        if (!quotation) {
          // confirmManualDelivery above already took the stock of an order delivered just now.
          const justDelivered = !isPos && isDeliveredStatus(row.status) && !isDeliveredStatus(existing.status);
          if (!justDelivered) {
            if (!isPos && !nowCancelled && !isDeliveredStatus(row.status)) await persistOrderStock(row);
            const undoStock = await moveOrderStock(existing, { ...existing, status: row.status, products: row.products });
            undoJobs = async () => { await jobs.undo(); await undoStock(); };
          }
          if (nowCancelled && !wasCancelled) {
            const invoiceSync = await syncInvoiceAfterOrderCancelled(existing);
            const { data: closed, error: cancelError } = await supabase.from('orders').update(row)
              .eq('id', existing.id).select('*').single();
            if (cancelError) throw cancelError;
            undoJobs = null;
            const settled = await settleCancelledOrder(closed, invoiceSync);
            const jobNotice = await jobs.finish();
            await emailStageChange(row, existing.status);
            return send(res, { ...mapOrder(settled.order), invoiceSync: settled.invoiceSync, jobNotice, emailNotice: waitingEmail(existing.id) });
          }
        }
        const invoiceBefore = holder;
        if (updatedInvoice) holder = await updateLinkedInvoice(holder, updatedInvoice);
        const { data: saved, error: orderError } = await supabase.from('orders').update(row)
          .eq('id', existing.id).select('*').maybeSingle();
        if (orderError) throw orderError;
        undoJobs = null;
        const jobNotice = [await jobs.finish(), approvalNotice(existing.status, row)].filter(Boolean).join(' ');
        // Delivery was emailed above, inside confirmManualDelivery.
        if (!isDeliveredStatus(row.status)) await emailStageChange(row, existing.status);
        const emailNotice = waitingEmail(existing.id);
        if (updatedInvoice) {
          await syncLinkedOrderBalances(await settleInvoice(holder), invoiceBefore, { [existing.id]: existing.total_amount });
          const { data: synced, error: readError } = await supabase.from('orders').select('*').eq('id', existing.id).single();
          if (readError) throw readError;
          return send(res, { ...(await withInvoiceMeta(mapOrder(synced))), jobNotice, emailNotice });
        }
        if (activeOrder && saved && num(row.total_amount) !== num(existing.total_amount) && !(await findInvoiceHoldingOrder(existing))) {
          return send(res, { ...(await withInvoiceMeta(mapOrder(await settleOrder(saved)))), jobNotice, emailNotice });
        }
        const current = wasCancelled && !nowCancelled && !quotation ? await bringBackPayment(existing.id) : row;
        return send(res, { ...(await withInvoiceMeta(mapOrder(current))), jobNotice, emailNotice });
      }
      if (method === 'DELETE') {
        if ((await loadOrderReceipts(existing)).some((row) => row.category === ORDER_ADVANCE)) {
          return sendError(res, 'This order has a received payment. Cancel the payment first, then delete the order.', 409);
        }
        const billed = await findInvoiceHoldingOrder(existing);
        if (billed) {
          return sendError(res, `This order is on invoice ${billed.invoice_no || billed.id}. Set the order to Cancelled instead of deleting it.`, 409);
        }
        const undoStock = await moveOrderStock(existing, null);
        undoJobs = undoStock;
        const jobs = await settleJobs(existing, { ...existing, products: [] }, { deleting: true });
        undoJobs = async () => { await jobs.undo(); await undoStock(); };
        const { error: deleteError } = await supabase.from('orders').delete().eq('id', existing.id);
        if (deleteError) throw deleteError;
        undoJobs = null;
        await jobs.finish();
        await forgetOrder(existing.id).catch((err) => console.error('lab rows', dbErrorMessage(err)));
        return send(res, { success: true });
      }
      return sendError(res, 'Method not allowed', 405);
    }

    // Quotations (subset of orders)
    if (path === '/quotations' || path.startsWith('/quotations/')) {
      if (path === '/quotations' && method === 'GET') {
        const [rows, made] = await Promise.all([
          readAll('orders', '*', (query) => newestFirst(query.eq('doc_type', 'Quotation'))),
          readAll('orders', 'id,order_id,quotation_id,status,doc_type', (query) => newestFirst(query.neq('quotation_id', ''))),
        ]);
        const orderOf = new Map(made.filter((row) => !isQuotation(row) && !isCancelledStatus(row.status)).map((row) => [row.quotation_id, row]));
        return send(res, rows.map((row) => mapQuotation(row, orderOf.get(row.id))));
      }
      if (path === '/quotations' && method === 'POST') {
        body.docType = 'Quotation';
        if (!body.orderId) body.orderId = await nextOrderId('QTN');
        if (body.customerPhone || body.customerName) {
          const cust = await upsertCustomerFromOrder(body);
          if (cust) body.customerId = cust.id;
        }
        const row = orderFromBody(body);
        row.doc_type = 'Quotation';
        row.products = await jobLinesToSave(user, row.products);
        const { error: quoteError } = await supabase.from('orders').insert(row);
        if (quoteError) throw quoteError;
        return send(res, mapOrder(row));
      }
      const qid = path.split('/')[2];
      const { data: existing } = await supabase.from('orders').select('*').eq('id', qid).maybeSingle();
      if (!existing || !isQuotation(existing)) return sendError(res, 'Not found', 404);
      if (method === 'GET') return send(res, mapQuotation(existing, await orderFromQuotation(existing.id)));
      if (method === 'PUT') {
        const row = orderFromBody(body, existing);
        row.id = existing.id;
        row.doc_type = 'Quotation';
        row.products = await jobLinesToSave(user, row.products, existing.products);
        const { error: quoteError } = await supabase.from('orders').update(row).eq('id', existing.id);
        if (quoteError) throw quoteError;
        return send(res, mapOrder(row));
      }
      if (method === 'DELETE') {
        const { error: quoteError } = await supabase.from('orders').delete().eq('id', existing.id);
        if (quoteError) throw quoteError;
        return send(res, { success: true });
      }
    }

    // Invoices
    if (path === '/invoices' || path.startsWith('/invoices/')) {
      if (path === '/invoices' && method === 'GET') {
        return send(res, (await readAll('invoices', '*', newestFirst)).map(mapInvoice));
      }
      if (path === '/invoices' && method === 'POST') {
        const again = await savedAlready('invoices', body.id);
        if (again) return send(res, mapInvoice(again));
        if (body.customerId) {
          const custRow = await loadCustomer(body.customerId);
          assertCustomerNotBlocked(custRow);
        }
        const orderIds = collectOrderIds(body, {});
        try {
          await assertOrdersNotCancelled(orderIds);
        } catch (err) {
          return sendError(res, err.message, err.statusCode || 400);
        }
        const typedNo = String(body.invoiceNumber || body.invoiceNo || '').trim();
        const [allInv, autoNo] = await Promise.all([
          readAll('invoices', 'id,invoice_no,order_id,order_ids,status'),
          typedNo ? '' : nextInvoiceNumber(),
        ]);
        if (typedNo && allInv.some((inv) => String(inv.invoice_no || '').trim().toLowerCase() === typedNo.toLowerCase())) {
          return sendError(res, `Invoice number ${typedNo} is already used. Leave it empty to get the next number.`, 409);
        }
        const clash = allInv.find((inv) => {
          if (isCancelledStatus(inv.status)) return false;
          const ids = collectOrderIds({}, inv);
          return orderIds.some((oid) => ids.includes(oid));
        });
        if (clash) return sendError(res, `Order already on invoice ${clash.id}`, 400);
        const cashPaid = num(body.paidAmount != null ? body.paidAmount : body.paid);
        const row = {
          id: body.id || id('inv'),
          invoice_no: typedNo || autoNo,
          date: body.date || today(),
          due_date: body.dueDate || '',
          order_id: orderIds[0] || body.orderId || '',
          order_ids: orderIds,
          customer_id: body.customerId || '',
          customer_name: body.customerName || '',
          customer_phone: body.customerPhone || '',
          customer_email: body.customerEmail || '',
          customer_address: body.customerAddress || '',
          items: markInvoiceStock(body.items, null, orderIds),
          subtotal: num(body.subtotal),
          tax_rate: num(body.taxRate),
          tax: num(body.tax),
          discount: num(body.discount),
          // Older dues stay on their own bills; copying them here would count them twice.
          previous_balance: 0,
          total: num(body.totalAmount != null ? body.totalAmount : body.total),
          paid: 0,
          status: 'Unpaid',
          notes: body.notes || '',
          share_token: newShareToken(),
          payment_history: [],
        };
        const billed = (await Promise.all(orderIds.map(loadOrderByRef))).filter(Boolean);
        const undoOrders = await saveOrdersAfterInvoiceEdit(ordersAfterInvoiceEdit(
          [...new Map(billed.map((order) => [String(order.id), order])).values()], row.items, orderLinesForInvoice, () => true,
        ));
        let undoStock = async () => {};
        try {
          undoStock = await moveInvoiceStock([], row.items);
          const { error: insertError } = await supabase.from('invoices').insert(row);
          if (insertError) throw insertError;
        } catch (err) {
          await undoStock();
          await undoOrders();
          throw err;
        }
        let invoice = row;
        for (const ref of orderIds) {
          const order = await loadOrderByRef(ref);
          if (order && (!row.customer_id || !order.customer_id || String(order.customer_id) === String(row.customer_id))) {
            invoice = await attachOrderPayments(invoice, order);
          }
        }
        // The form sends order payments and new cash as one figure.
        const newCash = cashPaid - num(invoice.paid);
        invoice = await settleInvoice(invoice);
        if (newCash > 0.009) {
          await recordInvoicePayment(row.id, {
            amount: newCash,
            method: body.method || 'Cash',
            notes: body.notes || `Payment recorded with invoice ${row.invoice_no}`,
          }, user);
          const { data, error } = await supabase.from('invoices').select('*').eq('id', row.id).single();
          if (error) throw error;
          invoice = data;
        }
        const applyWanted = num(body.applyCredit != null ? body.applyCredit : body.creditApplied);
        if (applyWanted > 0 && row.customer_id) {
          const adv = await applyCustomerAdvance({
            customerId: row.customer_id,
            amount: Math.min(applyWanted, invoiceRemaining(invoice)),
            orderId: row.order_id,
            invoiceId: row.id,
            invoiceNo: row.invoice_no,
            date: row.date,
          });
          if (adv.applied > 0) {
            invoice = await saveInvoiceMoney(invoice, {
              paid: num(invoice.paid) + adv.applied,
              history: [...historyOf(invoice), {
                id: adv.payment?.id || id('pay'),
                date: row.date,
                amount: adv.applied,
                applied: adv.applied,
                extra: 0,
                method: 'Advance',
                notes: 'Customer credit used',
                locked: true,
              }],
            });
          }
        }
        await syncLinkedOrderBalances(invoice);
        await markOrdersEligibleForDelivery(invoice, user);
        return send(res, mapInvoice(invoice));
      }
      if (path === '/invoices/combine' && method === 'POST') {
        const ids = Array.isArray(body.invoiceIds) ? body.invoiceIds : (Array.isArray(body.ids) ? body.ids : []);
        const merged = await combineOpenInvoices(ids);
        return send(res, mapInvoice(merged));
      }
      const iid = path.split('/')[2];
      const invAction = path.split('/')[3];
      if (invAction === 'add-order' && method === 'POST') {
        const { data: invoice } = await supabase.from('invoices').select('*').eq('id', decodeURIComponent(iid)).maybeSingle();
        if (!invoice) return sendError(res, 'Invoice not found', 404);
        if (!(invoiceRemaining(invoice) > 0.009) && /paid/i.test(String(invoice.status || ''))) {
          return sendError(res, 'Cannot add an order to a paid invoice', 400);
        }
        const order = await loadOrderByRef(body.orderId || body.order_id || body.id);
        if (!order) return sendError(res, 'Order not found', 404);
        if (String(order.doc_type || 'Order').toLowerCase() === 'quotation') {
          return sendError(res, 'Quotations cannot be added to an invoice', 400);
        }
        if (isCancelledStatus(order.status)) {
          return sendError(res, CANCELLED_ORDER_INVOICE_MESSAGE, 400);
        }
        if (invoice.customer_id && order.customer_id && String(invoice.customer_id) !== String(order.customer_id)) {
          return sendError(res, 'Order belongs to a different customer', 400);
        }
        const holder = await findInvoiceHoldingOrder(order, invoice.id);
        if (holder) {
          return sendError(res, `Order already on invoice ${holder.invoice_no || holder.id}. Combine those invoices instead.`, 400);
        }
        const next = await addOrderOntoInvoice(invoice, order);
        return send(res, mapInvoice(next));
      }
      if (invAction === 'delete-checked' && method === 'POST') {
        if (!isAdminRole(user)) return sendError(res, 'Only an administrator can delete invoices.', 403);
        const password = typeof body.adminPassword === 'string' ? body.adminPassword.trim() : '';
        if (!password || password.length > 256) return sendError(res, 'Enter your admin password.', 400);
        const { data: admin, error: adminError } = await supabase.from('users')
          .select('role,status,password').eq('id', user.id).maybeSingle();
        if (adminError) throw adminError;
        if (!admin || !isActiveUser(admin) || !isAdminRole(admin) || !await checkStaffPassword(admin.password, password)) {
          return sendError(res, 'Admin password is incorrect.', 403);
        }
        const { data: invoice, error } = await supabase.from('invoices').select('*').eq('id', iid).maybeSingle();
        if (error) throw error;
        if (!invoice) return sendError(res, 'Invoice not found.', 404);
        if (num(invoice.paid) || asArray(invoice.payment_history).length || isCancelledStatus(invoice.status)) {
          return sendError(res, 'This invoice has payment history or is cancelled. Review the ledger before deleting.', 409);
        }
        const refs = [invoice.id, invoice.invoice_no].filter(Boolean);
        const { data: payments, error: paymentError } = await supabase.from('payments').select('id').in('ref_id', refs).limit(1);
        if (paymentError) throw paymentError;
        if (payments.length) return sendError(res, 'This invoice still has a linked payment.', 409);
        const orders = await Promise.all(collectOrderIds({}, invoice).map(loadOrderByRef));
        if (orders.some((order) => !order || isCancelledStatus(order.status) || String(order.customer_id || '') !== String(invoice.customer_id || ''))) {
          return sendError(res, 'Linked orders could not be verified.', 409);
        }
        const uniqueOrders = [...new Map(orders.map((order) => [order.id, order])).values()];
        const retainedDue = uniqueOrders.reduce((sum, order) => sum + num(order.balance_amount ?? Math.max(0, num(order.total_amount) - num(order.advance_payment))), 0);
        if (Math.round(retainedDue * 100) !== Math.round(invoiceRemaining(invoice) * 100)) {
          return sendError(res, 'Deleting this invoice would change the customer balance. Correct the invoice first.', 409);
        }
        const { data: deleted, error: deleteError } = await supabase.from('invoices').delete()
          .eq('id', iid).eq('paid', invoice.paid).eq('total', invoice.total)
          .eq('previous_balance', invoice.previous_balance).eq('status', invoice.status).select('id').maybeSingle();
        if (deleteError) throw deleteError;
        if (!deleted) return sendError(res, 'The invoice changed. Reload and try again.', 409);
        await moveInvoiceStock(invoice.items, []);
        return send(res, { success: true });
      }
      if (invAction === 'cancel' && method === 'POST') {
        if (!isAdminRole(user)) return sendError(res, 'Only an administrator can cancel an invoice.', 403);
        const { data: invoice, error } = await supabase.from('invoices').select('*').eq('id', iid).maybeSingle();
        if (error) throw error;
        if (!invoice) return sendError(res, 'Invoice not found', 404);
        if (isCancelledStatus(invoice.status)) return sendError(res, 'This invoice is already cancelled.', 409);
        if (collectOrderIds({}, invoice).length) {
          return sendError(res, 'This invoice belongs to an order. Set the order to Cancelled; its invoice follows.', 409);
        }
        const paid = num(invoice.paid);
        const cancelled = await updateLinkedInvoice(invoice, { status: 'Cancelled' });
        let credited = 0;
        let undoStock = async () => {};
        try {
          undoStock = await moveInvoiceStock(invoice.items, []);
          credited = await creditCancelledInvoice(cancelled);
        } catch (err) {
          await undoStock();
          await updateLinkedInvoice(cancelled, { status: invoice.status });
          throw err;
        }
        const { data: saved, error: readError } = await supabase.from('invoices').select('*').eq('id', iid).single();
        if (readError) throw readError;
        const left = paid - credited;
        return send(res, {
          ...mapInvoice(saved),
          message: [
            'Invoice cancelled. Its items are back in stock.',
            credited > 0.009 && `Rs ${credited} that the customer paid is now in their credit.`,
            left > 0.009 && `Rs ${left} was paid on it. If you gave it back, add it as Money Out in Payments.`,
          ].filter(Boolean).join(' '),
        });
      }
      if (invAction === 'correct-paid' && method === 'POST') {
        if (!isAdminRole(user)) return sendError(res, 'Only an administrator can correct a paid amount.', 403);
        const { data: invoice, error } = await supabase.from('invoices').select('*').eq('id', iid).maybeSingle();
        if (error) throw error;
        if (!invoice) return sendError(res, 'Invoice not found', 404);
        return send(res, mapInvoice(await correctMismatch(invoice, body, user)));
      }
      if (invAction === 'clear-duplicate' && method === 'POST') {
        if (!isAdminRole(user)) return sendError(res, 'Only an administrator can clear a duplicate invoice.', 403);
        const result = await clearDuplicateInvoice(decodeURIComponent(iid), body.duplicateId, user);
        await moveInvoiceStock(result.dropped.items, []);
        return send(res, { invoice: mapInvoice(result.keep), duplicate: mapInvoice(result.dropped), cancelledPayments: result.cancelledPayments });
      }
      if (invAction === 'payment' && method === 'POST') {
        const result = await recordInvoicePayment(decodeURIComponent(iid), body, user);
        return send(res, result);
      }
      if (method === 'GET') {
        const { data } = await supabase.from('invoices').select('*').eq('id', iid).maybeSingle();
        if (!data) return sendError(res, 'Not found', 404);
        return send(res, mapInvoice(data));
      }
      if (method === 'PUT') {
        const { data: before, error: beforeError } = await supabase.from('invoices').select('*').eq('id', iid).maybeSingle();
        if (beforeError) throw beforeError;
        if (!before) return sendError(res, 'Not found', 404);
        const beforeRefs = collectOrderIds({}, before).map(String);
        const afterRefs = body.orderIds != null ? collectOrderIds(body, {}).map(String) : beforeRefs;
        const addedOrders = [];
        for (const ref of afterRefs.filter((key) => !beforeRefs.includes(key))) {
          const order = await loadOrderByRef(ref);
          if (!order) return sendError(res, `Order ${ref} not found`, 404);
          if (isCancelledStatus(order.status)) return sendError(res, CANCELLED_ORDER_INVOICE_MESSAGE, 400);
          const other = await findInvoiceHoldingOrder(order, before.id);
          if (other) return sendError(res, `Order already on invoice ${other.invoice_no || other.id}.`, 400);
          if (!beforeRefs.includes(String(order.id)) && !beforeRefs.includes(String(order.order_id))) addedOrders.push(order);
        }
        const removedOrders = (await Promise.all(beforeRefs.filter((key) => !afterRefs.includes(key)).map(loadOrderByRef)))
          .filter((order) => order && !afterRefs.includes(String(order.id)) && !afterRefs.includes(String(order.order_id)));
        if (removedOrders.some((order) => num(order.advance_payment) > 0.009)) {
          return sendError(res, 'An order with a payment cannot be removed from its invoice. Cancel the payment first.', 409);
        }
        const typedPaid = body.paidAmount != null ? body.paidAmount : body.paid;
        const expectedPaid = num(before.paid) + addedOrders.reduce((sum, order) => sum + num(order.advance_payment), 0);
        if (typedPaid != null && Math.abs(num(typedPaid) - num(before.paid)) > 0.009 && Math.abs(num(typedPaid) - expectedPaid) > 0.009) {
          return sendError(res, 'The payment on this invoice was changed elsewhere. Reload the invoice. To add money use Receive Payment; to fix a mistake cancel the payment.', 409);
        }
        const updates = {
          invoice_no: body.invoiceNumber || body.invoiceNo,
          date: body.date,
          due_date: body.dueDate,
          order_id: body.orderId,
          order_ids: body.orderIds != null ? collectOrderIds(body, {}) : undefined,
          customer_id: body.customerId,
          customer_name: body.customerName,
          customer_phone: body.customerPhone,
          customer_email: body.customerEmail,
          customer_address: body.customerAddress,
          items: Array.isArray(body.items) && !isCancelledStatus(before.status) ? markInvoiceStock(body.items, before) : body.items,
          subtotal: body.subtotal != null ? num(body.subtotal) : undefined,
          tax_rate: body.taxRate != null ? num(body.taxRate) : undefined,
          tax: body.tax != null ? num(body.tax) : undefined,
          discount: body.discount != null ? num(body.discount) : undefined,
          previous_balance: body.previousBalance != null ? num(body.previousBalance) : undefined,
          total: body.totalAmount != null ? num(body.totalAmount) : (body.total != null ? num(body.total) : undefined),
          notes: body.notes,
        };
        Object.keys(updates).forEach((k) => updates[k] === undefined && delete updates[k]);
        if (!isCancelledStatus(before.status)) {
          updates.status = invoiceStatusFromPaid(invoiceLimit({ ...before, ...updates }), num(before.paid));
        }
        let orderChanges = [];
        if (Array.isArray(body.items) && !isCancelledStatus(before.status)) {
          const linked = await Promise.all(afterRefs.map(loadOrderByRef));
          const kept = [...new Map(linked.filter(Boolean).map((order) => [String(order.id), order])).values()];
          const added = new Set(addedOrders.map((order) => String(order.id)));
          orderChanges = ordersAfterInvoiceEdit(kept, body.items, (order) => (
            added.has(String(order.id)) ? orderLinesForInvoice(order) : before.items), (order) => added.has(String(order.id)));
        }
        const oldTotals = Object.fromEntries(orderChanges.map(({ order }) => [order.id, order.total_amount]));
        const undoOrders = await saveOrdersAfterInvoiceEdit(orderChanges);
        let invoice;
        let undoStock = async () => {};
        try {
          if (updates.items && !isCancelledStatus(before.status)) undoStock = await moveInvoiceStock(before.items, updates.items);
          invoice = await updateLinkedInvoice(before, updates);
        } catch (err) {
          await undoStock();
          await undoOrders();
          throw err;
        }
        if (!isCancelledStatus(invoice.status)) {
          for (const order of addedOrders) invoice = await attachOrderPayments(invoice, order);
          invoice = await settleInvoice(invoice);
          await syncLinkedOrderBalances(invoice, before, oldTotals);
          for (const order of removedOrders) {
            await supabase.from('orders').update({ balance_amount: num(order.total_amount) }).eq('id', order.id);
          }
        }
        return send(res, mapInvoice(invoice));
      }
      if (method === 'DELETE') {
        return sendError(res, 'Delete invoices from the invoice menu using your admin password.', 405);
      }
    }

    if (path === '/designers' || path.startsWith('/designers/')) {
      const asDesigner = (e) => {
        const emp = mapEmployee(e);
        return {
          id: emp.id,
          name: emp.name,
          email: emp.email || '',
          phone: emp.phone || '',
          role: emp.role || 'Designer',
          designation: emp.designation || '',
          photo: emp.photo || '',
        };
      };
      if (path === '/designers' && method === 'GET') {
        const designers = (await readAll('employees')).filter((e) => isDesigner(e) && String(e.status || 'Active').toLowerCase() !== 'inactive');
        return send(res, designers.map(asDesigner));
      }
      if (path === '/designers' && method === 'POST') {
        const name = String(body.name || '').trim();
        if (!name) return sendError(res, 'Designer name is required', 400);
        const row = {
          id: id('emp'),
          employee_code: body.employeeCode || `DSG-${Date.now().toString().slice(-5)}`,
          name,
          phone: body.phone || '',
          email: body.email || '',
          role: 'Designer',
          designation: body.designation || 'Designer',
          department: body.department || 'Design',
          join_date: body.joinDate || today(),
          status: 'Active',
          notes: body.notes || 'Added from order form',
        };
        const { error: designerError } = await supabase.from('employees').insert(row);
        if (designerError) throw designerError;
        return send(res, asDesigner(row));
      }
    }

    // Counters
    if (/^\/(tokens|counters)(?:\/|$)/.test(path)) {
      return sendError(res, 'The queue token system has been retired', 410);
    }

    if (path === '/reports' && method === 'GET') {
      const [orders, purchases, expenses, payments, invoices, customers] = await Promise.all([
        dbSelectSafe('orders', LEAN_ORDER_COLS),
        dbSelectSafe('purchases', LEAN_PURCHASE_COLS),
        dbSelectSafe('expenses', LEAN_EXPENSE_COLS),
        dbSelectSafe('payments', LEAN_PAYMENT_COLS),
        dbSelectSafe('invoices', LEAN_INVOICE_COLS),
        dbSelectSafe('customers', 'id,phone,name,credit_balance'),
      ]);
      const realOrders = (orders || []).filter((o) => !isQuotation(o) && !isCancelledStatus(o.status));
      const revenue = realOrders.reduce((s, o) => s + num(o.total_amount), 0);
      const expenseSum = withoutBillPayments(expenses, purchases).filter(expenseIsApproved).reduce((s, e) => s + num(e.amount), 0);
      const purchaseSum = purchaseSpending(purchases);
      const receivables = computeCompanyReceivables(orders || [], invoices || [], customers || [], payments || []);
      return send(res, {
        period: req.query.period || 'month',
        summary: {
          totalOrders: realOrders.length,
          revenue,
          expenses: expenseSum,
          purchases: purchaseSum,
          payments: cashTotals(payments || []).cashIn,
          receivables,
          ...(isAdminRole(user) ? { profit: revenue - expenseSum - purchaseSum } : {}),
        },
      });
    }

    if (path === '/notifications/email-status' && method === 'GET') {
      return send(res, { configured: mailConfigured(), from: mailFrom(), recent: recentEmails() });
    }
    if (path === '/notifications/test' && method === 'POST' && body.channel === 'email') {
      if (!isAdminRole(user)) return sendError(res, 'Only an administrator can send a test email.', 403);
      if (!mailConfigured()) return sendError(res, 'Email is not set up on the server yet.', 409);
      try {
        // Only to the mailbox itself, so this can never write to a customer.
        await sendMail({
          to: mailFrom(),
          subject: 'Test email from Amazon ERP',
          text: 'Email from the ERP is working. Customers will be emailed at the order stages chosen in Settings.',
        });
        return send(res, { ok: true, to: mailFrom() });
      } catch (err) {
        console.error('test email', err.code || '', err.message);
        return sendError(res, mailErrorText(err), 502);
      }
    }
    if (path.startsWith('/notifications/')) {
      return send(res, {
        ok: true,
        queued: false,
        sent: false,
        message: 'Open WhatsApp from the ERP buttons. This kind of email is not connected.',
      });
    }

    if (path === '/lab' || path.startsWith('/lab/')) {
      if (path === '/lab' && method === 'GET') return send(res, await listLab(user));
      if (path === '/lab/counts' && method === 'GET') return send(res, await labCounts(user));
      if (path === '/lab/people' && method === 'GET') {
        const people = await loadPeople();
        return send(res, (isAdminRole(user) ? people : [selfOf(people, user)]).map(publicPerson));
      }
      if (path === '/lab/assign' && method === 'POST') return send(res, await assignOrders(body, user));
      if (/^\/lab\/[^/]+\/work$/.test(path) && method === 'POST') {
        return send(res, await setWork(decodeURIComponent(path.split('/')[2]), String(body.status || ''), user));
      }
      return sendError(res, 'Not found', 404);
    }

    if (path === '/tasks' || path.startsWith('/tasks/')) {
      const TASK_TABLE = 'internal_tasks';
      const TASK_KEY = 'internal_tasks';
      if (path === '/tasks' && method === 'GET') {
        return send(res, (await listTasks(user)).map(mapTask).filter(Boolean));
      }
      const admin = isAdminRole(user);
      const people = await loadPeople();
      const self = selfOf(people, user);
      /** Only an admin gives a task to someone else. */
      const assignee = (wanted, name) => {
        if (!admin) return { assigneeId: self.id, assigneeName: self.name };
        return { assigneeId: wanted, assigneeName: (wanted && personFor(people, wanted)?.name) || name };
      };
      if (path === '/tasks' && method === 'POST') {
        const title = String(body.title || '').trim();
        if (!title) return sendError(res, 'Task title is required', 400);
        const row = { ...taskFromBody({ ...body, id: '', createdBy: '', ...assignee(body.assigneeId, body.assigneeName) }, '', user), created_at: nowIso() };
        await insertRow(TASK_TABLE, TASK_KEY, row);
        return send(res, mapTask(row));
      }
      const tid = decodeURIComponent(String(path.split('/')[2] || '').trim());
      if (!tid) return sendError(res, 'Task id required', 400);
      const existing = await getRow(TASK_TABLE, TASK_KEY, tid);
      if (!existing || isLabRow(existing) || !mayUseTask(existing, user, self)) return sendError(res, 'Task not found', 404);
      if (path === `/tasks/${tid}/status` && (method === 'PATCH' || method === 'PUT' || method === 'POST')) {
        const status = String(body.status || '').trim();
        if (!status) return sendError(res, 'Status is required', 400);
        const updated = await updateRow(TASK_TABLE, TASK_KEY, tid, { status, updated_at: nowIso() });
        if (!updated) return sendError(res, 'Task not found', 404);
        return send(res, mapTask(updated));
      }
      if (method === 'GET') return send(res, mapTask(existing));
      const own = admin || String(existing.created_by || '') === String(user.id);
      if (method === 'PUT' || method === 'PATCH') {
        if (!own) return sendError(res, 'An admin gave you this task, so you can only change its status.', 403);
        const next = taskFromBody({
          title: body.title != null ? body.title : existing.title,
          description: body.description != null ? body.description : existing.description,
          ...(admin && body.assigneeId != null
            ? assignee(body.assigneeId, body.assigneeName)
            : { assigneeId: existing.assignee_id, assigneeName: existing.assignee_name }),
          priority: body.priority != null ? body.priority : existing.priority,
          status: body.status != null ? body.status : existing.status,
          deadline: body.deadline != null ? body.deadline : existing.deadline,
        }, tid, user);
        delete next.created_by;
        delete next.created_by_name;
        next.created_at = existing.created_at;
        const updated = await updateRow(TASK_TABLE, TASK_KEY, tid, next);
        return send(res, mapTask(updated || { ...existing, ...next }));
      }
      if (method === 'DELETE') {
        if (!own) return sendError(res, 'An admin gave you this task, so only an admin can delete it.', 403);
        await deleteRow(TASK_TABLE, TASK_KEY, tid);
        return send(res, { success: true });
      }
    }

    if (path === '/broadcasts' || path.startsWith('/broadcasts/')) {
      const AD_TABLE = 'broadcasts';
      const AD_KEY = 'broadcasts';
      if (path === '/broadcasts' && method === 'GET') {
        const rows = await listRows(AD_TABLE, AD_KEY);
        const out = [];
        for (const row of rows) {
          const sends = await listSends(row.id);
          out.push(mapBroadcast(row, sends));
        }
        return send(res, out);
      }
      if (path === '/broadcasts' && method === 'POST') {
        const message = String(body.message || body.text || '').trim();
        if (!message) return sendError(res, 'Advertisement text is required', 400);
        const row = { ...broadcastFromBody(body, '', user), created_at: nowIso() };
        await insertRow(AD_TABLE, AD_KEY, row);
        return send(res, mapBroadcast(row, []));
      }
      const bid = decodeURIComponent(String(path.split('/')[2] || '').trim());
      if (!bid) return sendError(res, 'Broadcast id required', 400);
      const existingAd = await getRow(AD_TABLE, AD_KEY, bid);
      if (!existingAd && method !== 'DELETE') return sendError(res, 'Advertisement not found', 404);

      if (path === `/broadcasts/${bid}/sends` && method === 'GET') {
        const sends = await listSends(bid);
        return send(res, sends.map(mapBroadcastSend).filter(Boolean));
      }
      if (path === `/broadcasts/${bid}/send` && method === 'POST') {
        const sendRow = {
          id: opsId('adsend'),
          broadcast_id: bid,
          customer_id: String(body.customerId || body.customer_id || '').trim(),
          customer_name: String(body.customerName || body.customer_name || '').trim(),
          customer_phone: String(body.customerPhone || body.customer_phone || '').trim(),
          status: String(body.status || 'opened').trim() || 'opened',
          sent_at: nowIso(),
        };
        await insertSend(sendRow);
        return send(res, mapBroadcastSend(sendRow));
      }
      if (path === `/broadcasts/${bid}/whatsapp` && method === 'POST') {
        const phone = String(body.phone || body.customerPhone || '').trim();
        const result = await sendWhatsAppCloud({
          phone,
          text: existingAd.message || '',
          imageDataUrl: existingAd.image || '',
        });
        const sendRow = {
          id: opsId('adsend'),
          broadcast_id: bid,
          customer_id: String(body.customerId || '').trim(),
          customer_name: String(body.customerName || '').trim(),
          customer_phone: phone,
          status: result.ok ? (result.imageSent ? 'sent' : 'text_sent') : 'opened',
          sent_at: nowIso(),
        };
        await insertSend(sendRow);
        return send(res, {
          ...result,
          cloudConfigured: cloudConfigured(),
          send: mapBroadcastSend(sendRow),
        });
      }
      if (method === 'GET' && path === `/broadcasts/${bid}`) {
        const sends = await listSends(bid);
        return send(res, mapBroadcast(existingAd, sends));
      }
      if (method === 'PUT' || method === 'PATCH') {
        const next = broadcastFromBody({ ...existingAd, ...body }, bid, user);
        delete next.created_by;
        delete next.created_by_name;
        next.created_at = existingAd.created_at;
        const updated = await updateRow(AD_TABLE, AD_KEY, bid, next);
        const sends = await listSends(bid);
        return send(res, mapBroadcast(updated || { ...existingAd, ...next }, sends));
      }
      if (method === 'DELETE') {
        await deleteRow(AD_TABLE, AD_KEY, bid);
        return send(res, { success: true });
      }
    }

    if (path === '/debug/schema' && method === 'GET') {
      const tables = ['users', 'customers', 'crm_notes', 'employees', 'products', 'orders', 'invoices', 'vendors', 'purchases', 'expenses', 'payments', 'counters', 'tokens', 'settings', 'internal_tasks', 'broadcasts', 'broadcast_sends'];
      const counts = {};
      for (const t of tables) {
        const { count, error } = await supabase.from(t).select('*', { count: 'exact', head: true });
        counts[t] = error ? { error: error.message } : count;
      }
      return send(res, { backend: 'supabase', counts });
    }

    if (path === '/files/upload' && method === 'POST') {
      return send(res, { ok: true, url: body.url || body.image || '', message: 'Store Drive URLs on the product/employee record. Binary upload is not used on Supabase.' });
    }

    if (path === '/debug/prepare' && method === 'POST') {
      await ensureWalkIn();
      return send(res, { ok: true, message: 'Supabase ready — schema assumed applied' });
    }

    return sendError(res, `Not found: ${path}`, 404);
  } catch (err) {
    console.error(err);
    return sendError(res, err.message || String(err), err.statusCode || 500);
  }
}

module.exports = { dispatch, readRoute };
