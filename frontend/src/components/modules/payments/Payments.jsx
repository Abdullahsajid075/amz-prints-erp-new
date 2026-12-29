import { todayKey } from '@/utils/today';
import { preparePaymentChime } from '@/utils/paymentSound';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import CardMenu from '@/components/shared/CardMenu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { FormSection } from '@/components/ui/form-section';
import { paymentsAPI, settingsAPI, customersAPI, ordersAPI, invoicesAPI } from '@/services/api';
import { clearGasCache } from '@/services/gasClient';
import { notifyPaymentEvent, printPaymentSlip, openBlankWhatsAppTab } from '@/services/notifications';
import { lookupCustomerPhone, firstPhone } from '@/utils/notifyPhone';
import CustomerPicker, { requireCustomer } from '@/components/shared/CustomerPicker';
import { formatCurrency, formatDate } from '@/utils/helpers';
import { sortBy } from '@/utils/sortBy';
import { displayPaymentRef } from '@/utils/posSale';
import { cancelledPaymentIds, cashTotals, paymentAction } from '@/utils/paymentRows';
import { isAdminUser } from '@/utils/customerHelpers';
import { useAuth } from '@/context/AuthContext';
import { CancelPaymentDialog, CustomerCredits, PaymentMismatches } from './PaymentCorrections';
import FilterToggle from '@/components/shared/FilterToggle';
import SortBar from '@/components/shared/SortBar';
import PageHeader from '@/components/shared/PageHeader';
import { useBrand } from '@/context/BrandContext';
import { Plus, Search, Edit, Trash2, CreditCard, TrendingUp, TrendingDown, Wallet, Building, Save, X, ArrowDownLeft, ArrowUpRight, Printer } from 'lucide-react';
import { WhatsAppIcon } from '@/components/shared/WhatsAppIcon';
import { toast } from 'sonner';

const PAYMENT_SORT_OPTS = [
  { value: 'date', label: 'Date' },
  { value: 'party', label: 'Party' },
  { value: 'amount', label: 'Amount' },
  { value: 'type', label: 'Type' },
];

const CATEGORIES = ['Invoice Payment', 'POS Sale', 'Purchase Payment', 'Expense Payment', 'Refund', 'Other Income', 'Owner Deposit', 'Owner Withdrawal'];
const TYPES = [
  { key: 'inflow', label: 'Money In', color: '#10B981', icon: ArrowDownLeft },
  { key: 'outflow', label: 'Money Out', color: '#EF4444', icon: ArrowUpRight }
];

const empty = {
  get date() { return todayKey(); },
  type: 'inflow',
  category: 'Invoice Payment',
  method: 'Cash',
  customerId: '',
  party: '',
  partyPhone: '',
  partyEmail: '',
  partyAddress: '',
  reference: '',
  amount: 0,
  notes: '',
  balanceDue: 0,
  totalAmount: 0,
  linkedOrderId: '',
  linkedInvoiceId: '',
  linkedCustomerId: '',
  linkedLabel: '',
};

function normalizePayment(p = {}) {
  return {
    id: p.id,
    date: p.date || '',
    type: p.type || 'inflow',
    category: p.category || '',
    customerId: p.customerId || p.customerid || '',
    party: p.party || p.customerName || p.customername || '',
    partyPhone: p.partyPhone || p.partyphone || p.phone || p.customerPhone || p.customerphone || '',
    partyEmail: p.partyEmail || p.partyemail || p.email || p.customerEmail || '',
    partyAddress: p.partyAddress || p.address || '',
    reference: p.reference || p.refId || p.refid || '',
    amount: Number(p.amount) || 0,
    method: p.method || 'Cash',
    notes: p.notes || '',
    balanceDue: Number(p.balanceDue ?? p.balancedue ?? 0) || 0,
    totalAmount: Number(p.totalAmount ?? p.totalamount ?? 0) || 0,
    linkedOrderId: p.linkedOrderId || p.linkedorderid || '',
    linkedInvoiceId: p.linkedInvoiceId || p.linkedinvoiceid || '',
    linkedLabel: p.linkedLabel || '',
  };
}

function invoiceDue(inv) {
  const total = Number(inv.totalAmount ?? inv.total ?? 0);
  const paid = Number(inv.paidAmount ?? inv.paid ?? 0);
  if (inv.balanceAmount != null) return Math.max(0, Number(inv.balanceAmount));
  return Math.max(0, total - paid);
}

function matchRef(row, needle) {
  const n = String(needle || '').trim().toLowerCase();
  if (!n) return false;
  const keys = [
    row.orderId, row.orderid, row.id, row.trackingNumber, row.trackingnumber,
    row.invoiceNumber, row.invoiceno, row.invoiceNo, row.shareToken,
  ].map((v) => String(v || '').trim().toLowerCase()).filter(Boolean);
  return keys.includes(n) || keys.some((k) => k.endsWith(n) || n.endsWith(k));
}

const Payments = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { company } = useBrand();
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [payments, setPayments] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [methods, setMethods] = useState(['Cash', 'Bank Transfer', 'UPI', 'Card', 'Cheque']);
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState({ search: '', category: undefined, method: undefined, from: '', to: '' });
  const [sort, setSort] = useState({ field: 'date', dir: 'desc' });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [formData, setFormData] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [invoices, setInvoices] = useState([]);
  const [allocPay, setAllocPay] = useState(null);
  const [allocRows, setAllocRows] = useState([]);
  const [allocSaving, setAllocSaving] = useState(false);

  const loadCustomers = useCallback(async () => {
    try {
      const [custRes, invRes] = await Promise.all([
        customersAPI.getAll(),
        invoicesAPI.getAll().catch(() => ({ data: [] })),
      ]);
      setCustomers(Array.isArray(custRes.data) ? custRes.data : []);
      setInvoices(Array.isArray(invRes.data) ? invRes.data : []);
    } catch (err) {
      console.error(err);
    }
  }, []);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await paymentsAPI.getAll();
      const list = Array.isArray(res.data) ? res.data : [];
      setPayments(list.map(normalizePayment));
    } catch (err) {
      console.error('Failed to fetch payments', err);
      toast.error('Failed to load payments');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCustomers();
    settingsAPI.get().then(res => {
      const enabled = (res.data?.payments?.methods || []).filter(m => m.enabled).map(m => m.name);
      if (enabled.length) setMethods(enabled);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { loadPayments(); }, []);

  const filtered = payments.filter((p) => (!filters.search
      || p.party?.toLowerCase().includes(filters.search.toLowerCase())
      || p.reference?.toLowerCase().includes(filters.search.toLowerCase()))
    && (!filters.category || p.category === filters.category)
    && (!filters.method || p.method === filters.method)
    && (!filters.from || String(p.date).slice(0, 10) >= filters.from)
    && (!filters.to || String(p.date).slice(0, 10) <= filters.to));
  const usedCategories = [...new Set([...CATEGORIES, ...payments.map((p) => p.category).filter(Boolean)])];
  const usedMethods = [...new Set([...methods, ...payments.map((p) => p.method).filter(Boolean)])];

  const sorted = useMemo(() => sortBy(filtered, sort, {
    date: (p) => p.date || '',
    party: (p) => p.party || '',
    amount: (p) => Number(p.amount || 0),
    type: (p) => p.type || '',
  }), [filtered, sort]);

  const cancelledIds = useMemo(() => cancelledPaymentIds(payments), [payments]);
  const cash = cashTotals(filtered);
  const stats = {
    inflow: cash.cashIn,
    outflow: cash.cashOut,
    count: filtered.length
  };
  stats.net = stats.inflow - stats.outflow;

  const openCreate = () => { setEditing(null); setFormData(empty); setDialogOpen(true); };
  // "Record …" in the phone's Create menu opens the form straight away.
  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    openCreate();
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  /** Money out is never an invoice payment, so the starting category changes with the type. */
  const pickType = (type) => setFormData((prev) => {
    const start = { inflow: 'Invoice Payment', outflow: 'Expense Payment' };
    return { ...prev, type, category: Object.values(start).includes(prev.category) ? start[type] : prev.category };
  });

  const openEdit = (p) => {
    const row = normalizePayment(p);
    setEditing(row);
    setFormData({
      ...empty,
      ...p,
      customerId: p.customerId || '',
      partyPhone: p.partyPhone || p.phone || '',
      balanceDue: Number(p.balanceDue) || 0,
      totalAmount: Number(p.totalAmount) || 0,
      linkedOrderId: p.linkedOrderId || '',
      linkedInvoiceId: p.linkedInvoiceId || '',
    });
    setDialogOpen(true);
  };

  /** Auto-fill amount / customer from Order or Invoice number (optional link). */
  const lookupReference = async () => {
    const ref = String(formData.reference || '').trim();
    if (!ref) {
      toast.error('Enter Order / Invoice number first');
      return;
    }
    setLookingUp(true);
    try {
      const [ordRes, invRes] = await Promise.all([
        ordersAPI.getAll().catch(() => ({ data: [] })),
        invoicesAPI.getAll().catch(() => ({ data: [] })),
      ]);
      const orders = Array.isArray(ordRes.data) ? ordRes.data : [];
      const invoices = Array.isArray(invRes.data) ? invRes.data : [];

      const order = orders.find((o) => matchRef(o, ref) && String(o.docType || 'Order').toLowerCase() !== 'quotation');
      if (order) {
        const linkedInvoice = invoices.find((invoice) => order.invoiceId && String(invoice.id) === String(order.invoiceId));
        const customerId = order.customerId || linkedInvoice?.customerId || '';
        const canLinkCustomer = !linkedInvoice || String(linkedInvoice.customerId || '') === String(customerId);
        const total = Number(order.totalAmount || 0) || 0;
        const bal = Number(order.balanceAmount != null ? order.balanceAmount : Math.max(0, total - Number(order.advancePayment || 0)));
        setFormData((prev) => ({
          ...prev,
          reference: order.orderId || ref,
          linkedOrderId: order.id || '',
          linkedInvoiceId: '',
          linkedCustomerId: canLinkCustomer ? customerId : '',
          linkedLabel: `Order ${order.orderId || order.id}`,
          customerId: customerId || prev.customerId,
          party: order.customerName || prev.party,
          partyPhone: order.customerPhone || prev.partyPhone,
          partyEmail: order.customerEmail || prev.partyEmail,
          partyAddress: order.customerAddress || prev.partyAddress,
          totalAmount: total,
          balanceDue: bal,
          amount: bal > 0 ? bal : total,
          category: prev.category || 'Invoice Payment',
          type: 'inflow',
        }));
        toast.success(`Linked to order ${order.orderId} — amount set to balance`);
        return;
      }

      const invoice = invoices.find((inv) => matchRef(inv, ref));
      if (invoice) {
        const total = Number(invoice.total ?? invoice.totalAmount ?? 0) || 0;
        const paid = Number(invoice.paidAmount ?? invoice.paid ?? 0) || 0;
        const bal = Number(invoice.balanceAmount != null ? invoice.balanceAmount : Math.max(0, total - paid));
        setFormData((prev) => ({
          ...prev,
          reference: invoice.invoiceNumber || invoice.invoiceNo || ref,
          linkedInvoiceId: invoice.id || '',
          linkedOrderId: invoice.orderId || '',
          linkedCustomerId: invoice.customerId || '',
          linkedLabel: `Invoice ${invoice.invoiceNumber || invoice.invoiceNo || invoice.id}`,
          customerId: invoice.customerId || prev.customerId,
          party: invoice.customerName || prev.party,
          partyPhone: invoice.customerPhone || prev.partyPhone,
          partyEmail: invoice.customerEmail || prev.partyEmail,
          partyAddress: invoice.customerAddress || prev.partyAddress,
          totalAmount: total,
          balanceDue: bal,
          amount: bal > 0 ? bal : total,
          category: 'Invoice Payment',
          type: 'inflow',
        }));
        toast.success(`Linked to invoice — amount set to balance due`);
        return;
      }

      toast.error('No matching order or invoice — payment can still be saved as general Cash In');
      setFormData((prev) => ({ ...prev, linkedOrderId: '', linkedInvoiceId: '', linkedCustomerId: '', linkedLabel: '' }));
    } catch (err) {
      console.error(err);
      toast.error('Lookup failed');
    } finally {
      setLookingUp(false);
    }
  };

  const recordLinkedInflow = async (payload) => {
    if (payload.linkedInvoiceId) {
      const res = await invoicesAPI.pay(payload.linkedInvoiceId, {
        amount: payload.amount,
        customerId: payload.customerId,
        method: payload.method,
        notes: payload.notes,
        date: payload.date,
        orderId: payload.linkedOrderId || undefined,
      });
      const data = res.data || {};
      const invNo = data.invoice?.invoiceNumber || data.invoice?.invoiceNo;
      if (invNo) toast.message(`Recorded on invoice ${invNo}`);
      return normalizePayment({ ...payload, ...(data.payment || {}) });
    }
    const res = await ordersAPI.pay(payload.linkedOrderId, {
      amount: payload.amount,
      customerId: payload.customerId,
      method: payload.method,
      notes: payload.notes,
      date: payload.date,
    });
    const data = res.data || {};
    const invNo = data.invoice?.invoiceNumber || data.invoice?.invoiceNo;
    if (invNo) toast.message(`Recorded on invoice ${invNo}`);
    if (Number(data.extra) > 0) toast.message(`Extra ${formatCurrency(data.extra)} saved as customer credit`);
    return normalizePayment({ ...payload, ...(data.payment || {}) });
  };

  const afterSaveActions = async (payment, { pendingWindow = null } = {}) => {
    // Slip via hidden iframe (no popup permission)
    const slip = await printPaymentSlip(payment, company || {});
    if (!slip?.ok) toast.error('Could not open print dialog for payment slip');
    else toast.message('Payment slip sent to default printer');

    const phone = firstPhone(payment.partyPhone, payment.phone, payment.customerPhone);
    const notify = await notifyPaymentEvent({
      ...payment,
      partyPhone: phone,
      phone,
      amount: payment.amount,
      balanceDue: payment.balanceDue,
      partyEmail: payment.partyEmail || payment.email || '',
    }, {
      openWhatsApp: !!phone,
      forceWhatsApp: true,
      pendingWindow,
      sendEmail: false,
    });
    if (phone) {
      if (notify?.whatsappOpened) toast.message('WhatsApp opened — tap Send');
      else toast.error('WhatsApp did not open — check phone / Settings → Notifications');
    } else if (pendingWindow && !pendingWindow.closed) {
      try { pendingWindow.close(); } catch { /* ignore */ }
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (formData.type === 'inflow') {
      if (lookingUp) return;
      if (!requireCustomer({
        customerId: formData.customerId,
        customerName: formData.party,
        customerPhone: formData.partyPhone,
        customerEmail: formData.partyEmail,
      })) return;
      if (!editing && (formData.linkedOrderId || formData.linkedInvoiceId)) {
        if (!formData.linkedCustomerId || String(formData.linkedCustomerId) !== String(formData.customerId)) {
          toast.error('Check the customer on the linked order or invoice before saving payment.');
          return;
        }
      }
    } else if (!formData.party?.trim()) {
      toast.error('Party / person is required');
      return;
    }
    if (!(Number(formData.amount) > 0)) {
      toast.error('Enter a valid amount');
      return;
    }
    if (editing && !editing.id) {
      toast.error('Missing payment id — will not create duplicate');
      return;
    }

    const playChime = !editing ? preparePaymentChime() : undefined;
    // Pre-open WhatsApp tab during click (survives popup blocker after await)
    let waWindow = null;
    if (!editing && String(formData.partyPhone || formData.phone || '').trim()) {
      waWindow = openBlankWhatsAppTab();
    }

    setSaving(true);
    try {
      const ref = formData.reference || `TXN-${Date.now().toString().slice(-8)}`;
      const payload = {
        id: editing?.id,
        date: formData.date,
        type: formData.type,
        category: formData.category,
        method: formData.method,
        customerId: formData.customerId || '',
        party: formData.party,
        customerName: formData.party,
        partyPhone: formData.partyPhone || '',
        phone: formData.partyPhone || '',
        partyEmail: formData.partyEmail || '',
        email: formData.partyEmail || '',
        reference: ref,
        refId: ref,
        amount: Number(formData.amount) || 0,
        notes: formData.notes || '',
        balanceDue: Number(formData.balanceDue) || 0,
        totalAmount: Number(formData.totalAmount) || 0,
        linkedOrderId: formData.linkedOrderId || '',
        linkedInvoiceId: formData.linkedInvoiceId || '',
      };
      let saved;
      if (editing) {
        const res = await paymentsAPI.update(editing.id, payload);
        saved = normalizePayment(res.data || { ...editing, ...payload });
        toast.success('Payment updated');
      } else if (payload.type === 'inflow' && (payload.linkedOrderId || payload.linkedInvoiceId)) {
        saved = await recordLinkedInflow(payload);
        toast.success('Cash In recorded');
      } else {
        const res = await paymentsAPI.create({ ...payload, recordExpense: payload.type === 'outflow' });
        const { expenseNotice, allocations, extra } = res.data || {};
        saved = normalizePayment({ ...payload, ...(res.data || {}) });
        if (expenseNotice) toast.message(expenseNotice);
        if (allocations?.length) toast.message(`Applied to ${allocations.map((row) => row.invoiceNo).filter(Boolean).join(', ')}`);
        if (Number(extra) > 0) toast.message(`${formatCurrency(extra)} saved as customer credit`);
        toast.success(payload.type === 'outflow' ? 'Cash Out recorded' : 'Cash In recorded');
      }
      playChime?.();
      clearGasCache();
      setDialogOpen(false);
      loadPayments();
      if (!editing) {
        const keptPhone = await lookupCustomerPhone({
          phone: firstPhone(saved.partyPhone, saved.phone, saved.customerPhone, payload.partyPhone, payload.phone),
          customerId: saved.customerId || payload.customerId,
          customerName: saved.party || payload.party,
        });
        await afterSaveActions({
          ...saved,
          partyPhone: keptPhone,
          phone: keptPhone,
          totalAmount: saved.totalAmount || payload.totalAmount,
          balanceDue: saved.balanceDue ?? payload.balanceDue,
        }, { pendingWindow: waWindow });
      } else if (waWindow && !waWindow.closed) {
        try { waWindow.close(); } catch { /* ignore */ }
      }
    } catch (err) {
      console.error(err);
      if (waWindow && !waWindow.closed) {
        try { waWindow.close(); } catch { /* ignore */ }
      }
      toast.error(err.response?.data?.message || 'Failed to save payment');
    } finally {
      setSaving(false);
    }
  };

  const reprint = async (p) => {
    const slip = await printPaymentSlip(p, company || {});
    if (!slip?.ok) toast.error('Could not print slip');
    else toast.message('Payment slip sent to default printer');
  };

  const resendWhatsApp = async (p) => {
    const waWindow = openBlankWhatsAppTab();
    const phone = await lookupCustomerPhone({
      phone: firstPhone(p.partyPhone, p.phone, p.customerPhone),
      customerId: p.customerId,
      customerName: p.party || p.customerName,
    });
    if (!phone) {
      if (waWindow && !waWindow.closed) {
        try { waWindow.close(); } catch { /* ignore */ }
      }
      toast.error('No phone on this payment — edit and add party phone');
      return;
    }
    const notify = await notifyPaymentEvent({
      ...p,
      partyPhone: phone,
      phone,
    }, { pendingWindow: waWindow, forceWhatsApp: true, openWhatsApp: true });
    if (notify?.whatsappOpened) toast.message('WhatsApp opened — tap Send');
    else toast.error('Could not open WhatsApp');
  };

  const unallocated = payments.filter((p) => (
    String(p.category || '') === 'Customer Credit'
    && Number(p.balanceDue || p.amount || 0) > 0.009
    && String(p.type) === 'inflow'
  ));

  const openAllocate = (payment) => {
    const openInv = invoices.filter((inv) => (
      String(inv.customerId) === String(payment.customerId)
      && invoiceDue(inv) > 0.009
    ));
    setAllocPay(payment);
    setAllocRows(openInv.map((inv) => ({
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      due: invoiceDue(inv),
      amount: '',
    })));
  };

  const saveAllocate = async () => {
    if (!allocPay) return;
    const allocations = allocRows
      .map((row) => ({ invoiceId: row.invoiceId, amount: Number(row.amount) || 0 }))
      .filter((row) => row.amount > 0);
    if (!allocations.length) {
      toast.error('Enter at least one allocation amount');
      return;
    }
    const total = allocations.reduce((s, a) => s + a.amount, 0);
    const available = Number(allocPay.balanceDue || allocPay.amount || 0);
    if (total > available + 0.009) {
      toast.error('Allocated amount cannot exceed the available payment');
      return;
    }
    setAllocSaving(true);
    try {
      await customersAPI.allocate(allocPay.customerId, { paymentId: allocPay.id, allocations });
      toast.success('Payment allocated to invoice(s)');
      setAllocPay(null);
      loadPayments();
      loadCustomers();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Allocation failed');
    } finally {
      setAllocSaving(false);
    }
  };

  const refreshAll = () => { loadPayments(); loadCustomers(); };

  const handleDelete = async (id) => {
    if (window.confirm('Delete this payment record?')) {
      try { await paymentsAPI.delete(id); toast.success('Payment deleted'); loadPayments(); }
      catch (err) {
        console.error(err);
        toast.error(err?.response?.data?.message || 'Failed to delete');
        // Linked to an invoice after all: it has to be cancelled with a reason.
        if (err?.response?.status === 409 && isAdmin) setCancelTarget(payments.find((row) => row.id === id) || null);
      }
    }
  };

  return (
    <div className="erp-page space-y-5" data-testid="payments-page">
      <PageHeader
        eyebrow="Finance"
        title="Payments"
        subtitle="Complete transaction history — money in & out"
        actions={(
          <Button onClick={openCreate} style={{ backgroundColor: '#c84208' }} className="text-white rounded-xl" data-testid="add-payment-button">
            <Plus className="h-4 w-4 mr-2" />Record Transaction
          </Button>
        )}
      />

      {isAdmin && <PaymentMismatches onDone={refreshAll} />}
      <CustomerCredits customers={customers} isAdmin={isAdmin} onDone={refreshAll} />

      {unallocated.length > 0 && (
        <details className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 space-y-2" data-testid="unallocated-payments">
          <summary className="font-semibold text-amber-900 cursor-pointer">Unallocated customer payments ({unallocated.length})</summary>
          <p className="text-xs text-amber-800">These amounts are on the customer ledger but not yet applied to an invoice.</p>
          {unallocated.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-2 bg-white rounded-xl border px-3 py-2 text-sm">
              <span className="font-semibold flex-1">{p.party || 'Customer'}</span>
              <span>{formatCurrency(p.balanceDue || p.amount)} · {p.method} · {formatDate(p.date)}</span>
              <span className="text-xs text-slate-500">{displayPaymentRef(p) || p.id}</span>
              <Button size="sm" onClick={() => openAllocate(p)}>Allocate</Button>
            </div>
          ))}
        </details>
      )}

      <div className="erp-stats grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="erp-kpi flex items-center gap-3">
          <div className="hidden sm:flex shrink-0 w-11 h-11 rounded-xl items-center justify-center" style={{ backgroundColor: '#10B981' }}>
            <TrendingUp className="h-5 w-5 text-white" />
          </div>
          <div><p className="text-[10px] uppercase tracking-[0.12em] text-slate-500 font-bold">Money In</p><p className="font-display text-[15px] sm:text-lg font-bold text-emerald-700">{formatCurrency(stats.inflow)}</p></div>
        </div>
        <div className="erp-kpi flex items-center gap-3">
          <div className="hidden sm:flex shrink-0 w-11 h-11 rounded-xl items-center justify-center" style={{ backgroundColor: '#EF4444' }}>
            <TrendingDown className="h-5 w-5 text-white" />
          </div>
          <div><p className="text-[10px] uppercase tracking-[0.12em] text-slate-500 font-bold">Money Out</p><p className="font-display text-[15px] sm:text-lg font-bold text-rose-600">{formatCurrency(stats.outflow)}</p></div>
        </div>
        <div className="erp-kpi flex items-center gap-3">
          <div className="hidden sm:flex shrink-0 w-11 h-11 rounded-xl items-center justify-center" style={{ backgroundColor: '#c84208' }}>
            <Wallet className="h-5 w-5 text-white" />
          </div>
          <div><p className="text-[10px] uppercase tracking-[0.12em] text-slate-500 font-bold">Net Balance</p><p className={`font-display text-[15px] sm:text-lg font-bold ${stats.net >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{formatCurrency(stats.net)}</p></div>
        </div>
        <div className="erp-kpi flex items-center gap-3">
          <div className="hidden sm:flex shrink-0 w-11 h-11 rounded-xl items-center justify-center" style={{ backgroundColor: '#1C2430' }}>
            <CreditCard className="h-5 w-5 text-white" />
          </div>
          <div><p className="text-[10px] uppercase tracking-[0.12em] text-slate-500 font-bold">Transactions</p><p className="font-display text-[15px] sm:text-lg font-bold text-ink">{stats.count}</p></div>
        </div>
      </div>

      <div className="erp-filters erp-panel p-4">
        <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
          <div className="md:col-span-2 relative">
            <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
            <Input placeholder="Search by party or reference..." value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} className="pl-10 rounded-xl" data-testid="payment-search" />
            <FilterToggle active={!!(filters.category || filters.method || filters.from || filters.to)} />
          </div>
          <Select value={filters.category} onValueChange={(v) => setFilters({ ...filters, category: v === 'all' ? undefined : v })}>
            <SelectTrigger className="erp-filter-more" data-testid="category-filter"><SelectValue placeholder="All Categories" /></SelectTrigger>
            <SelectContent><SelectItem value="all">All Categories</SelectItem>{usedCategories.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={filters.method} onValueChange={(v) => setFilters({ ...filters, method: v === 'all' ? undefined : v })}>
            <SelectTrigger className="erp-filter-more" data-testid="method-filter"><SelectValue placeholder="All Methods" /></SelectTrigger>
            <SelectContent><SelectItem value="all">All Methods</SelectItem>{usedMethods.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
          </Select>
          <Input type="date" aria-label="From date" title="From date" className="erp-filter-more" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilters({ ...filters, from: e.target.value })} data-testid="payment-from-date" />
          <Input type="date" aria-label="To date" title="To date" className="erp-filter-more" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilters({ ...filters, to: e.target.value })} data-testid="payment-to-date" />
        </div>
        <div className="mt-3 max-w-md">
          <SortBar value={sort} onChange={setSort} options={PAYMENT_SORT_OPTS} />
        </div>
      </div>

      <div className="erp-table-wrap">
        <div className="px-4 py-3 border-b border-black/[0.05]">
          <h3 className="font-display text-sm font-bold text-ink">Transaction History</h3>
        </div>
        <div className="p-2 sm:p-3">
          {loading ? <div className="text-center py-8 text-slate-500">Loading...</div>
            : sorted.length === 0 ? (
              <div className="text-center py-12">
                <CreditCard className="h-12 w-12 mx-auto text-slate-300 mb-3" />
                <p className="text-slate-500 mb-4">No transactions yet.</p>
                <Button onClick={openCreate} style={{ backgroundColor: '#c84208' }} className="text-white rounded-xl"><Plus className="h-4 w-4 mr-2" />Record First Transaction</Button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="max-md:block">
                  <thead className="max-md:hidden"><tr>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Category</th>
                    <th>Party</th>
                    <th>Reference</th>
                    <th>Method</th>
                    <th className="!text-right">Amount</th>
                    <th className="!text-right">Actions</th>
                  </tr></thead>
                  <tbody className="max-md:block">
                    {sorted.map(p => {
                      const isIn = p.type === 'inflow';
                      const action = paymentAction(p, cancelledIds);
                      const T = isIn ? ArrowDownLeft : ArrowUpRight;
                      return (
                        <tr key={p.id} className="border-b hover:bg-orange-50/50 max-md:grid max-md:grid-cols-[1fr_auto] max-md:py-2 max-md:[&>td]:!border-0" data-testid={`payment-row-${p.id}`}>
                          <td className="py-3 px-3 text-sm text-gray-600 whitespace-nowrap max-md:!py-1 max-md:order-5 max-md:self-center">{formatDate(p.date)}</td>
                          <td className="py-3 px-3 max-md:hidden">
                            <div className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-semibold ${isIn ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                              <T className="h-3 w-3" />{isIn ? 'In' : 'Out'}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-sm max-md:!py-1 max-md:order-3 max-md:text-slate-600">
                            {p.category}<span className="md:hidden"> · {p.method}</span>
                            {action === 'cancelled' && <Badge className="ml-2 bg-rose-100 text-rose-800" title={p.notes}>Cancelled</Badge>}
                            {(action === 'cancelled' || p.category === 'Payment Cancelled') && <p className="text-[11px] text-slate-500 max-w-[240px]">{p.notes}</p>}
                          </td>
                          <td className="py-3 px-3 text-sm font-medium max-md:!py-1 max-md:order-1">{p.party}</td>
                          <td className="py-3 px-3 text-xs max-md:!py-1 max-md:order-4 max-md:text-right" style={{ color: '#c84208' }}>{displayPaymentRef(p) || '-'}</td>
                          <td className="py-3 px-3 max-md:hidden"><Badge variant="outline" className="text-xs gap-1"><Building className="h-3 w-3" />{p.method}</Badge></td>
                          <td className={`py-3 px-3 text-right font-bold whitespace-nowrap max-md:!py-1 max-md:order-2 ${isIn ? 'text-emerald-700' : 'text-rose-600'}`}>{isIn ? '+' : '-'}{formatCurrency(p.amount)}</td>
                          <td className="py-3 px-3 text-right max-md:!py-0 max-md:order-6">
                            <div className="flex items-center gap-1 justify-end">
                              <CardMenu
                                name={displayPaymentRef(p) || 'payment'}
                                testId={`payment-menu-${p.id}`}
                                groups={[
                                  {
                                    items: [
                                      { label: 'Print slip', icon: Printer, hint: 'POS printer', onSelect: () => reprint(p) },
                                      { label: 'Send slip', icon: WhatsAppIcon, iconClass: 'text-green-600', hint: 'WhatsApp', onSelect: () => resendWhatsApp(p) },
                                      action === 'edit' && { label: 'Edit payment', icon: Edit, onSelect: () => openEdit(p), testId: `edit-payment-${p.id}` },
                                    ],
                                  },
                                  {
                                    items: [
                                      action === 'cancel' && isAdmin && { label: 'Cancel payment', icon: X, danger: true, hint: 'If it is wrong', onSelect: () => setCancelTarget(p), testId: `cancel-payment-${p.id}` },
                                      action === 'edit' && { label: 'Delete payment', icon: Trash2, danger: true, onSelect: () => handleDelete(p.id), testId: `delete-payment-${p.id}` },
                                    ],
                                  },
                                ]}
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
        </div>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg" data-testid="payment-dialog">
          <DialogHeader><DialogTitle className="text-2xl font-bold" style={{ color: '#1F2937' }}>{editing ? 'Edit Payment' : 'Record Transaction'}</DialogTitle></DialogHeader>
          <form onSubmit={handleSave} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              {TYPES.map(t => {
                const Icon = t.icon;
                const active = formData.type === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => pickType(t.key)}
                    className={`px-3 py-2 rounded-lg border-2 transition-all flex items-center gap-2 ${active ? 'shadow-sm' : 'border-gray-200 hover:border-gray-300'}`}
                    style={active ? { borderColor: t.color, backgroundColor: t.color + '15' } : {}}
                    data-testid={`payment-type-${t.key}`}
                  >
                    <Icon className="h-5 w-5" style={{ color: t.color }} />
                    <span className="font-semibold text-sm" style={{ color: active ? t.color : '#374151' }}>{t.label}</span>
                  </button>
                );
              })}
            </div>
            <FormSection title="Payment" cols={2}>
              <div><Label>Date *</Label><Input type="date" value={formData.date} onChange={(e) => setFormData({ ...formData, date: e.target.value })} required data-testid="payment-date-input" /></div>
              <div><Label>{formData.type === 'outflow' ? 'Paid Amount (Rs) *' : 'Received Amount (Rs) *'}</Label><Input type="number" min="0" step="0.01" value={formData.amount} onChange={(e) => setFormData({ ...formData, amount: parseFloat(e.target.value) || 0 })} required data-testid="payment-amount-input" /></div>
              <div><Label>Category *</Label>
                <Select value={formData.category} onValueChange={(v) => setFormData({ ...formData, category: v })}>
                  <SelectTrigger data-testid="payment-category-select"><SelectValue /></SelectTrigger>
                  <SelectContent>{CATEGORIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div><Label>Payment Method *</Label>
                <Select value={formData.method} onValueChange={(v) => setFormData({ ...formData, method: v })}>
                  <SelectTrigger data-testid="payment-method-select"><SelectValue /></SelectTrigger>
                  <SelectContent>{methods.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </FormSection>

            <FormSection title={formData.type === 'inflow' ? 'Received from' : 'Paid to'}>
            {formData.type === 'inflow' ? (
              <CustomerPicker
                customers={customers}
                customerId={formData.customerId}
                customerName={formData.party}
                customerPhone={formData.partyPhone}
                customerEmail={formData.partyEmail}
                customerAddress={formData.partyAddress}
                onCustomersChange={(c) => setCustomers((prev) => [c, ...prev.filter((x) => x.id !== c.id)])}
                onChange={(next) => setFormData((prev) => ({
                  ...prev,
                  customerId: next.customerId,
                  party: next.customerName,
                  partyPhone: next.customerPhone,
                  partyEmail: next.customerEmail,
                  partyAddress: next.customerAddress,
                }))}
              />
            ) : (
              <div className="grid grid-cols-2 gap-4">
                <div><Label>Party / Person *</Label><Input value={formData.party} onChange={(e) => setFormData({ ...formData, party: e.target.value })} required placeholder="Vendor / recipient" />{formData.category === 'Purchase Payment' && <p className="mt-1 text-xs text-amber-800">Paying a vendor&apos;s bill? Use Pay on Purchases or Vendors, so that it comes off the vendor&apos;s statement.</p>}</div>
                <div><Label>Phone (WhatsApp)</Label><Input value={formData.partyPhone || ''} onChange={(e) => setFormData({ ...formData, partyPhone: e.target.value })} placeholder="03XXXXXXXXX" /></div>
              </div>
            )}
            </FormSection>

            <FormSection title="Order or invoice" cols={2}>
            <div className="col-span-full">
              <Label>Order / Invoice # (optional)</Label>
              <div className="flex gap-2">
                <Input
                  value={formData.reference}
                  onChange={(e) => setFormData({
                    ...formData,
                    reference: e.target.value,
                    linkedOrderId: '',
                    linkedInvoiceId: '',
                    linkedCustomerId: '',
                    linkedLabel: '',
                  })}
                  onBlur={() => {
                    if (formData.reference?.trim() && !formData.linkedOrderId && !formData.linkedInvoiceId) {
                      lookupReference();
                    }
                  }}
                  placeholder="ORD-0001 / INV-… / leave blank for general Cash In"
                  data-testid="payment-reference-input"
                />
                <Button type="button" variant="outline" className="shrink-0" disabled={lookingUp} onClick={lookupReference}>
                  {lookingUp ? '…' : 'Lookup'}
                </Button>
              </div>
              {formData.linkedLabel ? (
                <p className="text-[11px] text-emerald-700 mt-1">Linked: {formData.linkedLabel} — this order and its invoice both update</p>
              ) : (
                <p className="text-[11px] text-gray-500 mt-1">Look up the order or invoice this payment is for. Blank: an Invoice Payment goes on the customer's oldest bills.</p>
              )}
            </div>
              <div><Label>Bill / Order Total</Label><Input type="number" min="0" step="0.01" value={formData.totalAmount || 0} onChange={(e) => setFormData({ ...formData, totalAmount: parseFloat(e.target.value) || 0 })} placeholder="Auto from lookup" /></div>
              <div><Label>Balance Due</Label><Input type="number" min="0" step="0.01" value={formData.balanceDue || 0} onChange={(e) => setFormData({ ...formData, balanceDue: parseFloat(e.target.value) || 0 })} /></div>
              <div className="col-span-full"><Label>Notes</Label><Textarea rows={2} value={formData.notes} onChange={(e) => setFormData({ ...formData, notes: e.target.value })} /></div>
            </FormSection>
            <p className="text-xs text-gray-500">Save → updates order/invoice balance (if linked) · mini slip · WhatsApp · Dashboard / Reports / Ledger refresh.</p>
            <DialogFooter className="gap-2 pt-2">
              <DialogClose asChild><Button type="button" variant="outline"><X className="h-4 w-4 mr-1" />Cancel</Button></DialogClose>
              <Button type="submit" style={{ backgroundColor: '#c84208' }} className="text-white" disabled={saving} data-testid="save-payment-button"><Save className="h-4 w-4 mr-1" />{saving ? 'Saving...' : editing ? 'Update' : 'Record'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!allocPay} onOpenChange={(open) => { if (!open) setAllocPay(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Allocate payment</DialogTitle>
            <DialogDescription>
              {allocPay?.party} · available {formatCurrency(allocPay?.balanceDue || allocPay?.amount || 0)}
              {allocPay?.date ? ` · ${formatDate(allocPay.date)}` : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 max-h-[50vh] overflow-y-auto">
            {allocRows.length === 0 ? (
              <p className="text-sm text-slate-500">This customer has no open invoices.</p>
            ) : allocRows.map((row, idx) => (
              <div key={row.invoiceId} className="grid grid-cols-3 gap-2 items-end text-sm">
                <div className="col-span-2">
                  <p className="font-medium">{row.invoiceNumber}</p>
                  <p className="text-xs text-slate-500">Due {formatCurrency(row.due)}</p>
                </div>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={row.amount}
                  placeholder="0"
                  onChange={(e) => setAllocRows((list) => list.map((r, i) => (i === idx ? { ...r, amount: e.target.value } : r)))}
                />
              </div>
            ))}
          </div>
          <DialogFooter>
            <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
            <Button className="text-white" style={{ backgroundColor: '#c84208' }} disabled={allocSaving} onClick={saveAllocate}>
              {allocSaving ? 'Saving…' : 'Allocate'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CancelPaymentDialog payment={cancelTarget} onClose={() => setCancelTarget(null)} onDone={refreshAll} />
    </div>
  );
};

export default Payments;
