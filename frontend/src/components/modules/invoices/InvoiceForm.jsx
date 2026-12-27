import { todayKey } from '@/utils/today';
import ReceivePaymentDialog from '@/components/shared/ReceivePaymentDialog';
import NoProfitNote from '@/components/shared/NoProfitNote';
import ProductPicker from '@/components/shared/ProductPicker';
import AppLoader from '@/components/shared/AppLoader';
import { preparePaymentChime } from '@/utils/paymentSound';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { DndContext, PointerSensor, useSensor, useSensors, useDraggable, useDroppable } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { GuardedPage } from '@/components/ui/unsaved-guard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { invoicesAPI, customersAPI, productsAPI, settingsAPI, ordersAPI } from '@/services/api';
import { addBeforeSignature, rupees } from '@/utils/whatsappMessages';
import { notifyOrderEvent, printPaymentSlip, openWhatsAppChat, buildWhatsAppAppUrl, fillTemplate, resolveWhatsAppTemplate, addPaymentDetails, buildTemplateVars, DEFAULT_WHATSAPP_TEMPLATES, openBlankWhatsAppTab } from '@/services/notifications';
import { lookupCustomerPhone, firstPhone } from '@/utils/notifyPhone';
import CustomerPicker, { requireCustomer } from '@/components/shared/CustomerPicker';
import { formatCurrency, formatDate, invoiceBalanceDue, isCancelledInvoice } from '@/utils/helpers';
import { isCancelledOrderStatus } from '@/utils/constants';
import { LineOptions } from '@/components/shared/ProductOptionPicker';
import { catalogFieldsForOrderLine } from '@/utils/productImage';
import { useBrand } from '@/context/BrandContext';
import { ArrowLeft, Save, Plus, Trash2, PackagePlus, Receipt, User, GripVertical, X, Wallet } from 'lucide-react';
import { toast } from 'sonner';

const emptyItem = () => ({
  _key: `i_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  productId: '',
  name: '',
  quantity: 1,
  rate: 0,
  size: '',
  material: '',
  description: '',
  notes: '',
  productType: 'Product',
  sourceOrderId: '',
});

const isServiceLine = (line, catalog = []) => {
  if (String(line?.productType || '').toLowerCase() === 'service') return true;
  const p = catalog.find((x) => String(x.id) === String(line?.productId || ''));
  return String(p?.productType || '').toLowerCase() === 'service';
};

const emptyInvoice = {
  invoiceNumber: '',
  orderId: '',
  orderIds: [],
  customerId: '',
  customerName: '',
  customerEmail: '',
  customerPhone: '',
  customerAddress: '',
  get date() { return todayKey(); },
  get dueDate() { return todayKey(Date.now() + 30 * 86400000); },
  items: [emptyItem()],
  taxRate: 0,
  discount: 0,
  previousBalance: 0,
  paidAmount: 0,
  orderAdvances: {},
  orderBalances: {},
  status: 'Unpaid',
  notes: 'Thank you for your business!',
};

const orderRef = (order) => String(order?.orderId || order?.id || '').trim();

const isCancelledOrder = (order) => isCancelledOrderStatus(order?.status);

const isPlaceholderItems = (items) => (
  Array.isArray(items)
  && items.length === 1
  && !items[0].productId
  && !String(items[0].name || '').trim()
);

const linesFromOrder = (order, catalog = []) => {
  const products = Array.isArray(order?.products) ? order.products : [];
  const oid = orderRef(order);
  return products.map((p) => {
    const service = String(p.productType || '').toLowerCase() === 'service'
      || isServiceLine(p, catalog);
    const lineNote = p.description || p.notes || '';
    const byId = p.productId && catalog.find((x) => String(x.id) === String(p.productId));
    const byName = !byId && p.name
      ? catalog.find((x) => String(x.name || '').toLowerCase() === String(p.name).toLowerCase())
      : null;
    const matched = byId || byName;
    return {
      _key: `ord_${oid}_${Math.random().toString(36).slice(2, 6)}`,
      productId: matched?.id || p.productId || '',
      variationId: p.variationId || '',
      variationName: p.variationName || '',
      options: p.options || [],
      name: (p.variationName ? p.name : matched?.name) || p.name || '',
      quantity: service ? 1 : (Number(p.quantity) || 1),
      // A service is one line with one charge, so several of it become their sum.
      rate: (Number(p.rate) || 0) * (service ? Number(p.quantity) || 1 : 1),
      size: service ? '' : (p.size || ''),
      material: service ? '' : (p.material || ''),
      description: lineNote,
      notes: lineNote,
      productType: service ? 'Service' : 'Product',
      sourceOrderId: oid,
    };
  });
};

function OpenOrderCard({ order, accent, onAdd }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `open-order-${order.id || order.orderId}`,
    data: { order },
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    opacity: isDragging ? 0.4 : 1,
  };
  return (
    <div
      ref={setNodeRef}
      style={style}
      className="rounded-xl border border-orange-100 bg-white p-2.5 shadow-sm touch-none"
      data-testid={`open-order-card-${order.id}`}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          className="mt-0.5 cursor-grab active:cursor-grabbing text-gray-400 hover:text-gray-600"
          title="Drag onto invoice"
          {...listeners}
          {...attributes}
        >
          <GripVertical className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold truncate" style={{ color: '#1F2937' }}>{order.orderId || order.id}</p>
          <p className="text-[10px] text-gray-500 truncate">{formatDate(order.date || order.createdAt) || 'No date'} · {order.status}</p>
          <p className="text-xs font-semibold mt-0.5" style={{ color: accent }}>{formatCurrency(order.totalAmount)}</p>
        </div>
        <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => onAdd(order)}>
          Add
        </Button>
      </div>
    </div>
  );
}

function InvoiceItemsDropZone({ children }) {
  const { setNodeRef, isOver } = useDroppable({ id: 'invoice-items' });
  return (
    <div
      ref={setNodeRef}
      className={`rounded-xl transition-colors ${isOver ? 'ring-2 ring-orange-400 bg-orange-50/70' : ''}`}
    >
      {children}
    </div>
  );
}

const InvoiceForm = () => {
  const navigate = useNavigate();
  const unsaved = useRef(null);
  const { invoiceId } = useParams();
  const isEdit = !!invoiceId;
  const { primary, company } = useBrand();
  const accent = primary || '#c84208';

  const [formData, setFormData] = useState(emptyInvoice);
  const [customers, setCustomers] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(!isEdit);
  const [pageLoading, setPageLoading] = useState(isEdit);
  const [savedInvoice, setSavedInvoice] = useState(null);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [customerCredit, setCustomerCredit] = useState(0);
  const [applyCredit, setApplyCredit] = useState(0);
  const [openOrders, setOpenOrders] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } })
  );

  const loadCustomers = useCallback(async () => {
    try {
      const res = await customersAPI.getAll();
      setCustomers(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error(err);
    }
  }, []);

  const loadCatalog = useCallback(async () => {
    try {
      const res = await productsAPI.getForPicker();
      setCatalog(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error(err);
      setCatalog([]);
    }
  }, []);

  const loadInvoice = useCallback(async () => {
    if (!isEdit) {
      setFormData({ ...emptyInvoice });
      setLoaded(true);
      return;
    }
    setPageLoading(true);
    try {
      const res = await invoicesAPI.getById(invoiceId);
      const inv = res.data || {};
      const dateOnly = (d) => {
        if (!d) return '';
        const s = String(d);
        if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
        try { return todayKey(new Date(d)); } catch { return ''; }
      };
      let rawItems = inv.items;
      if (typeof rawItems === 'string') {
        try { rawItems = JSON.parse(rawItems); } catch { rawItems = []; }
      }
      if (!Array.isArray(rawItems)) rawItems = [];
      const items = rawItems.map((i) => {
        const productType = i.productType || 'Product';
        const service = String(productType).toLowerCase() === 'service';
        const lineNote = i.description || i.notes || '';
        return {
          _key: i._key || `k_${Math.random().toString(36).slice(2, 8)}`,
          productId: i.productId || '',
          variationId: i.variationId || '',
          variationName: i.variationName || '',
          options: i.options || [],
          name: i.name || '',
          quantity: service ? 1 : (Number(i.quantity) || 1),
          rate: (Number(i.rate) || 0) * (service ? Number(i.quantity) || 1 : 1),
          size: service ? '' : (i.size || ''),
          material: service ? '' : (i.material || ''),
          description: lineNote,
          notes: lineNote,
          productType: service ? 'Service' : 'Product',
          sourceOrderId: i.sourceOrderId || '',
        };
      });
      const orderIds = Array.isArray(inv.orderIds) && inv.orderIds.length
        ? inv.orderIds.map(String).filter(Boolean)
        : (inv.orderId ? [String(inv.orderId)] : []);
      setFormData({
        ...emptyInvoice,
        id: inv.id || invoiceId,
        invoiceNumber: inv.invoiceNumber || '',
        orderId: orderIds[0] || inv.orderId || '',
        orderIds,
        customerId: inv.customerId || '',
        customerName: inv.customerName || '',
        customerEmail: inv.customerEmail || '',
        customerPhone: inv.customerPhone || '',
        customerAddress: inv.customerAddress || '',
        date: dateOnly(inv.date) || emptyInvoice.date,
        dueDate: dateOnly(inv.dueDate) || '',
        items: items.length ? items : [emptyItem()],
        taxRate: Number(inv.taxRate) || 0,
        discount: Number(inv.discount) || 0,
        previousBalance: Number(inv.previousBalance) || 0,
        paidAmount: Number(inv.paidAmount) || 0,
        orderAdvances: {},
        status: inv.status || 'Unpaid',
        notes: inv.notes || '',
        shareToken: inv.shareToken || '',
      });
      setSavedInvoice(inv);
      setLoaded(true);
    } catch (err) {
      console.error(err);
      toast.error(err?.response?.data?.message || 'Failed to load invoice');
      setLoaded(false);
      // Avoid infinite "Loading…" — send user back after failed edit load
      setTimeout(() => navigate('/invoices'), 800);
    } finally {
      setPageLoading(false);
    }
  }, [invoiceId, isEdit, navigate]);

  useEffect(() => {
    loadCustomers();
    loadCatalog();
    loadInvoice();
  }, [loadCustomers, loadCatalog, loadInvoice]);

  useEffect(() => {
    const cid = formData.customerId;
    const phone = String(formData.customerPhone || '').trim();
    if (!cid && !phone) {
      setOpenOrders([]);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      setOrdersLoading(true);
      try {
        const [ordRes, invRes] = await Promise.all([
          ordersAPI.getAll(),
          invoicesAPI.getAll(),
        ]);
        if (cancelled) return;
        const orders = Array.isArray(ordRes.data) ? ordRes.data : [];
        const invoices = Array.isArray(invRes.data) ? invRes.data : [];
        const linked = new Set((formData.orderIds || []).concat(formData.orderId || '').filter(Boolean).map(String));
        const claimed = new Set();
        invoices.forEach((inv) => {
          if (invoiceId && String(inv.id) === String(invoiceId)) return;
          if (isCancelledInvoice(inv)) return;
          const ids = [
            ...(Array.isArray(inv.orderIds) ? inv.orderIds : []),
            inv.orderId,
          ].filter(Boolean).map(String);
          ids.forEach((id) => claimed.add(id));
        });
        const available = orders.filter((o) => {
          if (String(o.docType || 'Order').toLowerCase() === 'quotation') return false;
          if (isCancelledOrder(o)) return false;
          const sameCustomer = String(o.customerId || '') === String(cid || '')
            || (phone && String(o.customerPhone || '') === phone);
          if (!sameCustomer) return false;
          const oid = orderRef(o);
          if (linked.has(oid) || linked.has(String(o.id || ''))) return false;
          if (o.invoiceId && String(o.invoiceId) !== String(invoiceId || '')) return false;
          if (claimed.has(oid) || claimed.has(String(o.id || ''))) return false;
          return true;
        });
        setOpenOrders(available);
      } catch (err) {
        console.error(err);
        if (!cancelled) setOpenOrders([]);
      } finally {
        if (!cancelled) setOrdersLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [formData.customerId, formData.customerPhone, formData.orderId, formData.orderIds, invoiceId]);

  const selectCustomer = async (next) => {
    let prev = isEdit ? formData.previousBalance || 0 : 0;
    let credit = 0;
    if (next.customerId) {
      try {
        const led = await customersAPI.getLedger(next.customerId);
        credit = Number(led.data?.creditBalance || led.data?.customer?.creditBalance || 0);
        if (!isEdit) prev = Number(led.data?.outstanding || 0) + credit;
      } catch {
        prev = 0;
        credit = 0;
      }
    }
    setCustomerCredit(credit);
    setApplyCredit(0);
    setFormData((f) => {
      const changed = String(f.customerId || '') !== String(next.customerId || '');
      return {
        ...f,
        ...next,
        previousBalance: prev,
        ...(changed && !isEdit ? { items: [emptyItem()], orderIds: [], orderId: '', paidAmount: 0, orderAdvances: {}, orderBalances: {} } : {}),
      };
    });
  };

  const catalogValueFor = (line) => {
    if (line.productId && catalog.some((p) => String(p.id) === String(line.productId))) {
      return String(line.productId);
    }
    const match = catalog.find((p) => String(p.name).toLowerCase() === String(line.name || '').toLowerCase());
    return match ? String(match.id) : undefined;
  };

  const lineHasCatalogProduct = (line) => Boolean(catalogValueFor(line));

  const applyOptions = (index, fields) => setFormData((prev) => ({
    ...prev,
    items: prev.items.map((line, i) => (i === index
      ? { ...line, ...fields, quantity: line.quantity || 1, notes: line.notes || '', description: line.description || '' }
      : line)),
  }));

  const pickProduct = (index, productId) => {
    const p = catalog.find((x) => String(x.id) === String(productId));
    if (!p) return;
    const fields = catalogFieldsForOrderLine(p);
    setFormData((prev) => {
      const items = prev.items.map((line, i) => (
        i === index
          ? {
              ...line,
              ...fields,
              _key: line._key,
              description: line.description || line.notes || fields.notes || '',
              notes: line.notes || line.description || fields.notes || '',
            }
          : line
      ));
      return { ...prev, items };
    });
  };

  const updateItem = (i, field, val) => {
    setFormData((prev) => {
      const items = prev.items.map((it, idx) => (idx === i ? { ...it, [field]: val } : it));
      return { ...prev, items };
    });
  };
  const addItem = () => setFormData((prev) => ({ ...prev, items: [...prev.items, emptyItem()] }));
  const removeItem = (i) => setFormData((prev) => ({
    ...prev,
    items: prev.items.filter((_, x) => x !== i),
  }));

  const addOrderToInvoice = useCallback((order) => {
    if (isCancelledOrder(order)) {
      toast.error('Cancelled orders cannot be invoiced.');
      return;
    }
    const oid = orderRef(order);
    if (!oid) return;
    let added = false;
    let emptyLines = false;
    setFormData((prev) => {
      const already = (prev.orderIds || []).map(String).includes(oid) || String(prev.orderId || '') === oid;
      if (already) return prev;
      const newLines = linesFromOrder(order, catalog);
      if (!newLines.length) {
        emptyLines = true;
        return prev;
      }
      const advance = Math.max(0, Number(order.advancePayment || 0));
      const openBalance = Math.max(0, Number(order.balanceAmount ?? (Number(order.totalAmount || 0) - advance)));
      added = true;
      const items = isPlaceholderItems(prev.items) ? newLines : [...prev.items, ...newLines];
      const orderIds = [...(prev.orderIds || []).filter(Boolean).map(String), oid];
      return {
        ...prev,
        items,
        orderIds,
        orderId: prev.orderId || oid,
        paidAmount: Number(prev.paidAmount || 0) + advance,
        orderAdvances: { ...(prev.orderAdvances || {}), [oid]: advance },
        orderBalances: { ...(prev.orderBalances || {}), [oid]: openBalance },
      };
    });
    if (emptyLines) toast.error(`Order ${oid} has no line items`);
    else if (added) toast.success(`Order ${oid} added to invoice`);
  }, [catalog]);

  const unlinkOrder = (oid) => {
    const key = String(oid || '');
    if (!key) return;
    setFormData((prev) => {
      const orderIds = (prev.orderIds || []).map(String).filter((id) => id !== key);
      const items = (prev.items || []).filter((it) => String(it.sourceOrderId || '') !== key);
      const taken = Number((prev.orderAdvances || {})[key] || 0);
      const nextAdvances = { ...(prev.orderAdvances || {}) };
      delete nextAdvances[key];
      const nextBalances = { ...(prev.orderBalances || {}) };
      delete nextBalances[key];
      return {
        ...prev,
        orderIds,
        orderId: orderIds[0] || '',
        items: items.length ? items : [emptyItem()],
        paidAmount: Math.max(0, Number(prev.paidAmount || 0) - taken),
        orderAdvances: nextAdvances,
        orderBalances: nextBalances,
      };
    });
  };

  const handleDragEnd = (event) => {
    const order = event.active?.data?.current?.order;
    if (order && event.over?.id === 'invoice-items') {
      addOrderToInvoice(order);
    }
  };

  const goAddProduct = () => navigate('/warehouse/products?new=1');

  const sendInvoiceWhatsApp = async (data, grand, bal, paid, pendingWindow = null) => {
    const phone = await lookupCustomerPhone({
      phone: firstPhone(data.customerPhone, data.phone),
      customerId: data.customerId,
      customerName: data.customerName,
    });
    if (!phone) {
      if (pendingWindow && !pendingWindow.closed) {
        try { pendingWindow.close(); } catch { /* ignore */ }
      }
      toast.error('Customer phone missing — WhatsApp not sent');
      return { ok: false };
    }
    const shareToken = data.shareToken || '';
    const invoiceUrl = shareToken
      ? `${window.location.origin}/invoice/${shareToken}`
      : '';
    const companyInfo = company || {};
    const vars = buildTemplateVars(
      {
        customerName: data.customerName,
        customerPhone: phone,
        orderId: data.orderId,
        totalAmount: grand,
        balanceAmount: bal,
      },
      companyInfo,
      {
        invoice_number: data.invoiceNumber,
        invoice_date: data.date,
        invoice_url: invoiceUrl,
        amount: grand,
        paidAmount: paid,
        payment_amount: paid,
        balance_due: bal,
      }
    );
    let templates = null;
    try {
      const settingsRes = await settingsAPI.get();
      templates = settingsRes.data?.notifications?.whatsappTemplates || null;
    } catch { /* defaults */ }
    const template = resolveWhatsAppTemplate(templates, 'invoice_generated')
      || DEFAULT_WHATSAPP_TEMPLATES.invoice_generated;
    let text = fillTemplate(template, vars);
    if (!text) text = fillTemplate(DEFAULT_WHATSAPP_TEMPLATES.invoice_generated, vars);
    if (otherDue > 0.009) text = addBeforeSignature(text, `Balance on older bills: *${rupees(otherDue)}*`);
    if (invoiceUrl && !text.includes(invoiceUrl)) {
      text = addBeforeSignature(text, `View invoice: ${invoiceUrl}`);
    }
    if (bal > 0) {
      text = addPaymentDetails(text, templates, {
        ...vars, payment_details_url: `${window.location.origin}/payment-details`,
      });
    }
    const result = openWhatsAppChat(phone, text, { pendingWindow });
    if (!result?.ok) {
      toast.error(result?.reason === 'missing_phone'
        ? 'Customer phone missing — WhatsApp not sent'
        : 'Allow popups / WhatsApp app, then tap Send. Message is also copied.');
      return result;
    }
    toast.message('WhatsApp opened — tap Send for invoice + pending payment');
    return result;
  };

  const subtotal = formData.items.reduce((s, it) => {
    const qty = isServiceLine(it, catalog) ? 1 : (Number(it.quantity) || 0);
    return s + qty * (Number(it.rate) || 0);
  }, 0);
  const tax = (subtotal * (formData.taxRate || 0)) / 100;
  const total = subtotal + tax - (formData.discount || 0);
  const linkedOrderBalance = Object.values(formData.orderBalances || {}).reduce((sum, amount) => sum + amount, 0);
  const previousBalance = isEdit ? Number(formData.previousBalance || 0) : 0;
  // Older dues stay on their own bills. Shown here for information only.
  const otherDue = isEdit ? 0 : Math.max(0, Number(formData.previousBalance || 0) - linkedOrderBalance - customerCredit);
  const grandTotal = total + previousBalance;
  const creditUse = isEdit ? 0 : Math.max(0, Number(applyCredit) || 0);
  const orderAdvanceTotal = Object.values(formData.orderAdvances || {}).reduce((s, n) => s + (Number(n) || 0), 0);
  const balance = grandTotal - (formData.paidAmount || 0) - creditUse;

  const derivedStatus = () => {
    if (balance <= 0) return 'Paid';
    if ((formData.paidAmount || 0) > 0) return 'Partial';
    return 'Unpaid';
  };

  const clearPreviousBalance = async () => {
    if (!isEdit || saving || previousBalance <= 0) return;
    if (!window.confirm(`Remove the ${formatCurrency(previousBalance)} previous balance from this invoice?`)) return;
    setSaving(true);
    try {
      const { data: saved } = await invoicesAPI.getById(invoiceId);
      if (Number(saved?.previousBalance) !== previousBalance) {
        toast.error('The previous balance has changed. Reload this invoice and try again.');
        return;
      }
      const paid = Number(saved.paidAmount) || 0;
      const remaining = Number(saved.totalAmount) - paid;
      const status = remaining <= 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid';
      const { data: updated } = await invoicesAPI.update(invoiceId, { previousBalance: 0, status });
      if (updated?.previousBalance == null || Number(updated.previousBalance) !== 0) {
        throw new Error('The server did not confirm the balance correction.');
      }
      setFormData((current) => ({ ...current, previousBalance: 0 }));
      toast.success('Previous balance cleared from the invoice');
    } catch (error) {
      toast.error(error?.response?.data?.message || error?.message || 'Could not clear previous balance');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!requireCustomer(formData)) return;
    if (!formData.items.every((line) => lineHasCatalogProduct(line) || String(line.name || '').trim())) {
      toast.error('Every line needs a product name or catalog selection');
      return;
    }
    if (isEdit && !invoiceId) {
      toast.error('Missing invoice id — refresh and try again (will not create duplicate)');
      return;
    }
    const receivedNow = isEdit ? 0 : Math.max(0, (Number(formData.paidAmount) || 0) - orderAdvanceTotal);
    const playChime = receivedNow > 0 ? preparePaymentChime() : undefined;
    setSaving(true);
    const canWhatsApp = !!(formData.customerPhone && buildWhatsAppAppUrl(formData.customerPhone, ' '));
    let waWindow = null;
    try {
      // Open blank tab during click gesture so WhatsApp isn't blocked after API await
      if (canWhatsApp) {
        waWindow = openBlankWhatsAppTab();
      }
      const payload = {
        invoiceNumber: formData.invoiceNumber,
        orderId: (formData.orderIds && formData.orderIds[0]) || formData.orderId || '',
        orderIds: (formData.orderIds || []).filter(Boolean),
        customerId: formData.customerId || '',
        customerName: formData.customerName || '',
        customerEmail: formData.customerEmail || '',
        customerPhone: formData.customerPhone || '',
        customerAddress: formData.customerAddress || '',
        date: formData.date,
        dueDate: formData.dueDate || '',
        taxRate: Number(formData.taxRate) || 0,
        tax,
        discount: Number(formData.discount) || 0,
        previousBalance,
        // Saved invoices take money only through Receive Payment.
        paidAmount: isEdit ? undefined : Number(formData.paidAmount) || 0,
        applyCredit: isEdit ? 0 : Math.max(0, Number(applyCredit) || 0),
        notes: formData.notes || '',
        subtotal,
        totalAmount: total,
        status: derivedStatus(),
        items: formData.items.map((it) => {
          const service = isServiceLine(it, catalog);
          const lineNote = String(it.description || it.notes || '').trim();
          return {
            productId: it.productId || '',
            variationId: it.variationId || '',
            variationName: it.variationName || '',
            options: it.options || [],
            name: it.name || '',
            quantity: service ? 1 : (Number(it.quantity) || 0),
            rate: Number(it.rate) || 0,
            size: service ? '' : (it.size || ''),
            material: service ? '' : (it.material || ''),
            description: lineNote,
            notes: lineNote,
            productType: service ? 'Service' : 'Product',
            sourceOrderId: it.sourceOrderId || '',
          };
        }),
      };
      if (isEdit) payload.id = invoiceId;

      let res;
      if (isEdit) {
        res = await invoicesAPI.update(invoiceId, payload);
        unsaved.current?.clear();
        toast.success('Invoice updated');
      } else {
        res = await invoicesAPI.create(payload);
        unsaved.current?.clear();
        playChime?.();
        toast.success(`Invoice ${res.data?.invoiceNumber || payload.invoiceNumber} created. Linked orders are eligible for delivery and were not marked Delivered.`);
        const data = { ...payload, ...(res.data || {}) };
        try {
          await sendInvoiceWhatsApp(data, grandTotal, balance, Number(formData.paidAmount) || 0, waWindow);
          waWindow = null;
          if (receivedNow > 0) {
            await printPaymentSlip({
              type: 'inflow',
              party: payload.customerName,
              partyPhone: payload.customerPhone,
              amount: receivedNow,
              totalAmount: grandTotal,
              balanceDue: balance,
              method: 'Invoice payment',
              category: 'Invoice Payment',
              reference: data.invoiceNumber,
              date: payload.date,
              notes: `Invoice ${data.invoiceNumber}`,
              shareToken: data.shareToken || payload.shareToken,
              orderId: payload.orderId,
            }, company || {});
          }
        } catch (postErr) {
          if (waWindow && !waWindow.closed) {
            try { waWindow.close(); } catch { /* ignore */ }
          }
          waWindow = null;
          console.error(postErr);
          toast.message('Invoice saved — WhatsApp / receipt skipped');
        }
      }
      if (isEdit && canWhatsApp) {
        const data = { ...payload, ...(res?.data || {}) };
        await sendInvoiceWhatsApp(data, grandTotal, balance, Number(formData.paidAmount) || 0, waWindow);
        waWindow = null;
      }
      const id = res.data?.id || invoiceId;
      // Short delay so WhatsApp tab keeps focus before navigate
      setTimeout(() => navigate(`/invoices/${id}`), 600);
    } catch (err) {
      if (waWindow && !waWindow.closed) {
        try { waWindow.close(); } catch { /* ignore */ }
      }
      console.error(err);
      toast.error(err?.response?.data?.message || err?.message || 'Failed to save invoice');
    } finally {
      setSaving(false);
    }
  };

  if (pageLoading || (isEdit && !loaded)) {
    return <AppLoader compact label="Loading invoice editor" />;
  }

  return (
    <GuardedPage ref={unsaved} className="space-y-3 pb-6" data-testid="invoice-form">
      <div className="erp-page-banner erp-page-banner--shell overflow-hidden">
        <div className="h-1.5" style={{ background: `linear-gradient(90deg, ${accent} 0%, #24211e 100%)` }} />
        <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="outline" size="sm" onClick={() => navigate('/invoices')} data-testid="back-invoices">
              <ArrowLeft className="h-4 w-4 mr-1.5" />Back
            </Button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Receipt className="h-5 w-5 shrink-0" style={{ color: accent }} />
                <h1 className="text-xl sm:text-2xl font-bold truncate" style={{ color: '#24211e' }}>
                  {isEdit ? 'Edit Invoice' : 'New Invoice'}
                </h1>
              </div>
              {formData.invoiceNumber && (
                <p className="text-xs text-gray-500 mt-0.5 pl-7">{formData.invoiceNumber}</p>
              )}
            </div>
          </div>
          <Button
            type="submit"
            form="invoice-form-el"
            size="sm"
            style={{ backgroundColor: accent }}
            className="text-white"
            disabled={saving}
            data-testid="save-invoice"
          >
            <Save className="h-4 w-4 mr-1.5" />
            {saving ? 'Saving…' : isEdit ? 'Update Invoice' : 'Create Invoice'}
          </Button>
        </div>
      </div>

      <form id="invoice-form-el" onSubmit={handleSave} className="space-y-3">
        <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <Card className="border-orange-100/80 shadow-sm rounded-2xl">
            <CardHeader className="py-3"><CardTitle className="text-base">Customer</CardTitle></CardHeader>
            <CardContent className="pt-0 space-y-3">
              <CustomerPicker
                customers={customers}
                customerId={formData.customerId}
                customerName={formData.customerName}
                customerPhone={formData.customerPhone}
                customerEmail={formData.customerEmail}
                customerAddress={formData.customerAddress}
                accent={accent}
                onCustomersChange={(c) => setCustomers((prev) => [c, ...prev.filter((x) => x.id !== c.id)])}
                onChange={selectCustomer}
              />
              {formData.customerId && otherDue > 0.009 && (
                <div className="p-3 rounded-lg bg-yellow-50 border border-yellow-200" data-testid="other-dues">
                  <p className="text-sm font-bold text-amber-900">
                    Balance on older bills: {formatCurrency(otherDue)}
                  </p>
                  <p className="text-xs text-yellow-800 mt-0.5">It stays on those bills and is not added to this invoice.</p>
                </div>
              )}
              {formData.customerId && previousBalance > 0.009 && (
                <div className="p-3 rounded-lg bg-yellow-50 border border-yellow-200">
                  <p className="text-sm font-bold text-amber-900">This customer has an outstanding balance.</p>
                  <p className="text-sm text-yellow-800 mt-0.5">
                    Pending amount: <span className="font-semibold">{formatCurrency(previousBalance)}</span>
                  </p>
                </div>
              )}
              {!isEdit && customerCredit > 0.009 && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                  <p className="text-sm font-bold text-emerald-900">This customer has available advance balance.</p>
                  <p className="text-sm text-emerald-800 mt-1">Advance: {formatCurrency(customerCredit)}</p>
                  <Label className="text-xs mt-2">Adjust against this invoice</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={applyCredit}
                    onChange={(e) => {
                      const due = Math.max(0, grandTotal - (Number(formData.paidAmount) || 0));
                      setApplyCredit(Math.min(customerCredit, due, Math.max(0, Number(e.target.value) || 0)));
                    }}
                  />
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-2 border-orange-100/80 shadow-sm rounded-2xl">
            <CardHeader className="py-3"><CardTitle className="text-base">Invoice Info</CardTitle></CardHeader>
            <CardContent className="pt-0 grid grid-cols-2 md:grid-cols-3 gap-3">
              <div className="col-span-2 md:col-span-1">
                <Label className="text-xs">Invoice #</Label>
                <Input
                  value={formData.invoiceNumber}
                  onChange={(e) => setFormData((f) => ({ ...f, invoiceNumber: e.target.value }))}
                  placeholder={isEdit ? '' : 'Given automatically'}
                  required={isEdit}
                  data-testid="invoice-number-input"
                />
              </div>
              <div>
                <Label className="text-xs">Invoice Date *</Label>
                <Input
                  type="date"
                  value={formData.date}
                  onChange={(e) => setFormData((f) => ({ ...f, date: e.target.value }))}
                  required
                />
              </div>
              <div>
                <Label className="text-xs">Due Date</Label>
                <Input
                  type="date"
                  value={formData.dueDate}
                  onChange={(e) => setFormData((f) => ({ ...f, dueDate: e.target.value }))}
                />
              </div>
              <div className="col-span-2 md:col-span-3">
                <Label className="text-xs">Linked orders</Label>
                {(formData.orderIds || []).filter(Boolean).length ? (
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {(formData.orderIds || []).filter(Boolean).map((oid) => (
                      <Badge key={oid} variant="outline" className="gap-1 pl-2 pr-1 py-1 text-xs">
                        {oid}
                        <button
                          type="button"
                          className="rounded-full p-0.5 hover:bg-gray-200"
                          onClick={() => unlinkOrder(oid)}
                          title="Remove from this invoice"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 mt-1">Drag open orders onto the products area, or tap Add</p>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        {formData.customerId ? (
          <Card className="border-orange-100/80 shadow-sm rounded-2xl" data-testid="open-orders-tray">
            <CardHeader className="py-3">
              <CardTitle className="text-base">Customer orders — drag onto this invoice</CardTitle>
              <p className="text-xs text-gray-500 font-normal">
                Multiple orders of this customer can be dragged here or added with Add. Orders already billed on another invoice stay out — combine those invoices from the Invoices page.
              </p>
            </CardHeader>
            <CardContent className="pt-0">
              {ordersLoading && !openOrders.length ? (
                <p className="text-sm text-gray-400">Loading orders…</p>
              ) : !openOrders.length ? (
                <p className="text-sm text-gray-500">No unbilled orders for this customer. If they already have more than one open invoice, use Combine invoices.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {openOrders.map((order) => (
                    <OpenOrderCard key={order.id || order.orderId} order={order} accent={accent} onAdd={addOrderToInvoice} />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ) : (
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
            Select a customer first — then drag their other orders onto this invoice.
          </p>
        )}

        <Card className="border-orange-100/80 shadow-sm rounded-2xl">
          <CardHeader className="py-3 flex flex-row flex-wrap items-center justify-between space-y-0 gap-2">
            <CardTitle className="text-base">Products *</CardTitle>
            <div className="flex gap-2">
              <Button type="button" size="sm" variant="outline" onClick={goAddProduct}>
                <PackagePlus className="h-3 w-3 mr-1" />Add New Product
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={addItem} data-testid="add-item">
                <Plus className="h-3 w-3 mr-1" />Add Item
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-2 pt-0">
            <InvoiceItemsDropZone>
            {formData.customerId ? (
              <div className="rounded-xl border border-dashed border-orange-300 bg-orange-50/40 p-3 text-center text-xs text-orange-800 mb-2">
                Drop this customer&apos;s orders here to add them to one invoice
              </div>
            ) : null}
            {!catalog.length && (
              <div className="rounded-xl border border-dashed border-orange-300 bg-orange-50/60 p-3 text-center text-sm mb-2">
                Catalog empty —{' '}
                <button type="button" className="underline font-medium text-orange-700" onClick={goAddProduct}>
                  Add New Product
                </button>
              </div>
            )}
            {formData.items.map((it, i) => {
              const service = isServiceLine(it, catalog);
              const setLineNote = (value) => {
                setFormData((prev) => {
                  const items = prev.items.map((line, idx) => (
                    idx === i ? { ...line, description: value, notes: value } : line
                  ));
                  return { ...prev, items };
                });
              };
              return (
              <div key={it._key} className="grid grid-cols-12 gap-2 items-end p-2 border rounded-xl bg-gray-50/50" data-testid={`item-${i}`}>
                <div className={service ? 'col-span-12 md:col-span-5' : 'col-span-12 md:col-span-4'}>
                  <ProductPicker
                    catalog={catalog}
                    value={catalogValueFor(it) || ''}
                    selectedName={it.name}
                    onSelect={(product) => product && pickProduct(i, product.id)}
                    allowClear={false}
                    label={service ? 'Service * (catalog)' : 'Product * (catalog)'}
                    placeholder="Search product or service by name"
                    testId={`invoice-product-${i}`}
                  />
                  {!lineHasCatalogProduct(it) && !String(it.name || '').trim() && (
                    <p className="text-[11px] text-red-600 mt-1">Product selection is required</p>
                  )}
                  {!lineHasCatalogProduct(it) && String(it.name || '').trim() && (
                    <p className="text-[11px] text-gray-500 mt-1">{it.name}</p>
                  )}
                </div>
                {service ? (
                  <>
                    <div className="col-span-6 md:col-span-3">
                      <Label className="text-xs">Service Charges</Label>
                      <Input className="bg-white" type="number" step="0.01" min="0" value={it.rate} onChange={(e) => updateItem(i, 'rate', parseFloat(e.target.value) || 0)} />
                    </div>
                    <div className="col-span-4 md:col-span-3">
                      <Label className="text-xs">Amount</Label>
                      <Input disabled className="bg-white font-semibold" value={formatCurrency(Number(it.rate) || 0)} />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="col-span-4 md:col-span-2">
                      <Label className="text-xs">Size</Label>
                      <Input className="bg-white" value={it.size} onChange={(e) => updateItem(i, 'size', e.target.value)} />
                    </div>
                    <div className="col-span-4 md:col-span-1">
                      <Label className="text-xs">Qty</Label>
                      <Input className="bg-white" type="number" min="1" value={it.quantity} onChange={(e) => updateItem(i, 'quantity', parseInt(e.target.value, 10) || 0)} />
                    </div>
                    <div className="col-span-4 md:col-span-2">
                      <Label className="text-xs">Rate</Label>
                      <Input className="bg-white" type="number" step="0.01" min="0" value={it.rate} onChange={(e) => updateItem(i, 'rate', parseFloat(e.target.value) || 0)} />
                    </div>
                    <div className="col-span-8 md:col-span-2">
                      <Label className="text-xs">Amount</Label>
                      <Input disabled className="bg-white font-semibold" value={formatCurrency((it.quantity || 0) * (it.rate || 0))} />
                    </div>
                  </>
                )}
                <div className="col-span-4 md:col-span-1 flex justify-end">
                  <Button type="button" size="icon" variant="ghost" onClick={() => removeItem(i)} disabled={formData.items.length === 1}>
                    <Trash2 className="h-4 w-4 text-red-600" />
                  </Button>
                </div>
                <div className="col-span-12 empty:hidden">
                  <LineOptions product={catalog.find((p) => String(p.id) === catalogValueFor(it))} line={it} testId={`line-options-${i}`} onChange={(fields) => applyOptions(i, fields)} />
                  <NoProfitNote product={catalog.find((p) => String(p.id) === catalogValueFor(it))} rate={it.rate} />
                </div>
                <div className="col-span-12">
                  <Label className="text-xs">Line note / description</Label>
                  <Input
                    className="bg-white"
                    value={it.description || it.notes || ''}
                    onChange={(e) => setLineNote(e.target.value)}
                    placeholder={service ? 'Custom service details…' : 'Custom line note / description…'}
                    data-testid={`invoice-line-note-${i}`}
                  />
                </div>
              </div>
              );
            })}
            </InvoiceItemsDropZone>
          </CardContent>
        </Card>

        <Card className="border-orange-100/80 shadow-sm rounded-2xl">
          <CardHeader className="py-3"><CardTitle className="text-base">Totals & Payment</CardTitle></CardHeader>
          <CardContent className="pt-0">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs">Tax Rate (%)</Label>
                    <Input type="number" min="0" step="0.01" value={formData.taxRate} onChange={(e) => setFormData((f) => ({ ...f, taxRate: parseFloat(e.target.value) || 0 }))} />
                  </div>
                  <div>
                    <Label className="text-xs">Discount (Rs)</Label>
                    <Input type="number" min="0" step="0.01" value={formData.discount} onChange={(e) => setFormData((f) => ({ ...f, discount: parseFloat(e.target.value) || 0 }))} />
                  </div>
                </div>
                <div>
                  <Label className="text-xs">{isEdit ? 'Paid Amount' : 'Received now'}</Label>
                  {isEdit ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="font-bold text-xl text-emerald-700" data-testid="paid-amount">{formatCurrency(formData.paidAmount || 0)}</p>
                      {savedInvoice && invoiceBalanceDue(savedInvoice) > 0.009 && !/cancel|void/i.test(savedInvoice.status || '') && (
                        <Button type="button" size="sm" variant="outline" className="text-emerald-700 border-emerald-200" onClick={() => setReceiveOpen(true)} data-testid="receive-payment-button">
                          <Wallet className="h-4 w-4 mr-1" />Receive Payment
                        </Button>
                      )}
                    </div>
                  ) : (
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={Math.max(0, Number(((formData.paidAmount || 0) - orderAdvanceTotal).toFixed(2)))}
                      onChange={(e) => {
                        const cash = Math.max(0, parseFloat(e.target.value) || 0);
                        setFormData((f) => ({ ...f, paidAmount: orderAdvanceTotal + cash }));
                      }}
                      data-testid="paid-input"
                    />
                  )}
                  {orderAdvanceTotal > 0.009 ? (
                    <p className="text-[11px] text-emerald-700 mt-1">{formatCurrency(orderAdvanceTotal)} already received on the order is added by itself.</p>
                  ) : (
                    <p className="text-[11px] text-slate-500 mt-1">
                      {isEdit ? 'To fix a wrong payment, an admin cancels it on the Payments page and enters it again.' : 'Payments received on linked orders are added by themselves.'}
                    </p>
                  )}
                </div>
                <div>
                  <Label className="text-xs">Notes</Label>
                  <Textarea rows={2} value={formData.notes} onChange={(e) => setFormData((f) => ({ ...f, notes: e.target.value }))} />
                </div>
              </div>
              <div className="space-y-1.5 p-4 rounded-xl" style={{ backgroundColor: '#FFF6ED' }}>
                <div className="flex justify-between text-sm"><span className="text-gray-600">Subtotal</span><span className="font-semibold">{formatCurrency(subtotal)}</span></div>
                <div className="flex justify-between text-sm"><span className="text-gray-600">Tax ({formData.taxRate}%)</span><span className="font-semibold">{formatCurrency(tax)}</span></div>
                <div className="flex justify-between text-sm"><span className="text-gray-600">Discount</span><span className="font-semibold text-red-600">-{formatCurrency(formData.discount || 0)}</span></div>
                {previousBalance !== 0 && (
                  <div className="flex justify-between text-sm bg-yellow-50 px-2 rounded">
                    <span className="text-yellow-800">Previous Balance</span>
                    <span className="font-semibold text-yellow-800">{formatCurrency(previousBalance)}</span>
                  </div>
                )}
                {isEdit && previousBalance > 0 && (
                  <Button type="button" size="sm" variant="outline" disabled={saving} onClick={clearPreviousBalance}>
                    Clear Previous Balance
                  </Button>
                )}
                <div className="flex justify-between py-2 my-1 rounded px-2" style={{ backgroundColor: accent }}>
                  <span className="font-bold text-white uppercase text-sm">Grand Total</span>
                  <span className="font-bold text-white text-lg">{formatCurrency(grandTotal)}</span>
                </div>
                <div className="flex justify-between text-sm"><span className="text-gray-600">Paid</span><span className="font-semibold text-green-700">{formatCurrency(formData.paidAmount || 0)}</span></div>
                {orderAdvanceTotal > 0.009 && (
                  <div className="flex justify-between text-[11px] text-emerald-800"><span>of which order payments</span><span>{formatCurrency(orderAdvanceTotal)}</span></div>
                )}
                {creditUse > 0 && (
                  <div className="flex justify-between text-sm"><span className="text-gray-600">Advance applied</span><span className="font-semibold text-emerald-800">-{formatCurrency(creditUse)}</span></div>
                )}
                <div className="flex justify-between border-t border-gray-300 pt-2 mt-1">
                  <span className="font-bold text-sm">Balance Due</span>
                  <span className={`font-bold text-lg ${balance > 0 ? 'text-red-600' : 'text-green-700'}`}>{formatCurrency(balance)}</span>
                </div>
                <div className="pt-2">
                  <Badge className={`${derivedStatus() === 'Paid' ? 'bg-green-100 text-green-800' : derivedStatus() === 'Partial' ? 'bg-yellow-100 text-yellow-800' : 'bg-red-100 text-red-800'}`}>
                    Status: {derivedStatus()}
                  </Badge>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="flex items-center gap-3">
          <Button type="submit" style={{ backgroundColor: accent }} className="text-white" disabled={saving}>
            <Save className="h-4 w-4 mr-2" />{saving ? 'Saving…' : isEdit ? 'Update Invoice' : 'Create Invoice'}
          </Button>
          <Button type="button" variant="outline" onClick={() => navigate('/invoices')}>Cancel</Button>
        </div>
        </DndContext>
      </form>
      <ReceivePaymentDialog
        invoice={receiveOpen ? savedInvoice : null}
        onClose={() => setReceiveOpen(false)}
        onSaved={({ invoice }) => {
          if (!invoice) return;
          const added = (Number(invoice.paidAmount) || 0) - (Number(savedInvoice?.paidAmount) || 0);
          setSavedInvoice(invoice);
          setFormData((current) => ({ ...current, paidAmount: (Number(current.paidAmount) || 0) + added }));
        }}
      />
    </GuardedPage>
  );
};

export default InvoiceForm;
