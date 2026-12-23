import { vendorPaymentRequestId } from '@/utils/vendorPaymentAllocation';
import { preparePaymentChime } from '@/utils/paymentSound';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { purchasesAPI, vendorsAPI, ordersAPI, productsAPI, paymentsAPI, expensesAPI, settingsAPI } from '@/services/api';
import { clearGasCache } from '@/services/gasClient';
import { formatCurrency, formatDate, toDateInputValue, PO_WORKFLOW_STATUSES, normalizePoStatus, isPoPayable, isPoReceived } from '@/utils/helpers';
import { sortBy } from '@/utils/sortBy';
import SortBar from '@/components/shared/SortBar';
import PageHeader from '@/components/shared/PageHeader';
import PurchaseSectionNav from './PurchaseSectionNav';
import purchaseDeadline from '@/utils/purchaseDeadline';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { openWhatsAppChat } from '@/services/notifications';
import { finishPaymentRecording } from '@/utils/paymentActions';
import { showVendorPaymentNotification } from '@/utils/vendorPaymentMessage';
import { useBrand } from '@/context/BrandContext';
import ProductPicker from '@/components/shared/ProductPicker';
import { Plus, Search, Edit, Trash2, ShoppingBag, PackageCheck, Paperclip, X, Save, FileText, PackagePlus, Building2, Truck, CreditCard, CalendarDays, Clock3, MoreHorizontal } from 'lucide-react';
import { WhatsAppIcon } from '@/components/shared/WhatsAppIcon';
import { toast } from 'sonner';

const PO_STATUS = PO_WORKFLOW_STATUSES;
const isOpenPurchase = (purchase) => isPoPayable(purchase.status) && !isPoReceived(purchase.status);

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
    if (!isPoPayable(p.status, p)) return sum;
    return sum + Math.max(0, Number(p.totalAmount || 0) - Number(p.paidAmount || 0));
  }, 0);
}

const emptyPurchase = {
  vendorId: '', vendorInvoiceNumber: '',
  purchaseDate: new Date().toISOString().split('T')[0],
  expectedDeliveryDate: '', actualDeliveryDate: '',
  status: 'Draft',
  linkedOrderId: '',
  items: [{ _key: 'i_init', productId: '', name: '', quantity: 1, rate: 0, unit: 'piece', variationId: '', variationName: '' }],
  notes: '', totalAmount: 0, paidAmount: 0, poNumber: '',
};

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
    status: normalizePoStatus(p.status || 'Draft', p),
    notes: p.notes || '',
  };
};

const Purchases = () => {
  const navigate = useNavigate();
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
  const [formData, setFormData] = useState(emptyPurchase);
  const [saving, setSaving] = useState(false);
  const [paymentPurchase, setPaymentPurchase] = useState(null);
  const [paymentData, setPaymentData] = useState({ amount: 0, method: 'Cash', date: new Date().toISOString().split('T')[0], notes: '' });
  const [paymentMethods, setPaymentMethods] = useState(['Cash', 'Bank Transfer', 'UPI', 'Card', 'Cheque']);
  const [paying, setPaying] = useState(false);
  const [searchParams] = useSearchParams();
  const ackPrefillDone = useRef(false);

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
      ...emptyPurchase,
      items: [{
        _key: 'i_ack',
        variationId: variation?.id || '',
        variationName: variation?.name || '',
        productId: product?.id || '',
        name: product?.name || pid,
        quantity: qty,
        rate: Number(product?.costPrice ?? product?.purchasePrice ?? product?.rate ?? 0) || 0,
        unit: product?.unit || 'piece',
      }],
    });
    setDialogOpen(true);
  }, [searchParams, products, loading]);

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
      || String(p.vendorInvoiceNumber || '').toLowerCase().includes(q);
    const matchStatus = !statusFilter || p.status === statusFilter;
    return matchS && matchStatus;
  });

  const sorted = useMemo(() => sortBy(filtered, sort, {
    date: (p) => p.purchaseDate || p.date || '',
    purchaseDate: (p) => p.purchaseDate || p.date || '',
    vendorName: (p) => p.vendorName || '',
    totalAmount: (p) => Number(p.totalAmount ?? p.total ?? 0) || 0,
    total: (p) => Number(p.totalAmount ?? p.total ?? 0) || 0,
    status: (p) => p.status || '',
    poNumber: (p) => p.poNumber || '',
  }), [filtered, sort]);
  const openPurchases = sorted.filter(isOpenPurchase);
  const closedPurchases = sorted.filter((purchase) => !isOpenPurchase(purchase));

  const stats = {
    total: purchases.length,
    pending: purchases.filter(isOpenPurchase).length,
    received: purchases.filter((p) => isPoReceived(p.status)).length,
    totalValue: purchases.reduce((s, p) => s + (p.totalAmount || 0), 0),
    unpaid: purchases.filter((p) => isPoPayable(p.status))
      .reduce((s, p) => s + Math.max(0, (p.totalAmount || 0) - (p.paidAmount || 0)), 0),
  };

  const openCreate = () => { setEditing(null); setFormData(emptyPurchase); setDialogOpen(true); };
  const openEdit = (p) => {
    const row = normalizePurchase(p);
    setEditing(row);
    setFormData({
      ...emptyPurchase,
      ...row,
      purchaseDate: toDateInputValue(row.purchaseDate) || emptyPurchase.purchaseDate,
      expectedDeliveryDate: toDateInputValue(row.expectedDeliveryDate),
      actualDeliveryDate: toDateInputValue(row.actualDeliveryDate),
      status: normalizePoStatus(row.status, row),
      items: (row.items?.length ? row.items : emptyPurchase.items).map((it, i) => ({
        ...it,
        _key: it._key || it.id || `i_${i}`,
        productId: it.productId || '',
      })),
      paidAmount: row.paidAmount || 0,
    });
    setDialogOpen(true);
  };
  const openView = (p) => { setViewData(normalizePurchase(p)); setViewOpen(true); };

  const calcTotal = () => formData.items.reduce((s, i) => s + (Number(i.quantity) * Number(i.rate)), 0);

  const previousPayable = useMemo(
    () => vendorPreviousPayable(purchases, formData.vendorId, editing?.id),
    [purchases, formData.vendorId, editing],
  );

  const thisPoTotal = calcTotal();
  const thisPoPaid = Number(formData.paidAmount) || 0;
  const thisPoDue = Math.max(0, thisPoTotal - thisPoPaid);
  const totalPayable = previousPayable + thisPoDue;

  const updateItem = (i, field, value) => {
    const items = [...formData.items];
    items[i] = { ...items[i], [field]: value };
    setFormData({ ...formData, items });
  };

  const pickProduct = (i, product) => {
    const items = [...formData.items];
    if (!product) {
      items[i] = { ...items[i], productId: '', name: '', variationId: '', variationName: '' };
      setFormData({ ...formData, items });
      return;
    }
    items[i] = {
      ...items[i],
      productId: product.id,
      name: product.name || items[i].name,
      rate: product.costPrice ?? product.purchasePrice ?? items[i].rate,
      unit: product.unit || items[i].unit || 'piece',
      variationId: '',
      variationName: '',
    };
    setFormData({ ...formData, items });
  };

  const addItem = () => setFormData({
    ...formData,
    items: [...formData.items, { _key: `i_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, productId: '', name: '', quantity: 1, rate: 0, unit: 'piece', variationId: '', variationName: '' }],
  });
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

  const buildPoMessage = (purchase, type) => {
    const companyName = company?.name || 'Amazon Printing Services';
    const vendorName = purchase.vendorName || 'Vendor';
    const po = purchase.poNumber || purchase.purchaseNo || purchase.id || '';
    const date = purchase.purchaseDate || purchase.date || '';
    const delivery = purchase.expectedDeliveryDate || '';
    const total = formatCurrency(purchase.totalAmount || purchase.total || 0);
    const items = (purchase.items || [])
      .slice(0, 8)
      .map((it, i) => `${i + 1}. ${it.name || 'Item'} × ${it.quantity || 0}`)
      .join('\n');
    const more = (purchase.items || []).length > 8
      ? `\n… +${(purchase.items || []).length - 8} more`
      : '';

    if (type === 'delivery') {
      return (
        `Dear ${vendorName},\n\n`
        + `*Reminder — Delivery*\n\n`
        + `Please deliver PO *${po}* as per schedule.`
        + (delivery ? `\nExpected delivery: *${formatDate(delivery)}*` : '')
        + `\n\nPO total: ${total}`
        + (items ? `\n\nItems:\n${items}${more}` : '')
        + `\n\nKindly confirm delivery status.\n\nThank you.\n${companyName}`
      );
    }

    // Default: PO created / order placed with vendor
    return (
      `Dear ${vendorName},\n\n`
      + `*Purchase Order*\n\n`
      + `Please find our purchase order *${po}*.`
      + (date ? `\nPO date: ${formatDate(date)}` : '')
      + (delivery ? `\nExpected delivery: *${formatDate(delivery)}*` : '')
      + `\n\nTotal amount: ${total}`
      + (items ? `\n\nItems:\n${items}${more}` : '')
      + (purchase.notes ? `\n\nNotes: ${purchase.notes}` : '')
      + `\n\nPlease confirm availability and delivery.\n\nThank you.\n${companyName}`
    );
  };

  const sendVendorWhatsApp = (purchase, type = 'po') => {
    const phone = vendorPhoneFor(purchase, purchase.vendorName);
    if (!phone) {
      toast.error('Vendor WhatsApp phone missing — add phone in Vendors');
      return;
    }
    const msg = buildPoMessage(purchase, type);
    const result = openWhatsAppChat(phone, msg);
    if (!result.ok) toast.error('Could not open WhatsApp');
    else if (type === 'delivery') toast.message('Delivery reminder opened — tap Send');
    else toast.message('PO message opened — tap Send');
  };

  const createVendorPayment = async ({ vendorName, vendorPhone, amount, refId, poNumber, method, date, notes, totalAmount, balanceDue, playChime }) => {
    if (!paymentsAPI?.create || !(Number(amount) > 0)) return;
    try {
      const payment = {
        type: 'outflow',
        vendorBill: true,
        amount: Number(amount),
        vendorName: vendorName || '',
        refId: refId || poNumber || '',
        date: date || new Date().toISOString().split('T')[0],
        category: 'Purchase Payment',
        method: method || 'Cash',
        party: vendorName || '',
        partyPhone: vendorPhone || '',
        phone: vendorPhone || '',
        reference: poNumber || refId || '',
        notes: notes || `Vendor payment — PO ${poNumber || refId || ''}`,
        totalAmount: Number(totalAmount != null ? totalAmount : amount),
        balanceDue: Number(balanceDue != null ? balanceDue : 0),
      };
      const res = await paymentsAPI.create(payment);
      playChime?.();
      const saved = res?.data || payment;
      const slip = await finishPaymentRecording(saved, {
        company: company || {},
        extras: {
          customerName: vendorName,
          customerPhone: vendorPhone,
          reference: poNumber || refId || '',
          notes: payment.notes,
          totalAmount: payment.totalAmount,
          balanceDue: payment.balanceDue,
          category: 'Purchase Payment',
        },
        notify: false,
        sendEmail: false,
      });
      showVendorPaymentNotification(slip, saved.whatsapp, company);
    } catch (err) {
      console.error('Payment create failed', err);
      toast.error('Purchase saved but payment record failed');
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!formData.vendorId) {
      toast.error('Select a vendor — or add a new vendor first');
      return;
    }
    if (!formData.items.every((it) => it.productId)) {
      toast.error('Select a catalog product on every line — or add a new product');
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
    setSaving(true);
    const vendor = vendors.find((v) => String(v.id) === String(formData.vendorId));
    if (!vendor) {
      toast.error('Selected vendor not found — refresh the list and select again');
      setSaving(false);
      return;
    }
    const totalAmount = calcTotal();
    let paidAmount = Number(formData.paidAmount) || 0;
    if (paidAmount > totalAmount) paidAmount = totalAmount;
    const payload = {
      vendorId: String(vendor.id),
      vendorName: String(vendor.name || '').trim(),
      vendorInvoiceNumber: formData.vendorInvoiceNumber || '',
      purchaseDate: toDateInputValue(formData.purchaseDate) || new Date().toISOString().split('T')[0],
      date: toDateInputValue(formData.purchaseDate) || new Date().toISOString().split('T')[0],
      expectedDeliveryDate: toDateInputValue(formData.expectedDeliveryDate) || '',
      actualDeliveryDate: formData.status === 'Received'
        ? (toDateInputValue(formData.actualDeliveryDate) || new Date().toISOString().split('T')[0])
        : (toDateInputValue(formData.actualDeliveryDate) || ''),
      status: normalizePoStatus(formData.status || 'Draft'),
      linkedOrderId: formData.linkedOrderId || '',
      items: formData.items.map(({ productId, name, quantity, rate, unit, variationId, variationName }) => ({
        productId, name, quantity: Number(quantity) || 0, rate: Number(rate) || 0, unit: unit || 'piece',
        variationId: variationId || '', variationName: variationName || '',
      })),
      notes: formData.notes || '',
      totalAmount,
      total: totalAmount,
      paidAmount,
      paid: paidAmount,
      poNumber: formData.poNumber || editing?.poNumber || '',
      purchaseNo: formData.poNumber || editing?.poNumber || '',
      paymentStatus: paidAmount >= totalAmount && totalAmount > 0 ? 'Paid'
        : paidAmount > 0 ? 'Partially Paid' : 'Unpaid',
    };
    const paymentAmount = Math.max(0, paidAmount - (Number(editing?.paidAmount) || 0));
    const playChime = paymentAmount > 0 && isPoPayable(payload.status) ? preparePaymentChime() : undefined;
    try {
      let saved;
      const wasReceived = isPoReceived(editing?.status);
      if (editing) {
        const res = await purchasesAPI.update(editing.id, payload);
        saved = normalizePurchase(res.data || { ...editing, ...payload });
        toast.success('Updated');
      } else {
        const res = await purchasesAPI.create(payload);
        saved = normalizePurchase(res.data || payload);
        toast.success('Purchase order created');
        if (payload.status === 'Submitted') {
          sendVendorWhatsApp({ ...saved, vendorName: vendor?.name || payload.vendorName }, 'po');
        }
      }

      if (
        editing
        && normalizePoStatus(editing.status) === 'Draft'
        && payload.status === 'Submitted'
      ) {
        sendVendorWhatsApp({ ...saved, vendorName: vendor?.name || payload.vendorName }, 'po');
      }

      if (paymentAmount > 0 && isPoPayable(payload.status)) {
        await createVendorPayment({
          playChime,
          vendorName: vendor?.name || payload.vendorName,
          vendorPhone: vendor?.phone || '',
          amount: paymentAmount,
          refId: saved?.id || editing?.id,
          poNumber: saved?.poNumber || editing?.poNumber,
          method: 'Cash',
          date: payload.purchaseDate,
          totalAmount,
          balanceDue: Math.max(0, totalAmount - paidAmount),
        });
      }

      if (formData.status === 'Received' && !wasReceived) {
        toast.success('Purchase received — inventory updated from this PO');
      }

      setDialogOpen(false);
      fetchAll();
    } catch (err) {
      console.error(err);
      toast.error('Failed');
    } finally { setSaving(false); }
  };

  const markReceived = async (p) => {
    if (!window.confirm('Mark as received? Inventory will update automatically from this PO.')) return;
    const row = normalizePurchase(p);
    try {
      await purchasesAPI.update(row.id, {
        ...row,
        vendorId: row.vendorId,
        vendorName: row.vendorName,
        purchaseDate: row.purchaseDate,
        items: row.items,
        totalAmount: row.totalAmount,
        paidAmount: row.paidAmount,
        status: 'Received',
        actualDeliveryDate: new Date().toISOString().split('T')[0],
      });
      toast.success('Marked received. Inventory updated from this purchase.');
      if (row.linkedOrderId) toast.info(`Linked order ${row.linkedOrderId} is Ready for Delivery when stock covers it.`);
      fetchAll();
    } catch (err) {
      console.error(err);
      toast.error('Failed');
    }
  };

  const handleDelete = async (id) => {
    if (window.confirm('Delete this purchase?')) {
      try { await purchasesAPI.delete(id); toast.success('Deleted'); fetchAll(); }
      catch (e) { toast.error('Failed'); }
    }
  };

  const openPayment = (purchase) => {
    const row = normalizePurchase(purchase);
    if (!isPoPayable(row.status)) {
      toast.error('Cancelled or reversed purchases cannot be paid');
      return;
    }
    const outstanding = Math.max(0, row.totalAmount - row.paidAmount);
    if (!(outstanding > 0)) {
      toast.message('This vendor bill is already fully paid');
      return;
    }
    setPaymentPurchase(row);
    setPaymentData({
      amount: outstanding,
      requestId: vendorPaymentRequestId(),
      method: paymentMethods[0] || 'Cash',
      date: new Date().toISOString().split('T')[0],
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
      const poNumber = paymentPurchase.poNumber || paymentPurchase.purchaseNo || paymentPurchase.id;
      const notes = paymentData.notes || `Vendor bill payment — PO ${poNumber}`;
      const payBody = {
        amount,
        requestId: paymentData.requestId,
        date: paymentData.date,
        method: paymentData.method,
        notes,
        partyPhone: vendor?.phone || '',
        partyEmail: vendor?.email || '',
      };

      let result;
      try {
        const res = await purchasesAPI.pay(paymentPurchase.id, payBody);
        result = res?.data || {};
      } catch (atomicErr) {
        // Only a confirmed missing route is safe to retry through the legacy flow.
        if (atomicErr.response?.status !== 404
          || !/^not found:/i.test(atomicErr.response?.data?.message || '')) throw atomicErr;
        console.warn('Atomic pay endpoint unavailable, using fallback', atomicErr);
        const paidAmount = Number(paymentPurchase.paidAmount) + amount;
        const fullyPaid = paidAmount >= Number(paymentPurchase.totalAmount);
        const purchaseStatus = isPoReceived(paymentPurchase.status)
          ? 'Received'
          : (paymentPurchase.status || 'Submitted');
        await purchasesAPI.update(paymentPurchase.id, {
          ...paymentPurchase,
          paidAmount,
          paid: paidAmount,
          status: purchaseStatus,
          paymentStatus: fullyPaid ? 'Paid' : 'Partially Paid',
        });
        const payment = {
          date: paymentData.date,
          type: 'outflow',
          vendorBill: true,
          category: 'Purchase Payment',
          method: paymentData.method,
          vendorId: paymentPurchase.vendorId || '',
          vendorName: paymentPurchase.vendorName || '',
          party: paymentPurchase.vendorName || '',
          partyPhone: vendor?.phone || '',
          phone: vendor?.phone || '',
          reference: poNumber,
          refId: paymentPurchase.id,
          amount,
          totalAmount: paymentPurchase.totalAmount,
          balanceDue: Math.max(0, outstanding - amount),
          notes,
        };
        const payRes = await paymentsAPI.create(payment);
        await expensesAPI.create({
          date: paymentData.date,
          category: 'Purchase Payment',
          amount,
          description: `Vendor bill payment · ${paymentPurchase.vendorName || 'Vendor'} · PO ${poNumber}`,
          paymentMethod: paymentData.method,
        });
        result = {
          purchase: { paidAmount, outstanding: Math.max(0, outstanding - amount) },
          payment: { ...payment, ...(payRes?.data || {}) },
          whatsapp: payRes?.data?.whatsapp,
        };
      }

      playChime?.();
      const savedPayment = {
        type: 'outflow',
        category: 'Purchase Payment',
        party: paymentPurchase.vendorName || '',
        partyPhone: vendor?.phone || result?.payment?.partyPhone || '',
        amount,
        method: paymentData.method,
        reference: poNumber,
        date: paymentData.date,
        notes,
        totalAmount: Number(paymentPurchase.totalAmount) || 0,
        balanceDue: Number(result?.payment?.balanceDue ?? Math.max(0, outstanding - amount)) || 0,
        ...(result?.payment || {}),
      };
      try {
        const slip = await finishPaymentRecording(savedPayment, {
          company: company || {},
          extras: {
            customerName: paymentPurchase.vendorName,
            customerPhone: savedPayment.partyPhone,
            reference: poNumber,
            notes,
            totalAmount: savedPayment.totalAmount,
            balanceDue: savedPayment.balanceDue,
            category: 'Purchase Payment',
          },
          notify: false,
          sendEmail: false,
        });
        showVendorPaymentNotification(slip, result.whatsapp, company);
      } catch (slipErr) {
        console.warn('Vendor payment slip/WhatsApp failed', slipErr);
      }

      clearGasCache();
      setPaymentPurchase(null);
      const remaining = Number(result?.purchase?.outstanding ?? Math.max(0, outstanding - amount));
      toast.success(remaining <= 0 ? 'Vendor bill paid in full' : 'Partial vendor payment recorded');
      fetchAll();
    } catch (err) {
      console.error('Vendor payment failed', err);
      toast.error(err?.response?.data?.message || err?.message || 'Payment could not be recorded');
    } finally {
      setPaying(false);
    }
  };

  const statusColor = (s) => ({
    Draft: 'bg-gray-100 text-gray-800',
    Submitted: 'bg-blue-100 text-blue-800',
    Ordered: 'bg-blue-100 text-blue-800',
    'Partial Paid': 'bg-yellow-100 text-yellow-800',
    'Fully Paid': 'bg-emerald-100 text-emerald-800',
    Received: 'bg-green-100 text-green-800',
    Reversed: 'bg-purple-100 text-purple-800',
    Cancelled: 'bg-red-100 text-red-800',
    'Purchase Order': 'bg-blue-100 text-blue-800',
    'In Transit': 'bg-yellow-100 text-yellow-800',
  }[s] || 'bg-gray-100');

  const renderPurchaseActions = (purchase) => {
    const canReceive = isOpenPurchase(purchase);
    const balance = Math.max(0, Number(purchase.totalAmount) - Number(purchase.paidAmount));
    return (
      <div className="flex flex-wrap items-center justify-end gap-1">
        {isPoPayable(purchase.status) && balance > 0 && (
          <Button size="sm" variant="ghost" className="min-h-8 px-2 text-emerald-800"
            onClick={() => openPayment(purchase)} data-testid={`pay-vendor-bill-${purchase.id}`}>
            <CreditCard className="h-4 w-4" /> Pay
          </Button>
        )}
        <Button size="sm" variant="outline" className="min-h-8 px-2" onClick={() => openView(purchase)}>Details</Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" size="icon" variant="ghost" className="h-8 w-8"
              aria-label={`More actions for ${purchase.poNumber || 'purchase order'}`}>
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {canReceive && (
              <DropdownMenuItem onSelect={() => markReceived(purchase)}>
                <PackageCheck className="mr-2 h-4 w-4" /> Mark received
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => openEdit(purchase)}>
              <Edit className="mr-2 h-4 w-4" /> Edit purchase order
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => sendVendorWhatsApp(purchase, 'po')}>
              <WhatsAppIcon className="mr-2 h-4 w-4" /> WhatsApp purchase order
            </DropdownMenuItem>
            {canReceive && (
              <DropdownMenuItem onSelect={() => sendVendorWhatsApp(purchase, 'delivery')}>
                <Truck className="mr-2 h-4 w-4" /> Delivery reminder
              </DropdownMenuItem>
            )}
            <DropdownMenuItem className="text-red-700 focus:text-red-800" onSelect={() => handleDelete(purchase.id)}>
              <Trash2 className="mr-2 h-4 w-4" /> Delete purchase order
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  };

  return (
    <div className="erp-page space-y-6" data-testid="purchases-page">
      <PageHeader
        title="Purchases"
        subtitle="Manage supplier orders, delivery deadlines and vendor payments."
        actions={(
          <Button onClick={openCreate} data-testid="add-purchase-button">
            <Plus className="h-4 w-4" /> New PO
          </Button>
        )}
      />
      <PurchaseSectionNav />

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <Card><CardContent className="p-4"><p className="text-xs text-gray-500 uppercase font-medium mb-1">Total POs</p><p className="text-2xl font-bold">{stats.total}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-gray-500 uppercase font-medium mb-1">Pending</p><p className="text-2xl font-bold text-yellow-600">{stats.pending}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-gray-500 uppercase font-medium mb-1">Received</p><p className="text-2xl font-bold text-green-600">{stats.received}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-gray-500 uppercase font-medium mb-1">Total Value</p><p className="text-xl font-bold" style={{ color: '#c84208' }}>{formatCurrency(stats.totalValue)}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-gray-500 uppercase font-medium mb-1">Payable</p><p className="text-xl font-bold text-red-600">{formatCurrency(stats.unpaid)}</p></CardContent></Card>
      </div>

      <Card><CardContent className="p-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-2 relative">
            <Search className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
            <Input placeholder="Search by PO or vendor..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" data-testid="purchase-search" />
          </div>
          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v === 'all' ? undefined : v)}>
            <SelectTrigger><SelectValue placeholder="All Statuses" /></SelectTrigger>
            <SelectContent><SelectItem value="all">All Statuses</SelectItem>{PO_STATUS.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="mt-3 max-w-md">
          <SortBar value={sort} onChange={setSort} options={PURCHASE_SORT_OPTS} />
        </div>
      </CardContent></Card>

      <section aria-labelledby="purchase-orders-heading">
        <h2 id="purchase-orders-heading" className="mb-3 font-display text-xl font-bold text-ink">Purchase orders</h2>
        {loading ? <div className="erp-panel p-5 text-center text-muted-foreground">Loading purchases…</div>
          : sorted.length === 0 ? (
            <div className="erp-panel px-5 py-8 text-center">
              <ShoppingBag className="mx-auto mb-3 h-8 w-8 text-primary" aria-hidden="true" />
              <p className="mb-3 text-sm text-muted-foreground">
                {purchases.length ? 'No purchase orders match these filters.' : 'No purchase orders yet.'}
              </p>
              {!purchases.length && <Button onClick={openCreate}><Plus className="h-4 w-4" /> Create first PO</Button>}
            </div>
          ) : (
            <div className="space-y-5">
              {openPurchases.length > 0 && (
                <section aria-labelledby="open-purchases-heading">
                  <h3 id="open-purchases-heading" className="mb-2 text-sm font-bold text-muted-foreground">Open purchase orders</h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                    {openPurchases.map((purchase) => {
                      const deadline = purchaseDeadline(purchase.expectedDeliveryDate, purchase.status, deadlineNow);
                      const title = purchase.poNumber || 'Purchase order';
                      return (
                        <article
                          key={purchase.id}
                          className={`erp-panel min-w-0 border-t-[3px] p-3.5 ${deadline.tone === 'overdue' ? 'border-t-red-500' : 'border-t-primary/60'}`}
                          data-testid={`purchase-row-${purchase.id}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h3 className="break-words font-display text-lg font-bold leading-tight text-ink">{purchase.vendorName || 'Vendor unspecified'}</h3>
                              <p className="mt-1 break-words text-xs font-semibold text-muted-foreground">{title}</p>
                            </div>
                            <Badge className={`shrink-0 ${statusColor(purchase.status)}`}>{purchase.status}</Badge>
                          </div>

                          <dl className="my-3 grid grid-cols-2 gap-2 rounded-lg bg-muted px-2.5 py-2 text-xs">
                            <div className="min-w-0">
                              <dt className="flex items-center gap-1 text-muted-foreground">
                                <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Deadline
                              </dt>
                              <dd className="mt-1 font-bold text-ink">
                                {purchase.expectedDeliveryDate ? (
                                  <time dateTime={purchase.expectedDeliveryDate}>{formatDate(purchase.expectedDeliveryDate)}</time>
                                ) : 'Not set'}
                              </dd>
                            </div>
                            <div className="min-w-0">
                              <dt className="flex items-center gap-1 text-muted-foreground">
                                <Clock3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Remaining time
                              </dt>
                              <dd className={`mt-1 font-bold ${{
                                overdue: 'text-red-700',
                                soon: 'text-orange-800',
                                closed: 'text-muted-foreground',
                              }[deadline.tone] || 'text-ink'}`} data-testid={`purchase-remaining-${purchase.id}`}>
                                {deadline.label}
                              </dd>
                            </div>
                          </dl>

                          <div className="flex flex-wrap items-end justify-between gap-2">
                            <div className="min-w-0 text-xs">
                              <p className="break-words font-bold text-ink">{formatCurrency(purchase.totalAmount)}</p>
                              <p className="text-muted-foreground">{formatCurrency(purchase.paidAmount || 0)} paid</p>
                            </div>
                            {renderPurchaseActions(purchase)}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}
              {closedPurchases.length > 0 && (
                <section aria-labelledby="closed-purchases-heading" className="erp-panel min-w-0 p-3 sm:p-4">
                  <h3 id="closed-purchases-heading" className="mb-3 font-display text-lg font-bold text-ink">Closed purchase orders</h3>
                  <div className="overflow-x-auto rounded-md" role="region" aria-labelledby="closed-purchases-heading" tabIndex={0}>
                    <table className="w-full min-w-[720px] text-left text-sm" aria-labelledby="closed-purchases-heading">
                      <thead className="border-b bg-muted text-xs font-semibold text-muted-foreground">
                        <tr>
                          <th scope="col" className="px-3 py-2">PO #</th>
                          <th scope="col" className="px-3 py-2">Vendor</th>
                          <th scope="col" className="px-3 py-2">Date</th>
                          <th scope="col" className="px-3 py-2">Delivery</th>
                          <th scope="col" className="px-3 py-2">Status</th>
                          <th scope="col" className="px-3 py-2 text-right">Paid</th>
                          <th scope="col" className="px-3 py-2 text-right">Amount</th>
                          <th scope="col" className="px-3 py-2 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {closedPurchases.map((purchase) => (
                          <tr key={purchase.id} className="hover:bg-muted/50" data-testid={`purchase-row-${purchase.id}`}>
                            <th scope="row" className="px-3 py-2 font-bold text-ink">
                              {purchase.poNumber || 'Purchase order'}
                              {purchase.vendorInvoiceNumber && <p className="text-xs font-normal text-muted-foreground">Inv: {purchase.vendorInvoiceNumber}</p>}
                              {purchase.linkedOrderId && <p className="text-xs font-normal text-primary">{purchase.linkedOrderId}</p>}
                            </th>
                            <td className="px-3 py-2">{purchase.vendorName || 'Vendor unspecified'}</td>
                            <td className="whitespace-nowrap px-3 py-2">{formatDate(purchase.purchaseDate) || '—'}</td>
                            <td className="whitespace-nowrap px-3 py-2">{formatDate(purchase.actualDeliveryDate || purchase.expectedDeliveryDate) || '—'}</td>
                            <td className="px-3 py-2"><Badge className={statusColor(purchase.status)}>{purchase.status}</Badge></td>
                            <td className="whitespace-nowrap px-3 py-2 text-right">{formatCurrency(purchase.paidAmount)}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-right font-bold text-ink">{formatCurrency(purchase.totalAmount)}</td>
                            <td className="px-3 py-2">{renderPurchaseActions(purchase)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
          )}
      </section>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle className="text-2xl font-bold" style={{ color: '#24211e' }}>{editing ? 'Edit PO' : 'New Purchase Order'}</DialogTitle></DialogHeader>
          <form onSubmit={handleSave} className="space-y-3 mt-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <Label>Vendor *</Label>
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
                  value={formData.vendorId ? String(formData.vendorId) : undefined}
                  onValueChange={(v) => {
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
                    {vendors.map((v) => (
                      <SelectItem key={String(v.id)} value={String(v.id)}>{v.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {formData.vendorName ? (
                  <p className="text-[11px] text-gray-500 mt-1">Selected: {formData.vendorName}</p>
                ) : null}
                {!vendors.length && (
                  <p className="text-[11px] text-red-600 mt-1">
                    No vendors yet —{' '}
                    <button type="button" className="underline font-medium" onClick={() => navigate('/purchases/vendors?new=1')}>
                      Add New Vendor
                    </button>
                  </p>
                )}
              </div>
              <div><Label>Vendor Invoice #</Label><Input value={formData.vendorInvoiceNumber} onChange={(e) => setFormData({ ...formData, vendorInvoiceNumber: e.target.value })} /></div>
              <div>
                <Label>Purchase Date</Label>
                <Input
                  type="date"
                  value={toDateInputValue(formData.purchaseDate)}
                  onChange={(e) => setFormData({ ...formData, purchaseDate: e.target.value })}
                  data-testid="purchase-date"
                />
              </div>
              <div>
                <Label>Expected Delivery</Label>
                <Input
                  type="date"
                  value={toDateInputValue(formData.expectedDeliveryDate)}
                  onChange={(e) => setFormData({ ...formData, expectedDeliveryDate: e.target.value })}
                  data-testid="expected-delivery-date"
                />
              </div>
              <div><Label>Status</Label>
                <Select
                  value={PO_STATUS.includes(formData.status) ? formData.status : 'Draft'}
                  onValueChange={(v) => setFormData({ ...formData, status: v })}
                >
                  <SelectTrigger data-testid="purchase-status"><SelectValue /></SelectTrigger>
                  <SelectContent>{PO_STATUS.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div><Label>Paid Amount</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={formData.paidAmount}
                  onChange={(e) => setFormData({ ...formData, paidAmount: parseFloat(e.target.value) || 0 })}
                  data-testid="paid-amount"
                />
              </div>
              <div className="col-span-2"><Label>Linked Customer Order</Label>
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
                  Only open orders (not Delivered / Cancelled). Auto-updates to &quot;Ready for Delivery&quot; when PO is received.
                </p>
                {!linkableOrders.length && (
                  <p className="text-[11px] text-amber-700 mt-1">No open customer orders available to link.</p>
                )}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <Label>Items</Label>
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => navigate('/warehouse/products?new=1')}>
                    <PackagePlus className="h-3 w-3 mr-1" />Add New Product
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={addItem}><Plus className="h-3 w-3 mr-1" />Add Item</Button>
                </div>
              </div>
              {!products.length && (
                <div className="mb-2 rounded-lg border border-dashed border-orange-300 bg-orange-50/60 p-3 text-center text-sm">
                  Catalog empty —{' '}
                  <button type="button" className="underline font-medium text-orange-700" onClick={() => navigate('/warehouse/products?new=1')}>
                    Add New Product
                  </button>
                </div>
              )}
              <div className="space-y-2">
                {formData.items.map((item, i) => {
                  const product = products.find((p) => String(p.id) === String(item.productId));
                  const vars = Array.isArray(product?.variations) ? product.variations : [];
                  return (
                    <div key={item._key || item.id || `item-${i}`} className="space-y-2 p-2 border rounded">
                      <ProductPicker
                        catalog={products}
                        value={item.productId || ''}
                        selectedName={item.name}
                        onSelect={(p) => pickProduct(i, p)}
                        onAddNew={() => navigate('/warehouse/products?new=1')}
                        allowCreate
                        label="Product * (search and select)"
                        placeholder="Search product or service by name"
                        inlineSuggestions
                        testId={`product-select-${i}`}
                        required
                      />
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
                      <div className="grid grid-cols-12 gap-2 items-end">
                        <div className="col-span-3"><Label className="text-xs">Qty</Label><Input type="number" min="1" value={item.quantity} onChange={(e) => updateItem(i, 'quantity', parseInt(e.target.value) || 0)} /></div>
                        <div className="col-span-3"><Label className="text-xs">Purchase Price</Label><Input type="number" step="0.01" min="0" value={item.rate} onChange={(e) => updateItem(i, 'rate', parseFloat(e.target.value) || 0)} /></div>
                        <div className="col-span-4"><Label className="text-xs">Subtotal</Label><Input disabled value={formatCurrency(item.quantity * item.rate)} /></div>
                        <div className="col-span-2 flex justify-end"><Button type="button" size="icon" variant="ghost" onClick={() => removeItem(i)}><Trash2 className="h-4 w-4 text-red-600" /></Button></div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="mt-3 pt-3 border-t space-y-1.5 text-sm" data-testid="po-payable-summary">
                <div className="flex justify-between text-gray-600">
                  <span>Previous payable</span>
                  <span className="font-semibold">{formatCurrency(previousPayable)}</span>
                </div>
                <div className="flex justify-between text-gray-600">
                  <span>This PO payment</span>
                  <span className="font-semibold">{formatCurrency(thisPoPaid)}</span>
                </div>
                <div className="flex justify-between text-gray-600">
                  <span>This PO remaining</span>
                  <span className="font-semibold">{formatCurrency(thisPoDue)}</span>
                </div>
                <div className="flex justify-between pt-2 border-t">
                  <span className="text-sm text-gray-700 font-semibold">Total payable</span>
                  <span className="text-xl font-bold" style={{ color: '#c84208' }}>{formatCurrency(totalPayable)}</span>
                </div>
                <div className="text-right text-xs text-gray-500">This PO total: {formatCurrency(thisPoTotal)}</div>
              </div>
            </div>

            <div className="p-3 bg-orange-50 rounded border border-orange-200">
              <div className="flex items-center gap-2 mb-2"><Paperclip className="h-4 w-4" style={{ color: '#c84208' }} /><span className="text-sm font-semibold">Attachments</span></div>
              <Input type="file" multiple accept=".pdf,.jpg,.png,.doc,.docx,.xls,.xlsx" className="text-sm" />
              <p className="text-xs text-gray-500 mt-1">Supplier invoices, bills, quotations, receipts (uploads to Google Drive)</p>
            </div>

            <div><Label>Notes</Label><Textarea value={formData.notes} onChange={(e) => setFormData({ ...formData, notes: e.target.value })} rows={2} /></div>

            <DialogFooter className="gap-2 pt-4">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}><X className="h-4 w-4 mr-1" />Cancel</Button>
              <Button type="submit" style={{ backgroundColor: '#c84208' }} className="text-white" disabled={saving}><Save className="h-4 w-4 mr-1" />{saving ? 'Saving...' : editing ? 'Update' : 'Create PO'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={viewOpen} onOpenChange={setViewOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><FileText className="h-5 w-5" />Purchase Order Details</DialogTitle></DialogHeader>
          {viewData && (
            <div className="space-y-4">
              <div className="flex justify-between items-start p-3 rounded-lg" style={{ backgroundColor: '#FFF4EB' }}>
                <div><p className="text-xs uppercase text-gray-500">PO Number</p><p className="text-xl font-bold" style={{ color: '#c84208' }}>{viewData.poNumber}</p></div>
                <div className="space-y-1 text-right"><Badge className={statusColor(viewData.status)}>{viewData.status}</Badge></div>
              </div>
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div><p className="text-xs text-gray-500">Vendor</p><p className="font-semibold">{viewData.vendorName}</p></div>
                <div><p className="text-xs text-gray-500">Vendor Invoice</p><p className="font-semibold">{viewData.vendorInvoiceNumber || '-'}</p></div>
                <div><p className="text-xs text-gray-500">Purchase Date</p><p className="font-semibold">{formatDate(viewData.purchaseDate)}</p></div>
                <div><p className="text-xs text-gray-500">Expected Delivery</p><p className="font-semibold">{formatDate(viewData.expectedDeliveryDate)}</p></div>
                <div><p className="text-xs text-gray-500">Actual Delivery</p><p className="font-semibold">{formatDate(viewData.actualDeliveryDate) || 'Not received'}</p></div>
                <div><p className="text-xs text-gray-500">Linked Order</p><p className="font-semibold" style={{ color: '#c84208' }}>{viewData.linkedOrderId || 'None'}</p></div>
              </div>
              <div>
                <p className="text-xs text-gray-500 uppercase mb-2">Items</p>
                <table className="w-full text-sm">
                  <thead><tr className="border-b bg-gray-50"><th className="text-left p-2">Item</th><th className="text-right p-2">Qty</th><th className="text-right p-2">Rate</th><th className="text-right p-2">Amount</th></tr></thead>
                  <tbody>
                    {(viewData.items || []).map((it, i) => (
                      <tr key={it.id || `${it.name}-${it.quantity}-${it.rate}-${i}`} className="border-b"><td className="p-2">{it.name}</td><td className="text-right p-2">{it.quantity}</td><td className="text-right p-2">{formatCurrency(it.rate)}</td><td className="text-right p-2 font-semibold">{formatCurrency(it.quantity * it.rate)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="p-3 rounded-lg text-white" style={{ backgroundColor: '#c84208' }} data-testid="po-view-payable-summary">
                {(() => {
                  const prev = vendorPreviousPayable(purchases, viewData.vendorId, viewData.id);
                  const paid = Number(viewData.paidAmount || 0);
                  const due = Math.max(0, Number(viewData.totalAmount || 0) - paid);
                  return (
                    <>
                      <div className="flex justify-between"><span>Previous payable</span><span>{formatCurrency(prev)}</span></div>
                      <div className="flex justify-between"><span>This PO payment</span><span>{formatCurrency(paid)}</span></div>
                      <div className="flex justify-between"><span>This PO remaining</span><span>{formatCurrency(due)}</span></div>
                      <div className="flex justify-between border-t border-white/20 pt-2 mt-2"><span>Total payable</span><span className="text-xl font-bold">{formatCurrency(prev + due)}</span></div>
                    </>
                  );
                })()}
              </div>
              {viewData.notes && <div><p className="text-xs text-gray-500">Notes</p><p className="text-sm">{viewData.notes}</p></div>}
              <div className="flex flex-wrap gap-2 pt-2 border-t">
                {isPoPayable(viewData.status) && Math.max(0, Number(viewData.totalAmount) - Number(viewData.paidAmount)) > 0 && (
                  <Button
                    type="button"
                    className="text-white"
                    style={{ backgroundColor: '#c84208' }}
                    onClick={() => openPayment(viewData)}
                  >
                    <CreditCard className="h-4 w-4 mr-2" />Pay vendor bill
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  className="text-green-700 border-green-200 hover:bg-green-50"
                  onClick={() => sendVendorWhatsApp(viewData, 'po')}
                >
                  <WhatsAppIcon className="h-4 w-4 mr-2" />Send PO to vendor
                </Button>
                {isPoPayable(viewData.status) && !isPoReceived(viewData.status) && (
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
            <DialogTitle className="text-xl font-bold">Pay Vendor Bill</DialogTitle>
          </DialogHeader>
          {paymentPurchase && (
            <form onSubmit={saveVendorPayment} className="space-y-4 mt-2">
              <div className="rounded-xl border border-orange-100 bg-orange-50/60 p-3 text-sm" data-testid="vendor-pay-payable-summary">
                <p className="font-semibold text-gray-900">{paymentPurchase.vendorName || 'Vendor'}</p>
                <p className="text-gray-600 mt-1">PO: {paymentPurchase.poNumber || paymentPurchase.purchaseNo || '-'}</p>
                {(() => {
                  const prev = vendorPreviousPayable(purchases, paymentPurchase.vendorId, paymentPurchase.id);
                  const thisRemaining = Math.max(0, Number(paymentPurchase.totalAmount) - Number(paymentPurchase.paidAmount));
                  const thisPay = Number(paymentData.amount) || 0;
                  const thisAfter = Math.max(0, thisRemaining - thisPay);
                  return (
                    <div className="mt-3 space-y-1">
                      <div className="flex justify-between"><span className="text-gray-600">Previous payable</span><span>{formatCurrency(prev)}</span></div>
                      <div className="flex justify-between"><span className="text-gray-600">This PO payment</span><span>{formatCurrency(thisPay)}</span></div>
                      <div className="flex justify-between"><span className="text-gray-600">This PO remaining</span><span>{formatCurrency(thisAfter)}</span></div>
                      <div className="flex justify-between pt-1 border-t border-orange-200">
                        <span className="font-semibold">Total payable</span>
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
                <Button type="button" variant="outline" onClick={() => setPaymentPurchase(null)} disabled={paying}>Cancel</Button>
                <Button type="submit" style={{ backgroundColor: '#c84208' }} className="text-white" disabled={paying} data-testid="save-vendor-payment">
                  <CreditCard className="h-4 w-4 mr-2" />{paying ? 'Saving…' : 'Record payment'}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Purchases;
