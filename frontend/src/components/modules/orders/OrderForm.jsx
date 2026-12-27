import { todayKey } from '@/utils/today';
import { preparePaymentChime } from '@/utils/paymentSound';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { GuardedPage } from '@/components/ui/unsaved-guard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ordersAPI, customersAPI, designersAPI, productsAPI, vendorsAPI, jobMaterialsAPI } from '@/services/api';
import { notifyOrderEvent } from '@/services/notifications';
import CustomerPicker, { requireCustomer } from '@/components/shared/CustomerPicker';
import LineItemsEditor from '@/components/modules/orders/LineItemsEditor';
import BillDiscount from '@/components/modules/orders/BillDiscount';
import { emptyProduct, itemTitle, lineAmount, lineForSave, linesFromSaved, linesProblem, linesTotal } from '@/utils/orderLines';
import { isJobLine } from '@/utils/jobCosting';
import ReceivePaymentDialog from '@/components/shared/ReceivePaymentDialog';
import { ORDER_STATUS, ORDER_STATUS_OPTIONS, isWebsiteOrder, isPendingStatus, normalizeOrderStatus, isCancelledOrderStatus } from '@/utils/constants';
import { confirmCancelOrder } from '@/utils/confirmCancelOrder';
import { formatCurrency } from '@/utils/helpers';
import { INVOICE_REQUIRED_MESSAGE, STOCK_REQUIRED_MESSAGE, canManuallyDeliver } from '@/utils/deliveryRules';
import { useBrand } from '@/context/BrandContext';
import { printOrderBookSlip } from '@/utils/orderBookSlip';
import { Trash2, Save, ArrowLeft, ClipboardList, AlertTriangle, Wallet, Receipt } from 'lucide-react';
import { toast } from 'sonner';
import { emailNoticeText } from '@/utils/orderEmail';
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';

const PANEL = 'rounded-2xl border-gray-200 shadow-sm';

const OrderForm = () => {
  const navigate = useNavigate();
  const unsaved = useRef(null);
  const { orderId } = useParams();
  const [searchParams] = useSearchParams();
  const calculatedJob = useLocation().state?.job;
  const isEdit = !!orderId;
  const { primary, company } = useBrand();
  const accent = primary || '#c84208';

  const [formData, setFormData] = useState({
    customerName: '',
    customerEmail: '',
    customerPhone: '',
    customerAddress: '',
    customerId: '',
    assignedDesigner: '',
    deliveryDate: '',
    remarks: '',
    advancePayment: 0,
    status: ORDER_STATUS.RECEIVED,
    products: [!isEdit && isJobLine(calculatedJob) ? { ...calculatedJob, _key: 'calculated' } : { ...emptyProduct(), ask: !isEdit }],
  });
  const [vendors, setVendors] = useState([]);
  const [materialSetup, setMaterialSetup] = useState({});

  const [customers, setCustomers] = useState([]);
  const [designers, setDesigners] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [pageLoading, setPageLoading] = useState(isEdit);
  const [prefilled, setPrefilled] = useState(false);
  const [originalStatus, setOriginalStatus] = useState('');
  const [posSale, setPosSale] = useState(false);
  const [clearingPayment, setClearingPayment] = useState(false);
  const [linkedInvoiceId, setLinkedInvoiceId] = useState('');
  const [originalAdvance, setOriginalAdvance] = useState(0);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [savedMoney, setSavedMoney] = useState({ total: 0, balance: 0 });
  const [linkedInvoiceNumber, setLinkedInvoiceNumber] = useState('');
  const [loaded, setLoaded] = useState(!isEdit);
  const [applyCredit, setApplyCredit] = useState(0);
  const [addDesignerOpen, setAddDesignerOpen] = useState(false);
  const [newDesigner, setNewDesigner] = useState({ name: '', phone: '', email: '' });
  const [createdInfo, setCreatedInfo] = useState(null);

  const fetchCustomers = useCallback(async () => {
    try {
      const response = await customersAPI.getAll();
      setCustomers(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      console.error('Error fetching customers:', error);
    }
  }, []);

  const fetchDesigners = useCallback(async () => {
    try {
      const response = await designersAPI.getAll();
      setDesigners(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      console.error('Error fetching designers:', error);
    }
  }, []);

  const fetchCatalog = useCallback(async () => {
    try {
      const response = await productsAPI.getForPicker();
      setCatalog(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      console.error(error);
    }
  }, []);

  const fetchCostingLists = useCallback(async () => {
    const [vendorRes, setupRes] = await Promise.allSettled([vendorsAPI.getAll(), jobMaterialsAPI.getAll()]);
    if (vendorRes.status === 'fulfilled') setVendors(Array.isArray(vendorRes.value.data) ? vendorRes.value.data : []);
    if (setupRes.status === 'fulfilled') setMaterialSetup(setupRes.value.data || {});
  }, []);

  const fetchOrder = useCallback(async () => {
    setPageLoading(true);
    try {
      const response = await ordersAPI.getById(orderId);
      const o = response.data || {};
      const dateOnly = (d) => {
        if (!d) return '';
        const s = String(d);
        if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
        try {
          return todayKey(new Date(d));
        } catch {
          return '';
        }
      };
      const products = linesFromSaved(o.products);

      setFormData({
        customerName: o.customerName || '',
        customerEmail: o.customerEmail || '',
        customerPhone: o.customerPhone || '',
        customerAddress: o.customerAddress || '',
        customerId: o.customerId || '',
        assignedDesigner: o.assignedDesigner || '',
        deliveryDate: dateOnly(o.deliveryDate),
        date: dateOnly(o.date) || dateOnly(new Date()),
        remarks: o.remarks || '',
        advancePayment: Number(o.advancePayment) || 0,
        status: o.status || ORDER_STATUS.RECEIVED,
        products,
        orderId: o.orderId || '',
        quotationId: o.quotationId || '',
        trackingNumber: o.trackingNumber || '',
        deliveryAddress: o.deliveryAddress || o.customerAddress || '',
      });
      setOriginalStatus(o.status || ORDER_STATUS.RECEIVED);
      setLinkedInvoiceId(o.invoiceId || '');
      setPosSale(String(o.docType).toLowerCase() === 'pos');
      setOriginalAdvance(Number(o.advancePayment) || 0);
      setSavedMoney({ total: Number(o.totalAmount) || 0, balance: Number(o.balanceAmount) || 0 });
      setLinkedInvoiceNumber(o.invoiceNumber || '');
      setLoaded(true);
    } catch (error) {
      console.error('Error fetching order:', error);
      toast.error('Failed to load order');
    } finally {
      setPageLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    fetchCustomers();
    fetchDesigners();
    fetchCatalog();
    fetchCostingLists();
    if (isEdit) fetchOrder();
  }, [isEdit, fetchCustomers, fetchDesigners, fetchCatalog, fetchCostingLists, fetchOrder]);

  // Prefill from token / query — never overwrite an edit load
  useEffect(() => {
    if (isEdit || prefilled || !loaded) return;
    const customerName = searchParams.get('customerName');
    const customerPhone = searchParams.get('customerPhone');
    const customerId = searchParams.get('customerId');
    const service = searchParams.get('service');
    if (!customerName && !customerPhone && !service && !customerId) return;

    setFormData((prev) => ({
      ...prev,
      customerName: customerName || prev.customerName,
      customerPhone: customerPhone || prev.customerPhone,
      customerId: customerId || prev.customerId,
      products: service
        ? [{ ...emptyProduct(), name: service }]
        : prev.products,
    }));
    setPrefilled(true);
  }, [isEdit, prefilled, loaded, searchParams]);

  // Auto-link prefilled phone to existing customer record
  useEffect(() => {
    if (isEdit || formData.customerId || !formData.customerPhone || !customers.length) return;
    const digits = String(formData.customerPhone).replace(/\D/g, '');
    if (!digits) return;
    const match = customers.find((c) => {
      const p = String(c.phone || '').replace(/\D/g, '');
      return p && (p === digits || p.slice(-10) === digits.slice(-10));
    });
    if (!match) return;
    setFormData((prev) => ({
      ...prev,
      customerId: match.id,
      customerName: match.name || prev.customerName,
      customerPhone: match.phone || prev.customerPhone,
      customerEmail: match.email || prev.customerEmail,
      customerAddress: match.address || prev.customerAddress,
    }));
  }, [customers, formData.customerId, formData.customerPhone, isEdit]);

  const designerSelectValue = useMemo(() => {
    const v = formData.assignedDesigner;
    if (!v) return 'none';
    const byId = designers.find((d) => String(d.id) === String(v));
    if (byId) return String(byId.id);
    const byName = designers.find((d) => String(d.name).toLowerCase() === String(v).toLowerCase());
    if (byName) return String(byName.id);
    return String(v);
  }, [formData.assignedDesigner, designers]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => String(c.id) === String(formData.customerId)) || null,
    [customers, formData.customerId],
  );
  const customerOutstanding = Number(selectedCustomer?.outstanding || 0);
  const customerCredit = Number(selectedCustomer?.creditBalance || 0);

  const calculateTotal = () => linesTotal(formData.products);
  const calculateBalance = () => Math.max(0, calculateTotal() - (Number(formData.advancePayment) || 0) - (Number(applyCredit) || 0));

  const deleteLocked = /^(delivered|completed|complete)$/i.test(String(originalStatus || ''));

  const handleDelete = async () => {
    if (!isEdit || !formData.orderId || loading || deleting || deleteLocked) return;
    if (!window.confirm(`Permanently delete order ${formData.orderId}?`)) return;
    setDeleting(true);
    try {
      await ordersAPI.delete(orderId);
      unsaved.current?.clear();
      toast.success('Order deleted successfully');
      navigate('/orders', { replace: true });
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to delete order');
      setDeleting(false);
    }
  };

  const clearDeletedPayment = async () => {
    if (clearingPayment || loading || deleting) return;
    if (!window.confirm(`Clear the deleted payment from ${formData.orderId} and make the sale balance due?`)) return;
    setClearingPayment(true);
    try {
      await ordersAPI.clearDeletedPosPayment(orderId);
      setOriginalAdvance(0);
      setFormData((previous) => ({ ...previous, advancePayment: 0 }));
      toast.success('Deleted payment cleared from POS sale');
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Could not clear the deleted payment');
    } finally {
      setClearingPayment(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (deleting || clearingPayment) return;
    if (!requireCustomer(formData)) return;
    const problem = linesProblem(formData.products, catalog);
    if (problem) {
      toast.error(problem);
      return;
    }
    if (isEdit && !orderId) {
      toast.error('Missing order id — refresh and try again (will not create duplicate)');
      return;
    }
    // A counter sale was handed over when it was made.
    if (!posSale && /^delivered$/i.test(String(formData.status || '')) && !linkedInvoiceId) {
      toast.error('Invoice Required: Please generate the invoice before delivering this order.');
      return;
    }
    if (/^delivered$/i.test(String(formData.status || '')) || /^closed$/i.test(String(formData.status || ''))) {
      const gate = canManuallyDeliver({
        ...formData,
        invoiceId: linkedInvoiceId,
        products: formData.products,
      }, catalog);
      if (!gate.ok) {
        toast.error(gate.message || INVOICE_REQUIRED_MESSAGE);
        return;
      }
    }

    if (isEdit && isCancelledOrderStatus(formData.status) && !isCancelledOrderStatus(originalStatus)
      && !(await confirmCancelOrder({
        ...formData, status: originalStatus, advancePayment: originalAdvance,
        invoiceId: linkedInvoiceId, invoiceNumber: linkedInvoiceNumber,
      }))) {
      setFormData((prev) => ({ ...prev, status: originalStatus }));
      return;
    }

    setLoading(true);
    try {
      const designerId = formData.assignedDesigner;
      const designerRow = designers.find((d) => String(d.id) === String(designerId))
        || designers.find((d) => String(d.name).toLowerCase() === String(designerId || '').toLowerCase());
      const designerName = designerRow?.name || formData.assignedDesigner || '';

      const cleanProducts = formData.products.map((p) => lineForSave(p, catalog));
      const shortLines = cleanProducts.filter((p) => (Number(p.backorder) || 0) > 0);
      if (shortLines.length) {
        toast.message(`${shortLines.map((p) => p.name).join(', ')} is short on stock — the order will still be booked. Delivery waits until the purchase is received. Acknowledgments → Need to purchase.`);
      }

      const totalAmount = linesTotal(cleanProducts);
      const advancePayment = Math.max(0, Number(formData.advancePayment) || 0);
      const orderData = {
        id: isEdit ? orderId : formData.id,
        orderId: formData.orderId || undefined,
        date: formData.date || undefined,
        customerId: formData.customerId || '',
        customerName: formData.customerName || '',
        customerPhone: formData.customerPhone || '',
        customerEmail: formData.customerEmail || '',
        customerAddress: formData.customerAddress || '',
        assignedDesigner: designerName,
        deliveryDate: formData.deliveryDate || '',
        deliveryAddress: formData.deliveryAddress || formData.customerAddress || '',
        remarks: formData.remarks || '',
        // Saved orders take money only through Receive Payment.
        advancePayment: isEdit ? undefined : advancePayment,
        status: formData.status || ORDER_STATUS.RECEIVED,
        quotationId: formData.quotationId || '',
        trackingNumber: formData.trackingNumber || undefined,
        products: cleanProducts,
        totalAmount,
        docType: 'Order',
        applyCredit: isEdit ? 0 : Math.max(0, Number(applyCredit) || 0),
      };

      const prevStatus = isEdit ? originalStatus : '';

      const notifyAndPrintAdvance = async (data, amount) => {
        await notifyOrderEvent({
          event: 'payment_received',
          order: data,
          payment: {
            amount,
            method: 'Cash',
            balanceDue: data.balanceAmount,
            customerPhone: data.customerPhone,
            customerName: data.customerName,
            reference: data.orderId,
          },
          sendEmail: false,
        });
        const printed = await printOrderBookSlip(data, { company, includePayment: true });
        if (!printed?.ok) toast.error('Could not open the payment slip. Print it again from Orders.');
      };

      if (isEdit) {
        const updated = await ordersAPI.update(orderId, orderData);
        unsaved.current?.clear();
        const server = updated.data || {};
        if (server.jobNotice) toast.warning(server.jobNotice);
        toast.success('Order updated successfully', { description: emailNoticeText(server) || undefined });
        if (server._invoiceError) toast.error(server._invoiceError);
        else if (server.invoiceSync?.message) toast.message(server.invoiceSync.message);
        else if (server.invoiceNumber) toast.message(`Invoice ${server.invoiceNumber} linked to this order`);
        const data = {
          ...orderData,
          ...server,
          // Prefer what we just saved if server omits / mis-parses products
          products: (Array.isArray(server.products) && server.products.length)
            ? server.products
            : orderData.products,
          customerName: server.customerName || orderData.customerName,
          customerPhone: server.customerPhone || orderData.customerPhone,
          customerEmail: server.customerEmail || orderData.customerEmail,
          customerAddress: server.customerAddress || orderData.customerAddress,
          assignedDesigner: server.assignedDesigner || orderData.assignedDesigner,
          remarks: server.remarks != null ? server.remarks : orderData.remarks,
          trackingNumber: server.trackingNumber || orderData.trackingNumber,
        };

        // Payments live on invoices — no payment slip from the order form.
        const statusChanged = String(prevStatus) !== String(data.status || orderData.status);
        if (statusChanged && isPendingStatus(data.status)) {
          toast.message('Saved as Pending — Confirm from Orders to send WhatsApp');
        } else if (statusChanged) {
          const confirmingWebsite = isPendingStatus(prevStatus)
            && String(data.status) === ORDER_STATUS.RECEIVED
            && isWebsiteOrder(data);
          const notify = await notifyOrderEvent({
            event: confirmingWebsite ? 'website_confirmed' : 'status',
            order: data,
            sendEmail: false,
          });
          toast.message(confirmingWebsite
            ? 'Confirmation WhatsApp opened — tap Send'
            : 'WhatsApp opened — tap Send (status update)');
          const gasEmail = server?._notifications?.email;
          if (gasEmail?.ok === false) {
            toast.error(gasEmail.error || 'Status email failed — authorize Mail in Apps Script');
          } else if (gasEmail?.ok) {
            toast.success(`Email sent to ${data.customerEmail}`);
          }
          if (notify?.emailError) toast.error(notify.emailError);
        }
      } else {
        const playChime = advancePayment > 0 ? preparePaymentChime() : undefined;
        const created = await ordersAPI.create(orderData);
        unsaved.current?.clear();
        playChime?.();
        toast.success('Order created successfully', { description: emailNoticeText(created.data) || undefined });
        const data = { ...orderData, ...(created.data || {}) };
        if (data.jobNotice) toast.warning(data.jobNotice);
        if (created.data?._invoiceError) toast.error(created.data._invoiceError);
        else if (created.data?.invoiceNumber) toast.message(`Invoice ${created.data.invoiceNumber} linked for this payment`);
        setCreatedInfo({
          ...data,
          orderId: data.orderId || created.data?.orderId || '',
          trackingNumber: data.trackingNumber || created.data?.trackingNumber || '',
          invoiceNumber: created.data?.invoiceNumber || '',
        });
        if (advancePayment > 0) {
          await notifyAndPrintAdvance(data, advancePayment);
          toast.message('Advance saved. WhatsApp message prepared and payment slip opened.');
        } else {
          await notifyOrderEvent({ event: 'created', order: data, sendEmail: false });
          toast.message('WhatsApp opened � tap Send to notify customer');
        }
        const gasEmail = created.data?._notifications?.email;
        if (gasEmail?.ok === false) {
          toast.error(gasEmail.error || 'Order email failed — authorize Mail in Apps Script as amazonprinting@gmail.com');
        } else if (gasEmail?.ok) {
          toast.success(`Order email sent to ${data.customerEmail}`);
        }
        return;
      }
      navigate('/orders');
    } catch (error) {
      console.error('Error saving order:', error);
      toast.error(error.response?.data?.message || (isEdit ? 'Failed to update order' : 'Failed to create order'));
    } finally {
      setLoading(false);
    }
  };

  if (pageLoading || (isEdit && !loaded)) {
    return <div className="py-16 text-center text-gray-500">Loading order…</div>;
  }

  return (
    <GuardedPage ref={unsaved} className="max-w-6xl mx-auto space-y-4 pb-6" data-testid="order-form">
      <div className="erp-page-banner erp-page-banner--shell overflow-hidden">
        <div className="h-1.5" style={{ backgroundColor: accent }} />
        <div className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="outline" size="sm" onClick={() => navigate('/orders')} data-testid="back-button">
              <ArrowLeft className="h-4 w-4 mr-1.5" />Back
            </Button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <ClipboardList className="h-5 w-5 shrink-0" style={{ color: accent }} />
                <h1 className="text-xl font-bold truncate" style={{ color: '#24211e' }}>
                  {isEdit ? 'Edit Order' : 'New Order'}
                </h1>
              </div>
              {(formData.orderId || formData.quotationId) && (
                <p className="text-xs text-gray-500 mt-0.5 pl-7">
                  {[formData.orderId, formData.quotationId && 'Made from a quotation']
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            </div>
          </div>
          <Button
            type="submit"
            form="order-form-el"
            size="sm"
            style={{ backgroundColor: accent }}
            className="text-white"
            disabled={loading || deleting}
            data-testid="submit-order-button"
          >
            <Save className="h-4 w-4 mr-1.5" />
            {loading ? 'Saving…' : (isEdit ? 'Update Order' : 'Create Order')}
          </Button>
        </div>
      </div>

      <form id="order-form-el" onSubmit={handleSubmit} className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          <Card className={PANEL}>
            <CardHeader className="px-4 pb-3 pt-4"><CardTitle className="text-base">1. Customer and delivery</CardTitle></CardHeader>
            <CardContent className="grid gap-x-6 gap-y-4 px-4 pb-4 md:grid-cols-2">
              <div className="min-w-0">
              <CustomerPicker
                customers={customers}
                customerId={formData.customerId}
                customerName={formData.customerName}
                customerPhone={formData.customerPhone}
                customerEmail={formData.customerEmail}
                customerAddress={formData.customerAddress}
                accent={accent}
                onCustomersChange={(c) => setCustomers((prev) => [c, ...prev.filter((x) => x.id !== c.id)])}
                onChange={(next) => {
                  setApplyCredit(0);
                  setFormData((prev) => ({ ...prev, ...next }));
                }}
              />
              {selectedCustomer && customerOutstanding > 0.009 && (
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3" data-testid="customer-due-warning">
                  <p className="text-sm font-bold text-amber-900 flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4" />This customer has an outstanding balance.
                  </p>
                  <p className="text-sm text-amber-800 mt-1">Pending amount: <strong>{formatCurrency(customerOutstanding)}</strong></p>
                </div>
              )}
              {selectedCustomer && customerCredit > 0.009 && (
                <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3" data-testid="customer-advance-card">
                  <p className="text-sm font-bold text-emerald-900 flex items-center gap-2">
                    <Wallet className="h-4 w-4" />This customer has available advance balance.
                  </p>
                  <p className="text-sm text-emerald-800 mt-1">Advance: <strong>{formatCurrency(customerCredit)}</strong></p>
                  <div className="mt-2">
                    <Label className="text-xs">Adjust against this order</Label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      max={Math.min(customerCredit, Math.max(0, calculateTotal() - (Number(formData.advancePayment) || 0)))}
                      value={applyCredit}
                      onChange={(e) => {
                        const due = Math.max(0, calculateTotal() - (Number(formData.advancePayment) || 0));
                        const next = Math.min(customerCredit, due, Math.max(0, Number(e.target.value) || 0));
                        setApplyCredit(next);
                      }}
                      data-testid="apply-credit-input"
                    />
                    <p className="text-[11px] text-emerald-700 mt-1">
                      After adjustment: advance {formatCurrency(Math.max(0, customerCredit - (Number(applyCredit) || 0)))} ·
                      order payable {formatCurrency(Math.max(0, calculateTotal() - (Number(formData.advancePayment) || 0) - (Number(applyCredit) || 0)))}
                    </p>
                  </div>
                </div>
              )}
              </div>
              <div className="grid min-w-0 content-start gap-3 sm:grid-cols-2">
                <div>
                  <Label className="text-xs">Delivery Date *</Label>
                  <Input
                    type="date"
                    value={formData.deliveryDate}
                    onChange={(e) => setFormData((prev) => ({ ...prev, deliveryDate: e.target.value }))}
                    required
                    data-testid="delivery-date-input"
                  />
                </div>
                <div>
                  <Label className="text-xs">Status</Label>
                  <Select
                    value={normalizeOrderStatus(formData.status) || ORDER_STATUS.RECEIVED}
                    onValueChange={(value) => setFormData((prev) => ({ ...prev, status: value }))}
                  >
                    <SelectTrigger data-testid="status-select"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ORDER_STATUS_OPTIONS.map((status) => {
                        const gate = canManuallyDeliver({
                          ...formData,
                          invoiceId: linkedInvoiceId,
                          products: formData.products,
                        }, catalog);
                        const deliverChoice = status === ORDER_STATUS.DELIVERED;
                        const blocked = deliverChoice && !gate.ok;
                        const label = !blocked
                          ? status
                          : (gate.message === STOCK_REQUIRED_MESSAGE ? 'Delivered (purchase required)' : 'Delivered (invoice required)');
                        return (
                        <SelectItem
                          key={status}
                          value={status}
                          disabled={blocked}
                        >
                          {label}
                        </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs">Assigned Designer</Label>
                  <Select
                    value={designerSelectValue}
                    onValueChange={(value) => {
                      if (value === 'none') {
                        setFormData((prev) => ({ ...prev, assignedDesigner: '' }));
                        return;
                      }
                      const d = designers.find((x) => String(x.id) === String(value));
                      setFormData((prev) => ({
                        ...prev,
                        assignedDesigner: d?.name || value,
                      }));
                    }}
                  >
                    <SelectTrigger data-testid="designer-select"><SelectValue placeholder="Select designer" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Unassigned</SelectItem>
                      {designers.map((designer) => (
                        <SelectItem key={designer.id} value={String(designer.id)}>
                          {designer.name}
                        </SelectItem>
                      ))}
                      {formData.assignedDesigner && designerSelectValue !== 'none'
                        && !designers.some((d) => String(d.id) === designerSelectValue) && (
                        <SelectItem value={designerSelectValue}>{formData.assignedDesigner}</SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                  <Button type="button" variant="link" className="h-auto p-0 text-xs mt-1" onClick={() => setAddDesignerOpen(true)}>
                    + Add designer
                  </Button>
                </div>
              <div className="sm:col-span-2">
                <Label className="text-xs">Remarks</Label>
                <Textarea
                  value={formData.remarks}
                  onChange={(e) => setFormData((prev) => ({ ...prev, remarks: e.target.value }))}
                  rows={2}
                  data-testid="remarks-input"
                />
              </div>
              </div>
            </CardContent>
          </Card>

          <Card className={PANEL}>
            <CardHeader className="px-4 pb-3 pt-4">
              <CardTitle className="text-base">2. Print jobs and items</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 px-4 pb-4">
              <LineItemsEditor
                lines={formData.products}
                onLines={(update) => setFormData((prev) => ({ ...prev, products: update(prev.products) }))}
                catalog={catalog}
                onCatalog={setCatalog}
                vendors={vendors}
                onVendors={setVendors}
                setup={materialSetup}
                accent={accent}
              />
            </CardContent>
          </Card>
        </div>

        <aside className="min-w-0 space-y-3 lg:sticky lg:top-20">
          <Card className={PANEL}>
            <CardHeader className="px-4 pb-2 pt-4"><CardTitle className="text-base">3. Bill and payment</CardTitle></CardHeader>
            <CardContent className="space-y-3 px-4 pb-4 text-sm">
              <ul className="space-y-2" data-testid="order-summary">
                {formData.products.map((line, index) => (
                  <li key={line._key} className="flex items-start justify-between gap-3">
                    <span className="min-w-0 break-words text-gray-700">{index + 1}. {itemTitle(line)}</span>
                    <span className="shrink-0">{formatCurrency(lineAmount(line))}</span>
                  </li>
                ))}
              </ul>
              <div className="border-t border-gray-200 pt-3">
                <BillDiscount lines={formData.products} onLines={(update) => setFormData((prev) => ({ ...prev, products: update(prev.products) }))} />
              </div>
              <div className="flex items-baseline justify-between border-t border-gray-200 pt-3">
                <span className="font-semibold">Order total</span>
                <strong className="text-xl" style={{ color: accent }} data-testid="order-total">{formatCurrency(calculateTotal())}</strong>
              </div>
              <div className="flex items-start justify-between gap-3">
                <Label htmlFor="advance-payment" className="pt-2.5 text-sm font-normal">{isEdit ? 'Received' : 'Received now'}</Label>
                {isEdit ? (
                  <div className="space-y-2 text-right">
                    <p className="font-bold text-xl text-emerald-700" data-testid="advance-received">{formatCurrency(formData.advancePayment)}</p>
                    {savedMoney.balance > 0 && !/cancel/i.test(originalStatus) && (
                      <Button type="button" size="sm" variant="outline" className="text-emerald-700 border-emerald-200" onClick={() => setReceiveOpen(true)} data-testid="receive-payment-button">
                        <Wallet className="h-4 w-4 mr-1" />Receive Payment
                      </Button>
                    )}
                  </div>
                ) : (
                  <Input
                    id="advance-payment"
                    className="h-10 w-32 bg-white text-right"
                    type="number"
                    min="0"
                    step="0.01"
                    value={formData.advancePayment}
                    onChange={(e) => setFormData((prev) => ({ ...prev, advancePayment: parseFloat(e.target.value) || 0 }))}
                    data-testid="advance-payment-input"
                  />
                )}
              </div>
              {Number(applyCredit) > 0 && (
                <div className="flex justify-between"><span>From advance balance</span><span>{formatCurrency(applyCredit)}</span></div>
              )}
              <div className="flex items-baseline justify-between border-t border-gray-200 pt-3">
                <span className="font-semibold">Balance due</span>
                <strong className="text-lg text-gray-900">{formatCurrency(calculateBalance())}</strong>
              </div>
              <Button type="submit" style={{ backgroundColor: accent }} className="h-11 w-full text-white" disabled={loading || deleting}>
                <Save className="h-4 w-4 mr-2" />
                {loading ? 'Saving…' : (isEdit ? 'Update Order' : 'Create Order')}
              </Button>
              <Button type="button" variant="outline" className="w-full" onClick={() => navigate('/orders')} data-testid="cancel-button">
                Cancel
              </Button>
              <p className="text-xs text-gray-600">
              {isEdit
                ? 'The same payment shows on the order and its invoice. To fix a wrong payment, an admin cancels it on the Payments page and enters it again.'
                : 'This payment is saved in Payments and moves to the invoice when it is made.'}
              </p>
            </CardContent>
          </Card>
          <div className="space-y-3">
          {isEdit && posSale && originalAdvance > 0 && (
            <Button
              type="button"
              variant="outline"
              disabled={loading || deleting || clearingPayment}
              onClick={clearDeletedPayment}
            >
              {clearingPayment ? 'Clearing…' : 'Clear deleted payment'}
            </Button>
          )}
          {isEdit && (
            <div>
              <Button
                type="button"
                variant="destructive"
                onClick={handleDelete}
                disabled={!formData.orderId || loading || deleting || deleteLocked}
              >
                <Trash2 className="h-4 w-4 mr-2" />
                {deleting ? 'Deleting…' : 'Delete Order'}
              </Button>
              {deleteLocked && <p className="mt-1 text-xs text-gray-600">Delivered and completed orders are locked.</p>}
            </div>
          )}
          </div>
        </aside>
      </form>

      <ReceivePaymentDialog
        order={receiveOpen ? {
          ...formData, id: orderId, invoiceNumber: linkedInvoiceNumber, totalAmount: savedMoney.total, balanceAmount: savedMoney.balance,
        } : null}
        onClose={() => setReceiveOpen(false)}
        onSaved={({ order }) => {
          if (!order) return;
          setSavedMoney({ total: Number(order.totalAmount) || 0, balance: Number(order.balanceAmount) || 0 });
          setOriginalAdvance(Number(order.advancePayment) || 0);
          setFormData((previous) => ({ ...previous, advancePayment: Number(order.advancePayment) || 0 }));
        }}
      />

      <Dialog open={addDesignerOpen} onOpenChange={setAddDesignerOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add designer</DialogTitle>
            <DialogDescription>Saved in HR employees with role Designer, then assigned to this order.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div><Label>Name</Label><Input value={newDesigner.name} onChange={(e) => setNewDesigner((p) => ({ ...p, name: e.target.value }))} /></div>
            <div><Label>Phone</Label><Input value={newDesigner.phone} onChange={(e) => setNewDesigner((p) => ({ ...p, phone: e.target.value }))} /></div>
            <div><Label>Email</Label><Input value={newDesigner.email} onChange={(e) => setNewDesigner((p) => ({ ...p, email: e.target.value }))} /></div>
          </div>
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
            <Button
              type="button"
              className="text-white"
              style={{ backgroundColor: accent }}
              onClick={async () => {
                if (!newDesigner.name.trim()) {
                  toast.error('Designer name required');
                  return;
                }
                try {
                  const res = await designersAPI.create(newDesigner);
                  const d = res.data;
                  setDesigners((prev) => [d, ...prev.filter((x) => x.id !== d.id)]);
                  setFormData((prev) => ({ ...prev, assignedDesigner: d.name }));
                  setAddDesignerOpen(false);
                  setNewDesigner({ name: '', phone: '', email: '' });
                  toast.success('Designer added');
                } catch (err) {
                  toast.error(err.response?.data?.message || 'Could not add designer');
                }
              }}
            >
              Save designer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!createdInfo} onOpenChange={(open) => { if (!open) { setCreatedInfo(null); navigate('/orders'); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{createdInfo?.updatedOrder ? 'Advance recorded' : 'Order created'}</DialogTitle>
            <DialogDescription>Numbers are saved on the order. Refresh will not generate new ones.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-sm">
            <p>Order number: <strong data-testid="created-order-id">{createdInfo?.orderId || '—'}</strong></p>
            {createdInfo?.invoiceNumber && <p>Invoice: <strong>{createdInfo.invoiceNumber}</strong></p>}
          </div>
          <DialogFooter className="gap-2 sm:justify-between">
            <Button
              type="button"
              variant="outline"
              className="text-orange-700 border-orange-200"
              data-testid="print-created-order-slip"
              onClick={async () => {
                const printed = await printOrderBookSlip(createdInfo, {
                  company,
                  includePayment: Number(createdInfo?.advancePayment || 0) > 0,
                });
                if (!printed?.ok) toast.error('Print dialog blocked — allow printing for order slip');
                else toast.message('Customer order slip sent to POS printer');
              }}
            >
              <Receipt className="h-4 w-4 mr-1" />Print customer slip
            </Button>
            <Button type="button" className="text-white" style={{ backgroundColor: accent }} onClick={() => { setCreatedInfo(null); navigate('/orders'); }}>
              Go to orders
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </GuardedPage>
  );
};

export default OrderForm;
