import { todayKey } from '@/utils/today';
import { vendorPaymentRequestId } from '@/utils/vendorPaymentAllocation';
import { preparePaymentChime } from '@/utils/paymentSound';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import CardMenu from '@/components/shared/CardMenu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { FormSection } from '@/components/ui/form-section';
import { purchasesAPI, vendorsAPI, ordersAPI, productsAPI, settingsAPI } from '@/services/api';
import { clearGasCache } from '@/services/gasClient';
import { formatCurrency, formatDate, toDateInputValue } from '@/utils/helpers';
import { sortBy } from '@/utils/sortBy';
import FilterToggle from '@/components/shared/FilterToggle';
import SortBar from '@/components/shared/SortBar';
import PageHeader from '@/components/shared/PageHeader';
import PurchaseSectionNav from './PurchaseSectionNav';
import purchaseDeadline from '@/utils/purchaseDeadline';
import { isTypedLine, PURCHASE_STATE_STYLES, purchaseBody, purchaseLineName, purchaseLinesTotal, purchaseNotes, purchaseState } from '@/utils/purchaseOrder';
import { billDate, isBill, purchaseOutstanding } from '@/utils/spending';
import ReceivePurchaseDialog from './ReceivePurchaseDialog';
import PurchasePicture, { PasteCatcher } from './PurchasePicture';
import { sendPurchaseOrder } from './sendPurchaseOrder';
import { finishPaymentRecording } from '@/utils/paymentActions';
import { showVendorPaymentNotification } from '@/utils/vendorPaymentMessage';
import { useBrand } from '@/context/BrandContext';
import ProductQuickCreate from '@/components/shared/ProductQuickCreate';
import { purchasePrice, sellingPrice } from '@/utils/productPrices';
import { isServiceItem } from '@/utils/inventoryTrack';
import ProductPicker from '@/components/shared/ProductPicker';
import { Plus, Search, Edit, Trash2, ShoppingBag, PackageCheck, X, Save, FileText, PackagePlus, Building2, Truck, CreditCard, CalendarDays, Clock3, Eye, Printer, Ban, RotateCcw, ReceiptText, Wrench } from 'lucide-react';
import { WhatsAppIcon } from '@/components/shared/WhatsAppIcon';
import { toast } from 'sonner';

const STATES = ['Upcoming', 'Received', 'Cancelled'];
const MARKET = 'Market purchase';
const isUpcoming = (purchase) => purchaseState(purchase) === 'Upcoming';

const PURCHASE_SORT_OPTS = [
  { value: 'date', label: 'Date' },
  { value: 'vendorName', label: 'Vendor' },
  { value: 'totalAmount', label: 'Amount' },
  { value: 'status', label: 'Status' },
  { value: 'poNumber', label: 'PO #' },
];

/** Closed / finished — never offered when linking a customer order on a PO */
const isOpenOrder = (order) => {
  const status = String(order?.status || '').trim().toLowerCase();
  if (!status) return true;
  if (['delivered', 'completed', 'complete', 'closed', 'cancelled', 'canceled'].includes(status)) {
    return false;
  }
  // Variants: "Order Completed", "Delivery Completed", etc. (keep "Ready")
  if (/(deliver|complet|closed|cancel)/i.test(status) && !/ready/i.test(status)) {
    return false;
  }
  return true;
};

function vendorPreviousPayable(purchases, vendorId, excludeId) {
  const vid = String(vendorId || '');
  if (!vid) return 0;
  return (purchases || []).reduce((sum, p) => {
    if (String(p.vendorId || '') !== vid) return sum;
    if (excludeId && String(p.id) === String(excludeId)) return sum;
    return sum + purchaseOutstanding(p);
  }, 0);
}

const newLine = (more) => ({ _key: `i_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, productId: '', name: '', quantity: 1, rate: 0, unit: 'piece', variationId: '', variationName: '', ...more });
/** `bill` is a purchase without an order, such as from the market: it is received and billed at once. */
const emptyPurchase = (bill = false) => ({
  vendorId: '', vendorName: '', shop: '', vendorInvoiceNumber: '',
  purchaseDate: todayKey(),
  expectedDeliveryDate: '', actualDeliveryDate: '',
  status: bill ? 'Received' : 'Submitted',
  linkedOrderId: '',
  items: [newLine()],
  notes: '', totalAmount: 0, paidAmount: 0, poNumber: '',
  paidInFull: bill, payNow: 0, payMethod: '',
});

const errorText = (error, fallback) => error?.response?.data?.message || fallback;

/** Normalize GAS/API purchase shapes → UI fields */
const normalizePurchase = (p = {}) => {
  const total = Number(p.totalAmount ?? p.total ?? 0) || 0;
  const paid = Number(p.paidAmount ?? p.paid ?? p.paid_amount ?? 0) || 0;
  const po = p.poNumber || p.purchaseNo || p.purchaseno || p.purchase_no || '';
  const date = toDateInputValue(p.purchaseDate || p.date || p.purchasedate || '');
  let items = p.items;
  if (typeof items === 'string') {
    try { items = JSON.parse(items); } catch { items = []; }
  }
  if (!Array.isArray(items)) items = [];
  return {
    ...p,
    id: p.id,
    poNumber: po,
    purchaseNo: po,
    purchaseDate: date,
    date,
    vendorId: p.vendorId || p.vendorid || p.vendor_id || '',
    vendorName: p.vendorName || p.vendorname || p.vendor_name || '',
    vendorInvoiceNumber: p.vendorInvoiceNumber || p.vendorinvoicenumber || p.vendor_invoice_number || '',
    expectedDeliveryDate: toDateInputValue(p.expectedDeliveryDate || p.expecteddeliverydate || p.expected_delivery_date || ''),
    actualDeliveryDate: toDateInputValue(p.actualDeliveryDate || p.actualdeliverydate || p.actual_delivery_date || ''),
    linkedOrderId: p.linkedOrderId || p.linkedorderid || p.linked_order_id || '',
    items: items.map((it, i) => ({
      ...it,
      _key: it._key || it.id || `i_${i}`,
      productId: it.productId || it.productid || '',
      name: it.name || '',
      quantity: Number(it.quantity) || 0,
      rate: Number(it.rate) || 0,
      unit: it.unit || 'piece',
      variationId: it.variationId || it.variation_id || '',
      variationName: it.variationName || it.variation_name || '',
    })),
    totalAmount: total,
    paidAmount: paid,
    status: p.status || 'Submitted',
    notes: p.notes || '',
  };
};

const Purchases = () => {
  const navigate = useNavigate();
  const [quickProduct, setQuickProduct] = useState({ open: false, index: 0, name: '' });
  const { company } = useBrand();
  const [deadlineNow, setDeadlineNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setDeadlineNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const [purchases, setPurchases] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ field: 'date', dir: 'desc' });
  const [statusFilter, setStatusFilter] = useState(undefined);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [viewData, setViewData] = useState(null);
  const [editing, setEditing] = useState(null);
  const [formData, setFormData] = useState(() => emptyPurchase());
  const [receiving, setReceiving] = useState(null);
  const [saving, setSaving] = useState(false);
  const [paymentPurchase, setPaymentPurchase] = useState(null);
  const [paymentData, setPaymentData] = useState({ amount: 0, method: 'Cash', date: todayKey(), notes: '' });
  const [paymentMethods, setPaymentMethods] = useState(['Cash', 'Bank Transfer', 'UPI', 'Card', 'Cheque']);
  const [paying, setPaying] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [searchParams] = useSearchParams();
  const ackPrefillDone = useRef(false);
  const openViewRef = useRef(null);
  // Lists carry no pictures. They are read with one order and kept here by their id.
  const [pictures, setPictures] = useState({});
  const pictureOf = (item) => item.image || pictures[item.imageId] || '';
  const loadPictures = (purchase) => {
    if (!purchase.items.some((item) => item.imageId && !pictures[item.imageId])) return;
    purchasesAPI.getById(purchase.id)
      .then((res) => setPictures((known) => ({
        ...known,
        ...Object.fromEntries((res.data?.items || []).filter((item) => item.imageId).map((item) => [item.imageId, item.image])),
      })))
      .catch(() => toast.error('The pictures could not be loaded. They stay saved.'));
  };

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, vRes, oRes, prodRes] = await Promise.all([
        purchasesAPI.getAll(),
        vendorsAPI.getAll(),
        ordersAPI.getAll(),
        productsAPI.getForPicker(),
      ]);
      setPurchases((Array.isArray(pRes.data) ? pRes.data : []).map(normalizePurchase));
      setVendors(vRes.data || []);
      setOrders(oRes.data || []);
      setProducts(prodRes.data || []);
    } catch (err) {
      console.error('Failed to fetch purchases data', err);
      toast.error('Failed to load purchase data');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  useEffect(() => {
    if (ackPrefillDone.current || loading) return;
    // Links from Inventory and from a vendor's statement.
    const linked = (key) => searchParams.get(key) && purchases.find((p) => p.id === searchParams.get(key));
    const toReceive = linked('receive');
    const toView = linked('view');
    if (toReceive || toView) {
      ackPrefillDone.current = true;
      if (toReceive && isUpcoming(toReceive)) setReceiving(toReceive);
      else openViewRef.current(toReceive || toView);
      return;
    }
    const pid = String(searchParams.get('product') || '').trim();
    if (!pid) return;
    ackPrefillDone.current = true;
    const qty = Math.max(1, Number(searchParams.get('qty')) || 1);
    const product = products.find((p) => String(p.id) === pid || String(p.name || '').trim() === pid);
    if (!product) {
      toast.error('The acknowledgment item could not be found in the product catalog.');
      return;
    }
    const variation = product.variations?.find((item) => String(item.id) === searchParams.get('variation'));
    setEditing(null);
    setFormData({
      ...emptyPurchase(),
      items: [{
        _key: 'i_ack',
        variationId: variation?.id || '',
        variationName: variation?.name || '',
        productId: product?.id || '',
        name: product?.name || pid,
        quantity: qty,
        rate: purchasePrice(product),
        unit: product?.unit || 'piece',
      }],
    });
    setDialogOpen(true);
  }, [searchParams, products, purchases, loading]);

  useEffect(() => {
    settingsAPI.get().then((res) => {
      const methods = (res.data?.payments?.methods || []).filter((m) => m.enabled).map((m) => m.name);
      if (methods.length) setPaymentMethods(methods);
    }).catch(() => {});
  }, []);

  /** Only open orders for linking — keep current link visible when editing a closed one */
  const linkableOrders = useMemo(() => {
    const current = String(formData.linkedOrderId || '');
    return (orders || []).filter((o) => {
      const oid = String(o.orderId || o.id || '');
      if (current && (oid === current || String(o.id) === current)) return true;
      return isOpenOrder(o);
    });
  }, [orders, formData.linkedOrderId]);

  const filtered = purchases.filter((p) => {
    const q = search.trim().toLowerCase();
    const matchS = !q
      || String(p.poNumber || '').toLowerCase().includes(q)
      || String(p.vendorName || '').toLowerCase().includes(q)
      || String(p.vendorInvoiceNumber || '').toLowerCase().includes(q)
      || p.items.some((item) => purchaseLineName(item).toLowerCase().includes(q));
    const matchStatus = !statusFilter || purchaseState(p) === statusFilter;
    return matchS && matchStatus;
  });

  const sorted = useMemo(() => sortBy(filtered, sort, {
    date: (p) => billDate(p),
    vendorName: (p) => p.vendorName || '',
    totalAmount: (p) => Number(p.totalAmount ?? p.total ?? 0) || 0,
    total: (p) => Number(p.totalAmount ?? p.total ?? 0) || 0,
    status: purchaseState,
    poNumber: (p) => p.poNumber || '',
  }), [filtered, sort]);
  const openPurchases = sorted.filter(isUpcoming);
  const bills = sorted.filter(isBill);
  const cancelled = sorted.filter((purchase) => purchaseState(purchase) === 'Cancelled');

  const allUpcoming = purchases.filter(isUpcoming);
  const allBills = purchases.filter(isBill);
  const sumOf = (rows) => rows.reduce((sum, p) => sum + (p.totalAmount || 0), 0);
  const stats = {
    upcoming: allUpcoming.length,
    upcomingValue: sumOf(allUpcoming),
    bills: allBills.length,
    billed: sumOf(allBills),
    unpaid: allBills.reduce((sum, p) => sum + purchaseOutstanding(p), 0),
  };

  const openCreate = () => { setEditing(null); setFormData(emptyPurchase()); setDialogOpen(true); };
  const openMarketBill = () => { setEditing(null); setFormData(emptyPurchase(true)); setDialogOpen(true); };
  const openEdit = (p) => {
    const row = normalizePurchase(p);
    setEditing(row);
    setFormData({
      ...emptyPurchase(),
      ...row,
      shop: row.vendorId ? '' : row.vendorName,
      purchaseDate: toDateInputValue(row.purchaseDate) || todayKey(),
      expectedDeliveryDate: toDateInputValue(row.expectedDeliveryDate),
      actualDeliveryDate: toDateInputValue(row.actualDeliveryDate),
      status: isBill(row) ? 'Received' : 'Submitted',
      items: (row.items?.length ? row.items : [newLine()]).map((it, i) => ({
        ...it,
        _key: it._key || it.id || `i_${i}`,
        productId: it.productId || '',
      })),
      paidAmount: row.paidAmount || 0,
      notes: purchaseNotes(row.notes),
    });
    setDialogOpen(true);
    loadPictures(row);
  };
  const openView = (p) => {
    const row = normalizePurchase(p);
    setViewData(row);
    setViewOpen(true);
    loadPictures(row);
  };
  openViewRef.current = openView;

  const calcTotal = () => purchaseLinesTotal(formData.items);

  const previousPayable = useMemo(
    () => vendorPreviousPayable(purchases, formData.vendorId, editing?.id),
    [purchases, formData.vendorId, editing],
  );

  const thisPoTotal = calcTotal();
  const billForm = formData.status === 'Received';
  const thisPoPaid = editing ? Number(editing.paidAmount) || 0 : formData.paidInFull ? thisPoTotal : Number(formData.payNow) || 0;
  const thisPoDue = Math.max(0, thisPoTotal - thisPoPaid);

  const updateItem = (i, field, value) => {
    const items = [...formData.items];
    items[i] = { ...items[i], [field]: value };
    setFormData({ ...formData, items });
  };

  const setPicture = (key, image) => setFormData((form) => ({
    ...form,
    items: form.items.map((item) => (item._key === key ? { ...item, image, imageId: '' } : item)),
  }));

  /** Index -1 puts a new product on the first empty line, or on a line of its own. */
  const pickProduct = (index, product) => {
    const items = [...formData.items];
    let i = index < 0 ? items.findIndex((item) => !item.productId && !item.name) : index;
    if (i < 0) {
      i = items.length;
      items.push({ _key: `i_${Date.now()}`, quantity: 1, image: '' });
    }
    if (!product) {
      items[i] = { ...items[i], productId: '', name: '', variationId: '', variationName: '' };
      setFormData({ ...formData, items });
      return;
    }
    items[i] = {
      ...items[i],
      productId: product.id,
      name: product.name || items[i].name,
      rate: purchasePrice(product) || (items[i].productId === product.id ? items[i].rate : 0),
      unit: product.unit || items[i].unit || 'piece',
      variationId: '',
      variationName: '',
    };
    setFormData({ ...formData, items });
  };

  const addItem = (more) => setFormData({ ...formData, items: [...formData.items, newLine(more)] });
  /** Turns an empty first line into the typed one, so that no empty line is left behind. */
  const addTypedItem = () => {
    const at = formData.items.findIndex((item) => !item.productId && !item.name && !isTypedLine(item));
    if (at < 0) addItem({ productType: 'Service' });
    else setFormData({ ...formData, items: formData.items.map((item, i) => (i === at ? { ...item, productType: 'Service' } : item)) });
  };
  const removeItem = (i) => setFormData({ ...formData, items: formData.items.filter((_, x) => x !== i) });

  const vendorPhoneFor = useCallback((purchaseOrVendorId, vendorName) => {
    const id = typeof purchaseOrVendorId === 'object'
      ? (purchaseOrVendorId?.vendorId || '')
      : purchaseOrVendorId;
    const byId = vendors.find((v) => String(v.id) === String(id));
    if (byId?.phone) return byId.phone;
    if (vendorName) {
      const byName = vendors.find((v) => String(v.name || '').toLowerCase() === String(vendorName).toLowerCase());
      if (byName?.phone) return byName.phone;
    }
    if (typeof purchaseOrVendorId === 'object' && purchaseOrVendorId?.vendorPhone) {
      return purchaseOrVendorId.vendorPhone;
    }
    return '';
  }, [vendors]);

  const sendVendorWhatsApp = (purchase, type = 'po') => sendPurchaseOrder(
    purchase, vendorPhoneFor(purchase, purchase.vendorName), company, { reminder: type === 'delivery' },
  );

  /** Records a payment on a saved bill, then offers its slip and the vendor's message. */
  const recordVendorPayment = async (purchase, vendor, { amount, method, date, notes, requestId }) => {
    const poNumber = purchase.poNumber || purchase.id;
    const { data } = await purchasesAPI.pay(purchase.id, { amount, requestId, date, method, notes });
    clearGasCache();
    const payment = data.payment;
    try {
      const slip = await finishPaymentRecording(payment, {
        company: company || {},
        extras: {
          customerName: purchase.vendorName,
          customerPhone: payment.partyPhone || vendor?.phone || '',
          reference: poNumber,
          notes: payment.notes,
          totalAmount: payment.totalAmount,
          balanceDue: payment.balanceDue,
          category: payment.category,
        },
        notify: false,
        sendEmail: false,
      });
      // A market bill has nobody to send the message to.
      if (purchase.vendorId) showVendorPaymentNotification(slip, data.whatsapp, company);
    } catch (slipErr) {
      console.warn('Vendor payment slip/WhatsApp failed', slipErr);
    }
    return Number(payment.balanceDue) || 0;
  };

  const tellReceived = (saved) => {
    const due = purchaseOutstanding(saved);
    toast.success(`${saved.poNumber}: bill of ${formatCurrency(saved.totalAmount)} made. Stock is updated.`, {
      duration: 10000,
      ...(due > 0 && { action: { label: 'Pay bill', onClick: () => openPayment(saved) } }),
    });
    if (!saved.linkedOrderId) return;
    toast.info(saved.linkedOrderReady
      ? `Order ${saved.linkedOrderId} is Ready for Delivery.`
      : `Order ${saved.linkedOrderId} keeps its stage: it still has work or items left.`);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const vendor = vendors.find((v) => String(v.id) === String(formData.vendorId));
    if (formData.vendorId ? !vendor : !billForm) {
      toast.error(formData.vendorId ? 'Selected vendor not found. Refresh the page and select again.' : 'Select a vendor, or add a new vendor first');
      return;
    }
    if (!formData.items.length) {
      toast.error('Add at least one item');
      return;
    }
    if (formData.items.some((it) => isTypedLine(it) && !it.name.trim())) {
      toast.error('Write the name of the service or item');
      return;
    }
    // A line saved without a product, on an older order, may stay as it is.
    if (!formData.items.every((it) => it.productId || isTypedLine(it) || (editing && it.name))) {
      toast.error('Select a product on every line. For anything else, use “Service / other”.');
      return;
    }
    const missingVar = formData.items.find((it) => {
      const product = products.find((p) => String(p.id) === String(it.productId));
      const vars = Array.isArray(product?.variations) ? product.variations : [];
      return vars.length > 0 && !it.variationId;
    });
    if (missingVar) {
      toast.error(`Select a variation — ${missingVar.name || 'item'}`);
      return;
    }
    // An ordered item that did not come stays on the bill with 0.
    const noQuantity = formData.items.find((it) => !(Number(it.quantity) > 0) && it.orderedQuantity == null);
    if (noQuantity) {
      toast.error(`Enter the quantity of ${noQuantity.name || 'every item'}`);
      return;
    }
    const totalAmount = calcTotal();
    if (billForm && !(totalAmount > 0)) {
      toast.error('Enter the purchase price, so that the bill has an amount');
      return;
    }
    const payNow = editing ? 0 : thisPoPaid;
    if (payNow > totalAmount) {
      toast.error(`The payment cannot be more than the total (${formatCurrency(totalAmount)})`);
      return;
    }
    if (billForm && !vendor && !editing && payNow < totalAmount) {
      toast.error('This bill is not fully paid. Select the vendor you owe the rest to.');
      return;
    }
    // The server takes 4 MB at once; pictures saved before are not sent again.
    if (formData.items.reduce((size, item) => size + (item.image?.length || 0), 0) > 3500000) {
      toast.error('Too many new pictures at once. Save some first, then edit this order to add the rest.');
      return;
    }
    setSaving(true);
    const payload = purchaseBody(formData, {
      vendorName: vendor ? String(vendor.name || '').trim() : formData.shop.trim() || MARKET,
      actualDeliveryDate: billForm ? (editing ? formData.actualDeliveryDate : '') || formData.purchaseDate : '',
      items: formData.items,
    });
    const playChime = payNow > 0 ? preparePaymentChime() : undefined;
    try {
      let saved;
      if (editing) {
        const res = await purchasesAPI.update(editing.id, payload);
        saved = normalizePurchase(res.data);
        toast.success(billForm ? 'Bill updated' : 'Purchase order updated');
      } else {
        const res = await purchasesAPI.create(payload);
        saved = normalizePurchase(res.data);
        if (billForm) toast.success('Bill saved. Stock is updated.');
        else {
          toast.success(`${saved.poNumber} created. Its items are now upcoming in Inventory.`, {
            duration: 10000,
            action: { label: 'Send to vendor', onClick: () => sendVendorWhatsApp(saved, 'po') },
          });
        }
      }
      setDialogOpen(false);

      if (payNow > 0) {
        try {
          await recordVendorPayment(saved, vendor, {
            amount: payNow, method: formData.payMethod || paymentMethods[0] || 'Cash', date: payload.purchaseDate, requestId: vendorPaymentRequestId(),
          });
          playChime?.();
        } catch (payErr) {
          console.error('Payment on new purchase failed', payErr);
          toast.error(`${errorText(payErr, 'The payment was not recorded.')} The purchase is saved. Use Pay on it.`, { duration: 10000 });
        }
      }
      fetchAll();
    } catch (err) {
      console.error(err);
      toast.error(errorText(err, 'The purchase could not be saved'));
    } finally { setSaving(false); }
  };

  /** Saves a change of a purchase from its card. Returns the saved purchase, or null. */
  const saveChange = async (purchase, change, problem) => {
    if (busyId) return null;
    setBusyId(purchase.id);
    try {
      const { data } = await purchasesAPI.update(purchase.id, purchaseBody(purchase, change));
      setViewOpen(false);
      fetchAll();
      return normalizePurchase(data);
    } catch (err) {
      console.error(err);
      toast.error(errorText(err, problem), { duration: 8000 });
      return null;
    } finally { setBusyId(''); }
  };

  const receive = async (change) => {
    const saved = await saveChange(receiving, change, 'The purchase could not be received');
    if (!saved) return;
    setReceiving(null);
    tellReceived(saved);
  };

  const cancelPurchase = async (purchase) => {
    if (purchase.paidAmount > 0) {
      toast.error(`${formatCurrency(purchase.paidAmount)} is already paid on ${purchase.poNumber}. Cancel that payment on the Payments page first.`, { duration: 8000 });
      return;
    }
    const question = isBill(purchase)
      ? `Cancel the bill ${purchase.poNumber}? Its items come out of stock and it leaves the vendor's statement.`
      : `Cancel the purchase order ${purchase.poNumber}? Its items are no longer expected.`;
    if (!window.confirm(question)) return;
    if (await saveChange(purchase, { status: 'Cancelled' }, 'It could not be cancelled')) toast.success(`${purchase.poNumber} cancelled`);
  };

  const reopen = async (purchase) => {
    if (await saveChange(purchase, { status: 'Submitted', actualDeliveryDate: '' }, 'It could not be opened again')) toast.success(`${purchase.poNumber} is expected again`);
  };

  const handleDelete = async (id) => {
    if (busyId || !window.confirm('Delete this cancelled purchase for good?')) return;
    setBusyId(id);
    try {
      await purchasesAPI.delete(id);
      toast.success('Deleted');
      fetchAll();
    } catch (err) {
      toast.error(errorText(err, 'The purchase could not be deleted'), { duration: 8000 });
    } finally { setBusyId(''); }
  };

  const openPayment = (purchase) => {
    const row = normalizePurchase(purchase);
    if (purchaseState(row) === 'Cancelled') {
      toast.error('A cancelled purchase cannot be paid');
      return;
    }
    const outstanding = Math.max(0, row.totalAmount - row.paidAmount);
    if (!(outstanding > 0)) {
      toast.message('This is already fully paid');
      return;
    }
    setPaymentPurchase(row);
    setPaymentData({
      amount: outstanding,
      requestId: vendorPaymentRequestId(),
      method: paymentMethods[0] || 'Cash',
      date: todayKey(),
      notes: '',
    });
  };

  const saveVendorPayment = async (e) => {
    e.preventDefault();
    if (!paymentPurchase) return;
    const amount = Number(paymentData.amount) || 0;
    const outstanding = Math.max(0, Number(paymentPurchase.totalAmount) - Number(paymentPurchase.paidAmount));
    if (!(amount > 0)) {
      toast.error('Enter a valid payment amount');
      return;
    }
    if (amount > outstanding) {
      toast.error(`Payment cannot exceed balance due (${formatCurrency(outstanding)})`);
      return;
    }

    const playChime = preparePaymentChime();
    setPaying(true);
    try {
      const vendor = vendors.find((v) => String(v.id) === String(paymentPurchase.vendorId));
      const remaining = await recordVendorPayment(paymentPurchase, vendor, {
        amount,
        requestId: paymentData.requestId,
        date: paymentData.date,
        method: paymentData.method,
        notes: paymentData.notes || `${isBill(paymentPurchase) ? 'Bill' : 'Advance for'} ${paymentPurchase.poNumber || paymentPurchase.id}`,
      });
      playChime?.();
      setPaymentPurchase(null);
      setViewOpen(false);
      toast.success(!isBill(paymentPurchase) ? 'Advance recorded' : remaining <= 0 ? 'Bill paid in full' : 'Part payment recorded');
      fetchAll();
    } catch (err) {
      console.error('Vendor payment failed', err);
      toast.error(err?.response?.data?.message || err?.message || 'Payment could not be recorded');
    } finally {
      setPaying(false);
    }
  };

  const stateBadge = (purchase) => <Badge className={PURCHASE_STATE_STYLES[purchaseState(purchase)]}>{purchaseState(purchase)}</Badge>;

  const purchaseMenu = (purchase) => {
    const state = purchaseState(purchase);
    const upcoming = state === 'Upcoming';
    const balance = Math.max(0, Number(purchase.totalAmount) - Number(purchase.paidAmount));
    return (
      <CardMenu
        name={purchase.poNumber || 'purchase order'}
        testId={`purchase-menu-${purchase.id}`}
        groups={[
          {
            items: [
              state === 'Received' && balance > 0 && { label: 'Pay bill', icon: CreditCard, iconClass: 'text-emerald-700', hint: formatCurrency(balance), onSelect: () => openPayment(purchase), testId: `pay-vendor-bill-${purchase.id}` },
              { label: 'View details', icon: Eye, onSelect: () => openView(purchase) },
              { label: upcoming ? 'Open purchase order' : 'Open document', icon: FileText, hint: 'Print / PDF', onSelect: () => navigate(`/purchases/orders/${purchase.id}`), testId: `open-purchase-${purchase.id}` },
              state !== 'Cancelled' && { label: upcoming ? 'Edit purchase order' : 'Correct bill', icon: Edit, onSelect: () => openEdit(purchase) },
              upcoming && balance > 0 && { label: 'Pay advance', icon: CreditCard, onSelect: () => openPayment(purchase) },
              state !== 'Upcoming' && purchase.vendorId && { label: 'Vendor statement', icon: ReceiptText, onSelect: () => navigate(`/purchases/vendors/${encodeURIComponent(purchase.vendorId)}`) },
            ],
          },
          upcoming && {
            label: 'Message vendor',
            icon: WhatsAppIcon,
            items: [
              { label: 'Send purchase order', icon: WhatsAppIcon, iconClass: 'text-green-600', hint: 'WhatsApp', onSelect: () => sendVendorWhatsApp(purchase, 'po') },
              { label: 'Delivery reminder', icon: Truck, hint: 'WhatsApp', onSelect: () => sendVendorWhatsApp(purchase, 'delivery') },
            ],
          },
          {
            items: [
              state === 'Received' && { label: 'Cancel bill', icon: Ban, danger: true, hint: 'Takes it out of stock', onSelect: () => cancelPurchase(purchase) },
              state === 'Cancelled' && { label: 'Expect it again', icon: RotateCcw, onSelect: () => reopen(purchase) },
              state === 'Cancelled' && { label: 'Delete', icon: Trash2, danger: true, onSelect: () => handleDelete(purchase.id) },
            ],
          },
        ].filter(Boolean)}
      />
    );
  };

  const viewPurchaseButton = (purchase) => (
    <Button size="sm" variant="outline" onClick={() => openView(purchase)}><Eye className="h-3 w-3" />View</Button>
  );

  return (
    <div className="erp-page space-y-6" data-testid="purchases-page">
      <PageHeader
        title="Purchases"
        subtitle="An order is upcoming until you receive or cancel it. Receiving it makes the bill."
        actions={(
          <>
            <Button variant="outline" onClick={openMarketBill} data-testid="add-market-bill">
              <ReceiptText className="h-4 w-4" /> Market bill
            </Button>
            <Button onClick={openCreate} data-testid="add-purchase-button">
              <Plus className="h-4 w-4" /> New purchase order
            </Button>
          </>
        )}
      />
      <PurchaseSectionNav />

      <div className="erp-stats grid grid-cols-2 md:grid-cols-5 gap-4">
        <Card><CardContent className="p-4"><p className="text-xs text-gray-500 uppercase font-medium mb-1">Upcoming orders</p><p className="text-xl font-bold text-blue-700">{stats.upcoming}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-gray-500 uppercase font-medium mb-1">Upcoming value</p><p className="text-xl font-bold text-ink">{formatCurrency(stats.upcomingValue)}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-gray-500 uppercase font-medium mb-1">Bills</p><p className="text-xl font-bold text-green-700">{stats.bills}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-gray-500 uppercase font-medium mb-1">Total billed</p><p className="text-xl font-bold text-ink">{formatCurrency(stats.billed)}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-gray-500 uppercase font-medium mb-1">To pay</p><p className="text-xl font-bold text-red-600">{formatCurrency(stats.unpaid)}</p></CardContent></Card>
      </div>

      <Card><CardContent className="erp-filters p-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-2 relative">
            <Search className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
            <Input placeholder="Search by number, vendor or item..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" data-testid="purchase-search" />
            <FilterToggle active={!!statusFilter} />
          </div>
          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v === 'all' ? undefined : v)}>
            <SelectTrigger className="erp-filter-more"><SelectValue placeholder="All" /></SelectTrigger>
            <SelectContent><SelectItem value="all">All</SelectItem>{STATES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="mt-3 max-w-md">
          <SortBar value={sort} onChange={setSort} options={PURCHASE_SORT_OPTS} />
        </div>
      </CardContent></Card>

      <section aria-labelledby="purchase-orders-heading">
        <h2 id="purchase-orders-heading" className="sr-only">Purchase orders and bills</h2>
        {loading ? <div className="erp-panel p-5 text-center text-muted-foreground">Loading purchases…</div>
          : sorted.length === 0 ? (
            <div className="erp-panel px-5 py-8 text-center">
              <ShoppingBag className="mx-auto mb-3 h-8 w-8 text-primary" aria-hidden="true" />
              <p className="mb-3 text-sm text-muted-foreground">
                {purchases.length ? 'Nothing matches these filters.' : 'No purchase orders yet.'}
              </p>
              {!purchases.length && <Button onClick={openCreate}><Plus className="h-4 w-4" /> Create the first order</Button>}
            </div>
          ) : (
            <div className="space-y-5">
              {openPurchases.length > 0 && (
                <section aria-labelledby="open-purchases-heading">
                  <h3 id="open-purchases-heading" className="mb-2 font-display text-lg font-bold text-ink">Upcoming orders</h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                    {openPurchases.map((purchase) => {
                      const deadline = purchaseDeadline(purchase.expectedDeliveryDate, purchase.status, deadlineNow);
                      const title = purchase.poNumber || 'Purchase order';
                      return (
                        <article
                          key={purchase.id}
                          className={`erp-panel min-w-0 border-t-[3px] p-3 ${deadline.tone === 'overdue' ? 'border-t-red-500' : 'border-t-primary/60'}`}
                          data-testid={`purchase-row-${purchase.id}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h3 className="break-words font-display text-base font-bold leading-tight text-ink">{purchase.vendorName || 'Vendor unspecified'}</h3>
                              <p className="mt-0.5 break-words text-xs font-semibold text-muted-foreground">{title}</p>
                            </div>
                            <div className="-mr-1.5 -mt-1 flex shrink-0 items-center gap-0.5">
                              {stateBadge(purchase)}
                              {purchaseMenu(purchase)}
                            </div>
                          </div>

                          <dl className="my-2 grid grid-cols-2 gap-2 rounded-lg bg-muted px-2.5 py-1.5 text-xs">
                            <div className="min-w-0">
                              <dt className="flex items-center gap-1 text-muted-foreground">
                                <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Deadline
                              </dt>
                              <dd className="mt-0.5 font-bold text-ink">
                                {purchase.expectedDeliveryDate ? (
                                  <time dateTime={purchase.expectedDeliveryDate}>{formatDate(purchase.expectedDeliveryDate)}</time>
                                ) : 'Not set'}
                              </dd>
                            </div>
                            <div className="min-w-0">
                              <dt className="flex items-center gap-1 text-muted-foreground">
                                <Clock3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Remaining time
                              </dt>
                              <dd className={`mt-0.5 font-bold ${{
                                overdue: 'text-red-700',
                                soon: 'text-orange-800',
                                closed: 'text-muted-foreground',
                              }[deadline.tone] || 'text-ink'}`} data-testid={`purchase-remaining-${purchase.id}`}>
                                {deadline.label}
                              </dd>
                            </div>
                          </dl>

                          <p className="line-clamp-2 break-words text-xs text-ink">{purchase.items.map((item) => `${item.quantity} × ${purchaseLineName(item)}`).join(', ')}</p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            <b className="text-sm text-ink">{formatCurrency(purchase.totalAmount)}</b>
                            {purchase.paidAmount > 0 && ` · ${formatCurrency(purchase.paidAmount)} advance paid`}
                          </p>
                          <div className="mt-2 flex gap-2">
                            <Button size="sm" className="flex-1" disabled={Boolean(busyId)} onClick={() => setReceiving(purchase)} data-testid={`receive-${purchase.id}`}><PackageCheck className="h-4 w-4" />Received</Button>
                            <Button size="sm" variant="outline" className="flex-1 text-red-700" disabled={Boolean(busyId)} onClick={() => cancelPurchase(purchase)} data-testid={`cancel-${purchase.id}`}><Ban className="h-4 w-4" />Cancel</Button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}
              {[['bills', 'Bills', bills], ['cancelled', 'Cancelled', cancelled]].map(([part, heading, rows]) => rows.length > 0 && (
                <section key={part} aria-labelledby={`${part}-heading`} className="erp-panel min-w-0 p-3 sm:p-4">
                  <h3 id={`${part}-heading`} className="mb-3 font-display text-lg font-bold text-ink">{heading}</h3>
                  <div className="overflow-x-auto rounded-md" role="region" aria-labelledby={`${part}-heading`} tabIndex={0}>
                    <table className="w-full md:min-w-[720px] text-left text-sm" aria-labelledby={`${part}-heading`}>
                      <thead className="border-b bg-muted text-xs font-semibold text-muted-foreground">
                        <tr>
                          <th scope="col" className="px-3 py-2">Number</th>
                          <th scope="col" className="px-3 py-2 max-md:hidden">Vendor</th>
                          <th scope="col" className="px-3 py-2 max-md:hidden">Date</th>
                          <th scope="col" className="px-3 py-2 max-md:hidden">Status</th>
                          <th scope="col" className="px-3 py-2 text-right max-md:hidden">Paid</th>
                          <th scope="col" className="px-3 py-2 text-right">Amount</th>
                          <th scope="col" className="px-3 py-2 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {rows.map((purchase) => (
                          <tr key={purchase.id} className="hover:bg-muted/50" data-testid={`purchase-row-${purchase.id}`}>
                            <th scope="row" className="px-3 py-2 font-bold text-ink">
                              <span className="block md:hidden">{purchase.vendorName || 'Vendor unspecified'}</span>
                              <span className="max-md:text-xs max-md:font-normal max-md:text-muted-foreground">{purchase.poNumber || 'Purchase order'}</span>
                              {purchase.vendorInvoiceNumber && <p className="text-xs font-normal text-muted-foreground">Inv: {purchase.vendorInvoiceNumber}</p>}
                              {purchase.linkedOrderId && <p className="text-xs font-normal text-primary">{purchase.linkedOrderId}</p>}
                            </th>
                            <td className="px-3 py-2 max-md:hidden">{purchase.vendorName || 'Vendor unspecified'}</td>
                            <td className="whitespace-nowrap px-3 py-2 max-md:hidden">{formatDate(billDate(purchase)) || '—'}</td>
                            <td className="px-3 py-2 max-md:hidden">{part === 'cancelled' ? stateBadge(purchase) : <Badge className={purchaseOutstanding(purchase) > 0.009 ? (purchase.paidAmount > 0 ? 'bg-amber-100 text-amber-900' : 'bg-red-100 text-red-800') : 'bg-green-100 text-green-800'}>{purchaseOutstanding(purchase) > 0.009 ? (purchase.paidAmount > 0 ? 'Part paid' : 'Not paid') : 'Paid'}</Badge>}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-right max-md:hidden">{formatCurrency(purchase.paidAmount)}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-right font-bold text-ink">
                              {formatCurrency(purchase.totalAmount)}
                              {purchaseOutstanding(purchase) > 0.009 && (
                                <p className="text-xs font-semibold text-red-600">{formatCurrency(purchaseOutstanding(purchase))} due</p>
                              )}
                            </td>
                            <td className="px-3 py-2"><div className="flex items-center justify-end gap-1"><span className="max-md:hidden">{purchaseOutstanding(purchase) > 0.009 ? <Button size="sm" onClick={() => openPayment(purchase)}><CreditCard className="h-3 w-3" />Pay</Button> : viewPurchaseButton(purchase)}</span>{purchaseMenu(purchase)}</div></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ))}
            </div>
          )}
      </section>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle className="text-2xl font-bold" style={{ color: '#24211e' }}>{billForm ? (editing ? `Correct bill ${editing.poNumber}` : 'Market bill') : editing ? `Edit ${editing.poNumber}` : 'New purchase order'}</DialogTitle></DialogHeader>
          <form onSubmit={handleSave} className="space-y-3">
            {billForm && !editing && <p className="text-sm text-gray-600">For things you bought yourself, without a purchase order. The bill and its stock are saved at once.</p>}
            <PasteCatcher items={formData.items} onPicture={setPicture} />
            <FormSection title="Vendor and dates" cols={3}>
              <div className="col-span-2 sm:col-span-1">
                <div className="flex items-center justify-between mb-1">
                  <Label className="text-xs">{billForm ? 'Bought from' : 'Vendor *'}</Label>
                  <Button
                    type="button"
                    variant="link"
                    className="h-auto p-0 text-xs"
                    style={{ color: '#c84208' }}
                    onClick={() => navigate('/purchases/vendors?new=1')}
                  >
                    <Building2 className="h-3 w-3 mr-1" />Add New Vendor
                  </Button>
                </div>
                <Select
                  value={formData.vendorId ? String(formData.vendorId) : billForm ? 'market' : undefined}
                  onValueChange={(v) => {
                    if (v === 'market') {
                      setFormData({ ...formData, vendorId: '', vendorName: '' });
                      return;
                    }
                    const vend = vendors.find((x) => String(x.id) === String(v));
                    setFormData({
                      ...formData,
                      vendorId: String(v),
                      vendorName: vend?.name || '',
                    });
                  }}
                >
                  <SelectTrigger data-testid="vendor-select"><SelectValue placeholder="Select vendor" /></SelectTrigger>
                  <SelectContent>
                    {billForm && <SelectItem value="market">Market, no vendor account</SelectItem>}
                    {vendors.map((v) => (
                      <SelectItem key={String(v.id)} value={String(v.id)}>{v.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {!vendors.length && !billForm && (
                  <p className="text-[11px] text-red-600 mt-1">
                    No vendors yet —{' '}
                    <button type="button" className="underline font-medium" onClick={() => navigate('/purchases/vendors?new=1')}>
                      Add New Vendor
                    </button>
                  </p>
                )}
              </div>
              {billForm && !formData.vendorId && <div><Label>Shop or market</Label><Input value={formData.shop} onChange={(e) => setFormData({ ...formData, shop: e.target.value })} placeholder="Optional" data-testid="shop-name" /></div>}
              {billForm && <div><Label>Bill no.</Label><Input value={formData.vendorInvoiceNumber} onChange={(e) => setFormData({ ...formData, vendorInvoiceNumber: e.target.value })} placeholder="Optional" /></div>}
              <div>
                <Label>{!billForm ? 'Order date' : editing ? 'Received on' : 'Bill date'}</Label>
                <Input
                  type="date"
                  required
                  value={toDateInputValue(billForm && editing ? formData.actualDeliveryDate || formData.purchaseDate : formData.purchaseDate)}
                  onChange={(e) => setFormData({ ...formData, [billForm && editing ? 'actualDeliveryDate' : 'purchaseDate']: e.target.value })}
                  data-testid="purchase-date"
                />
              </div>
              {!billForm && <div>
                <Label>Expected arrival</Label>
                <Input
                  type="date"
                  value={toDateInputValue(formData.expectedDeliveryDate)}
                  onChange={(e) => setFormData({ ...formData, expectedDeliveryDate: e.target.value })}
                  data-testid="expected-delivery-date"
                />
              </div>}
              {editing ? (
                <div>
                  <Label>Paid</Label>
                  <Input disabled value={formatCurrency(thisPoPaid)} data-testid="paid-amount" />
                  <p className="mt-1 text-xs text-gray-500">{billForm ? 'To pay more, use Pay on this bill.' : 'An advance is entered from its menu.'}</p>
                </div>
              ) : (
                <>
                  {billForm && (
                    <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium">
                      <Checkbox checked={formData.paidInFull} onCheckedChange={(checked) => setFormData({ ...formData, paidInFull: checked === true })} data-testid="paid-in-full" />
                      Paid in full
                    </label>
                  )}
                  {!formData.paidInFull && <div><Label>{billForm ? 'Paid now' : 'Advance paid'}</Label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={formData.payNow}
                      onChange={(e) => setFormData({ ...formData, payNow: parseFloat(e.target.value) || 0 })}
                      data-testid="paid-amount"
                    />
                  </div>}
                  {(formData.paidInFull || formData.payNow > 0) && (
                    <div><Label>Payment Method</Label>
                      <Select value={formData.payMethod || paymentMethods[0]} onValueChange={(v) => setFormData({ ...formData, payMethod: v })}>
                        <SelectTrigger data-testid="pay-method"><SelectValue /></SelectTrigger>
                        <SelectContent>{paymentMethods.map((method) => <SelectItem key={method} value={method}>{method}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                  )}
                </>
              )}
              <div className="col-span-full"><Label>Linked Customer Order</Label>
                <Select value={formData.linkedOrderId || undefined} onValueChange={(v) => setFormData({ ...formData, linkedOrderId: v === 'none' ? '' : v })}>
                  <SelectTrigger><SelectValue placeholder="Open orders only" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {linkableOrders.map((o) => (
                      <SelectItem key={o.id || o.orderId} value={o.orderId || o.id}>
                        {o.orderId || o.id} — {o.customerName || 'Customer'} ({o.status || 'Open'})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-gray-500 mt-1">
                  Only open orders. When this is received, the order moves to &quot;Ready for Delivery&quot; only if everything it sells is in stock and nothing is left to print.
                </p>
                {!linkableOrders.length && (
                  <p className="text-[11px] text-amber-700 mt-1">No open customer orders available to link.</p>
                )}
              </div>
            </FormSection>

            <FormSection
              title="Items"
              className="block"
              action={(
                <div className="flex flex-wrap justify-end gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => setQuickProduct({ open: true, index: -1, name: '' })}>
                    <PackagePlus className="h-3 w-3 mr-1" />Add New Product
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => addItem()}><Plus className="h-3 w-3 mr-1" />Add Item</Button>
                  <Button type="button" size="sm" variant="outline" onClick={addTypedItem} data-testid="add-typed-item"><Wrench className="h-3 w-3 mr-1" />Service / other</Button>
                </div>
              )}
            >
              {!products.length && (
                <div className="mb-2 rounded-lg border border-dashed border-orange-300 bg-orange-50/60 p-3 text-center text-sm">
                  Catalog empty —{' '}
                  <button type="button" className="underline font-medium text-orange-700" onClick={() => setQuickProduct({ open: true, index: -1, name: '' })}>
                    Add New Product
                  </button>
                </div>
              )}
              <div className="space-y-2">
                {formData.items.map((item, i) => {
                  const product = products.find((p) => String(p.id) === String(item.productId));
                  const vars = Array.isArray(product?.variations) ? product.variations : [];
                  return (
                    <div key={item._key || item.id || `item-${i}`} className="space-y-2 p-2 border rounded" data-po-line={item._key}>
                      {isTypedLine(item) ? (
                        <div>
                          <Label className="text-xs">Service or item name *</Label>
                          <Input value={item.name} onChange={(e) => updateItem(i, 'name', e.target.value)} placeholder="Such as lamination, die cutting, rickshaw" data-testid={`typed-item-${i}`} />
                          <p className="mt-1 text-xs text-gray-600">Not counted in stock.</p>
                        </div>
                      ) : <ProductPicker
                        catalog={products}
                        value={item.productId || ''}
                        selectedName={item.name}
                        onSelect={(p) => pickProduct(i, p)}
                        onAddNew={(name) => setQuickProduct({ open: true, index: i, name: typeof name === 'string' ? name : '' })}
                        allowCreate
                        label="Product * (search and select)"
                        placeholder="Search product or service by name"
                        inlineSuggestions
                        testId={`product-select-${i}`}
                        required
                      />}
                      {vars.length > 0 && (
                        <div>
                          <Label className="text-xs">Variation</Label>
                          <Select
                            value={item.variationId || undefined}
                            onValueChange={(v) => {
                              const chosen = vars.find((x) => String(x.id) === String(v));
                              const items = [...formData.items];
                              items[i] = { ...items[i], variationId: v, variationName: chosen?.name || '' };
                              setFormData({ ...formData, items });
                            }}
                          >
                            <SelectTrigger data-testid={`variation-select-${i}`}><SelectValue placeholder="Select variation" /></SelectTrigger>
                            <SelectContent>
                              {vars.map((v) => (
                                <SelectItem key={v.id} value={v.id}>{v.name || [v.size, v.color].filter(Boolean).join(' / ') || v.id}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )}
                      <PurchasePicture
                        src={pictureOf(item)}
                        loading={Boolean(item.imageId) && !pictureOf(item)}
                        name={item.name || `item ${i + 1}`}
                        onChange={(image) => setPicture(item._key, image)}
                        testId={`purchase-picture-${i}`}
                      />
                      <div className="grid grid-cols-12 gap-2 items-end">
                        <div className="col-span-3"><Label className="text-xs">{item.orderedQuantity == null ? 'Quantity' : `Received of ${item.orderedQuantity}`}</Label><Input type="number" min="0" step="any" value={item.quantity} onChange={(e) => updateItem(i, 'quantity', parseFloat(e.target.value) || 0)} /></div>
                        <div className="col-span-3"><Label className="text-xs">Purchase Price</Label><Input type="number" step="0.01" min="0" value={item.rate} onChange={(e) => updateItem(i, 'rate', parseFloat(e.target.value) || 0)} /></div>
                        <div className="col-span-4"><Label className="text-xs">Subtotal</Label><Input disabled value={formatCurrency(item.quantity * item.rate)} /></div>
                        <div className="col-span-2 flex justify-end"><Button type="button" size="icon" variant="ghost" onClick={() => removeItem(i)}><Trash2 className="h-4 w-4 text-red-600" /></Button></div>
                      </div>
                      {product && !isServiceItem(product) && (
                        <p className={`text-xs ${Number(item.rate) > 0 && Number(item.rate) >= sellingPrice(product) ? 'font-medium text-red-700' : 'text-gray-600'}`} data-testid={`po-sale-price-${i}`}>
                          {!(sellingPrice(product) > 0) ? 'This product has no sale price yet. Add it on the product.'
                            : Number(item.rate) >= sellingPrice(product) ? `You sell this at ${formatCurrency(sellingPrice(product))}, so there is no profit. Raise its sale price on the product.`
                              : `You sell this at ${formatCurrency(sellingPrice(product))}. Receiving this order updates only the purchase price.`}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="mt-3 pt-3 border-t space-y-1.5 text-sm" data-testid="po-payable-summary">
                <div className="flex justify-between text-base font-bold text-ink">
                  <span>{billForm ? 'Bill total' : 'Order total'}</span>
                  <span data-testid="purchase-form-total">{formatCurrency(thisPoTotal)}</span>
                </div>
                {thisPoPaid > 0 && (
                  <div className="flex justify-between text-gray-600">
                    <span>{billForm ? 'Paid' : 'Advance paid'}</span>
                    <span className="font-semibold">{formatCurrency(thisPoPaid)}</span>
                  </div>
                )}
                {billForm ? formData.vendorId && (
                  <>
                    <div className="flex justify-between text-gray-600"><span>Left on this bill</span><span className="font-semibold">{formatCurrency(thisPoDue)}</span></div>
                    <div className="flex justify-between text-gray-600"><span>Owed from other bills</span><span className="font-semibold">{formatCurrency(previousPayable)}</span></div>
                    <div className="flex justify-between border-t pt-2 font-bold text-ink"><span>Total owed to vendor</span><span>{formatCurrency(previousPayable + thisPoDue)}</span></div>
                  </>
                ) : <p className="text-xs text-gray-600">Nothing is owed yet. The bill is made when you receive the order, for what really came.</p>}
              </div>
            </FormSection>

            <FormSection title={billForm ? 'Note' : 'Message to vendor'}>
              <div>
                <Textarea aria-label={billForm ? 'Note' : 'Message to vendor'} value={formData.notes} onChange={(e) => setFormData({ ...formData, notes: e.target.value })} rows={2} />
                {!billForm && <p className="mt-1 text-xs text-gray-500">The vendor reads this on the purchase order and in the WhatsApp message.</p>}
              </div>
            </FormSection>

            <DialogFooter className="gap-2">
              <DialogClose asChild><Button type="button" variant="outline"><X className="h-4 w-4 mr-1" />Cancel</Button></DialogClose>
              <Button type="submit" style={{ backgroundColor: '#c84208' }} className="text-white" disabled={saving}><Save className="h-4 w-4 mr-1" />{saving ? 'Saving...' : editing ? 'Update' : billForm ? 'Save bill' : 'Create order'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={viewOpen} onOpenChange={setViewOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><FileText className="h-5 w-5" />{viewData && isBill(viewData) ? 'Bill' : 'Purchase order'}</DialogTitle></DialogHeader>
          {viewData && (
            <div className="space-y-4">
              <div className="flex justify-between items-start p-3 rounded-lg" style={{ backgroundColor: '#FFF4EB' }}>
                <div><p className="text-xs uppercase text-gray-500">Number</p><p className="text-xl font-bold" style={{ color: '#c84208' }}>{viewData.poNumber}</p></div>
                <div className="space-y-1 text-right">{stateBadge(viewData)}</div>
              </div>
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div><p className="text-xs text-gray-500">Vendor</p><p className="font-semibold">{viewData.vendorName}</p></div>
                <div><p className="text-xs text-gray-500">Vendor&apos;s bill no.</p><p className="font-semibold">{viewData.vendorInvoiceNumber || '-'}</p></div>
                <div><p className="text-xs text-gray-500">Ordered on</p><p className="font-semibold">{formatDate(viewData.purchaseDate)}</p></div>
                <div><p className="text-xs text-gray-500">Expected arrival</p><p className="font-semibold">{formatDate(viewData.expectedDeliveryDate)}</p></div>
                <div><p className="text-xs text-gray-500">Received on</p><p className="font-semibold">{formatDate(viewData.actualDeliveryDate) || 'Not received'}</p></div>
                <div><p className="text-xs text-gray-500">Linked Order</p><p className="font-semibold" style={{ color: '#c84208' }}>{viewData.linkedOrderId || 'None'}</p></div>
              </div>
              <div>
                <p className="text-xs text-gray-500 uppercase mb-2">Items</p>
                <table className="w-full text-sm">
                  <thead><tr className="border-b bg-gray-50"><th className="text-left p-2">Item</th><th className="text-right p-2">Qty</th><th className="text-right p-2">Rate</th><th className="text-right p-2">Amount</th></tr></thead>
                  <tbody>
                    {(viewData.items || []).map((it, i) => (
                      <tr key={it.id || `${it.name}-${it.quantity}-${it.rate}-${i}`} className="border-b"><td className="p-2"><div className="flex items-center gap-2">{it.imageId && (pictureOf(it) ? <img src={pictureOf(it)} alt={`Picture of ${it.name}`} className="h-12 w-12 shrink-0 rounded border bg-white object-contain" /> : <span className="h-12 w-12 shrink-0 animate-pulse rounded border bg-muted" />)}<span>{purchaseLineName(it)}</span></div></td><td className="text-right p-2">{it.quantity}{it.orderedQuantity != null && it.orderedQuantity !== it.quantity && <span className="block text-xs text-gray-600">of {it.orderedQuantity}</span>}</td><td className="text-right p-2">{formatCurrency(it.rate)}</td><td className="text-right p-2 font-semibold">{formatCurrency(it.quantity * it.rate)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <dl className="space-y-1 rounded-lg bg-muted p-3 text-sm" data-testid="po-view-payable-summary">
                <div className="flex justify-between text-base font-bold text-ink"><dt>{isBill(viewData) ? 'Bill total' : 'Order total'}</dt><dd>{formatCurrency(viewData.totalAmount)}</dd></div>
                <div className="flex justify-between text-gray-600"><dt>{isBill(viewData) ? 'Paid' : 'Advance paid'}</dt><dd>{formatCurrency(viewData.paidAmount)}</dd></div>
                {isBill(viewData) && <div className="flex justify-between font-semibold text-red-700"><dt>Left to pay</dt><dd>{formatCurrency(purchaseOutstanding(viewData))}</dd></div>}
              </dl>
              {purchaseNotes(viewData.notes) && <div><p className="text-xs text-gray-500">{isBill(viewData) ? 'Note' : 'Message to vendor'}</p><p className="text-sm">{purchaseNotes(viewData.notes)}</p></div>}
              <div className="flex flex-wrap gap-2 pt-2 border-t">
                <Button type="button" variant="outline" onClick={() => navigate(`/purchases/orders/${viewData.id}`)}>
                  <Printer className="h-4 w-4 mr-2" />Open document
                </Button>
                {purchaseOutstanding(viewData) > 0 && (
                  <Button
                    type="button"
                    className="text-white"
                    style={{ backgroundColor: '#c84208' }}
                    onClick={() => openPayment(viewData)}
                  >
                    <CreditCard className="h-4 w-4 mr-2" />Pay bill
                  </Button>
                )}
                {isUpcoming(viewData) && <Button
                  type="button"
                  variant="outline"
                  className="text-green-700 border-green-200 hover:bg-green-50"
                  onClick={() => sendVendorWhatsApp(viewData, 'po')}
                >
                  <WhatsAppIcon className="h-4 w-4 mr-2" />Send PO to vendor
                </Button>}
                {isUpcoming(viewData) && (
                  <Button
                    type="button"
                    variant="outline"
                    className="text-sky-700 border-sky-200 hover:bg-sky-50"
                    onClick={() => sendVendorWhatsApp(viewData, 'delivery')}
                  >
                    <Truck className="h-4 w-4 mr-2" />Delivery reminder
                  </Button>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!paymentPurchase} onOpenChange={(open) => { if (!open && !paying) setPaymentPurchase(null); }}>
        <DialogContent className="max-w-md" data-testid="vendor-payment-dialog">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">{paymentPurchase && !isBill(paymentPurchase) ? 'Pay advance' : 'Pay bill'}</DialogTitle>
          </DialogHeader>
          {paymentPurchase && (
            <form onSubmit={saveVendorPayment} className="space-y-4 mt-2">
              <div className="rounded-xl border border-orange-100 bg-orange-50/60 p-3 text-sm" data-testid="vendor-pay-payable-summary">
                <p className="font-semibold text-gray-900">{paymentPurchase.vendorName || 'Vendor'}</p>
                <p className="text-gray-600 mt-1">{paymentPurchase.poNumber || paymentPurchase.purchaseNo || '-'}</p>
                {(() => {
                  const prev = vendorPreviousPayable(purchases, paymentPurchase.vendorId, paymentPurchase.id);
                  const thisRemaining = Math.max(0, Number(paymentPurchase.totalAmount) - Number(paymentPurchase.paidAmount));
                  const thisPay = Number(paymentData.amount) || 0;
                  const thisAfter = Math.max(0, thisRemaining - thisPay);
                  return (
                    <div className="mt-3 space-y-1">
                      <div className="flex justify-between"><span className="text-gray-600">Owed from other bills</span><span>{formatCurrency(prev)}</span></div>
                      <div className="flex justify-between"><span className="text-gray-600">Paying now</span><span>{formatCurrency(thisPay)}</span></div>
                      <div className="flex justify-between"><span className="text-gray-600">Left on this</span><span>{formatCurrency(thisAfter)}</span></div>
                      <div className={`flex justify-between pt-1 border-t border-orange-200 ${isBill(paymentPurchase) ? '' : 'hidden'}`}>
                        <span className="font-semibold">Total owed after this</span>
                        <strong style={{ color: '#c84208' }}>{formatCurrency(prev + thisAfter)}</strong>
                      </div>
                    </div>
                  );
                })()}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Payment Date</Label>
                  <Input type="date" value={paymentData.date} onChange={(e) => setPaymentData((p) => ({ ...p, date: e.target.value }))} required />
                </div>
                <div>
                  <Label>Payment Method</Label>
                  <Select value={paymentData.method} onValueChange={(method) => setPaymentData((p) => ({ ...p, method }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{paymentMethods.map((method) => <SelectItem key={method} value={method}>{method}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label>Amount *</Label>
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={paymentData.amount}
                  onChange={(e) => setPaymentData((p) => ({ ...p, amount: e.target.value }))}
                  required
                  autoFocus
                  data-testid="vendor-payment-amount"
                />
              </div>
              <div>
                <Label>Note</Label>
                <Textarea value={paymentData.notes} onChange={(e) => setPaymentData((p) => ({ ...p, notes: e.target.value }))} placeholder="Cheque no., transfer reference, etc." rows={2} />
              </div>
              <DialogFooter className="gap-2">
                <DialogClose asChild><Button type="button" variant="outline" disabled={paying}>Cancel</Button></DialogClose>
                <Button type="submit" style={{ backgroundColor: '#c84208' }} className="text-white" disabled={paying} data-testid="save-vendor-payment">
                  <CreditCard className="h-4 w-4 mr-2" />{paying ? 'Saving…' : 'Record payment'}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {receiving && <ReceivePurchaseDialog key={receiving.id} purchase={receiving} saving={busyId === receiving.id} onClose={() => setReceiving(null)} onReceive={receive} />}

      <ProductQuickCreate
        open={quickProduct.open}
        initialName={quickProduct.name}
        onOpenChange={(open) => setQuickProduct((q) => ({ ...q, open }))}
        onCreated={(created) => {
          setProducts((list) => [created, ...list]);
          pickProduct(quickProduct.index, created);
        }}
      />
    </div>
  );
};

export default Purchases;
