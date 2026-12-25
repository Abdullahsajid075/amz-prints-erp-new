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
import ProductPicker from '@/components/shared/ProductPicker';
import ProductQuickCreate from '@/components/shared/ProductQuickCreate';
import JobCostingEditor from '@/components/modules/orders/JobCostingEditor';
import { emptyJob, isJobLine, jobForSave, jobFromSaved, jobProblem } from '@/utils/jobCosting';
import ReceivePaymentDialog from '@/components/shared/ReceivePaymentDialog';
import { ORDER_STATUS, ORDER_STATUS_OPTIONS, isWebsiteOrder, isPendingStatus, normalizeOrderStatus } from '@/utils/constants';
import { formatCurrency } from '@/utils/helpers';
import { catalogFieldsForOrderLine } from '@/utils/productImage';
import { tracksInventory } from '@/utils/inventoryTrack';
import { productStock } from '@/utils/purchaseNeeds';
import { INVOICE_REQUIRED_MESSAGE, STOCK_REQUIRED_MESSAGE, canManuallyDeliver } from '@/utils/deliveryRules';
import { useBrand } from '@/context/BrandContext';
import { printOrderBookSlip } from '@/utils/orderBookSlip';
import { Plus, ShoppingBag, Trash2, Save, ArrowLeft, Calculator, ClipboardList, PackagePlus, AlertTriangle, Wallet, Receipt } from 'lucide-react';
import { toast } from 'sonner';
import { emailNoticeText } from '@/utils/orderEmail';
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';

const emptyProduct = () => ({
  _key: `p_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  productId: '',
  variationId: '',
  variationName: '',
  name: '',
  quantity: 1,
  rate: 0,
  size: '',
  material: '',
  notes: '',
  description: '',
  productType: 'Product',
});

const lineAmount = ({ quantity, rate }) => Number(((Number(quantity) || 0) * (Number(rate) || 0)).toFixed(2));

const isServiceLine = (line, catalog = []) => {
  if (String(line?.productType || '').toLowerCase() === 'service') return true;
  const p = catalog.find((x) => String(x.id) === String(line?.productId || ''));
  return String(p?.productType || '').toLowerCase() === 'service';
};

function SaleTypeSwitch({ job, onChange, testId }) {
  const option = (value, Icon, title, hint) => {
    const active = job === value;
    return (
      <button
        type="button"
        aria-pressed={active}
        onClick={() => { if (!active) onChange(value); }}
        className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${active ? 'border-orange-500 bg-orange-50' : 'border-gray-200 bg-white hover:bg-gray-50'}`}
        data-testid={`${testId}-${value ? 'job' : 'direct'}`}
      >
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${active ? 'text-orange-700' : 'text-gray-400'}`} />
        <span className="min-w-0">
          <span className={`block text-sm font-semibold ${active ? 'text-orange-800' : 'text-gray-700'}`}>{title}</span>
          <span className="block text-[11px] leading-snug text-gray-500">{hint}</span>
        </span>
      </button>
    );
  };
  return (
    <div role="group" aria-label="Is it a job?">
      <p className="mb-1 text-xs font-medium text-gray-700">Is it a job?</p>
      <div className="grid grid-cols-2 gap-2">
        {option(false, ShoppingBag, 'No, direct sale', 'Product, full packet, print or service')}
        {option(true, Calculator, 'Yes, it is a job', 'Paper and services with costing')}
      </div>
    </div>
  );
}

const OrderForm = () => {
  const navigate = useNavigate();
  const unsaved = useRef(null);
  // What was typed on the other side of the job question, kept in case of a wrong tap.
  const otherSide = useRef({});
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
    products: [!isEdit && isJobLine(calculatedJob) ? { ...calculatedJob, _key: 'calculated' } : emptyProduct()],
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
  const [quickProduct, setQuickProduct] = useState({ open: false, index: -1, name: '' });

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
      const products = Array.isArray(o.products) && o.products.length
        ? o.products.map((p, i) => {
            if (isJobLine(p)) return { ...jobFromSaved(p), _key: `job_${i}_${Date.now()}` };
            const productType = p.productType || (String(p.name || '').toLowerCase().includes('service') ? 'Service' : 'Product');
            const service = String(productType).toLowerCase() === 'service';
            return {
              _key: p._key || p.id || `p_${i}_${Date.now()}`,
              name: p.name || '',
              productId: p.productId || '',
              variationId: p.variationId || '',
              variationName: p.variationName || '',
              sku: p.sku || '',
              quantity: service ? 1 : (Number(p.quantity) || 1),
              rate: Number(p.rate) || 0,
              size: service ? '' : (p.size || ''),
              material: service ? '' : (p.material || ''),
              notes: p.notes || '',
              description: p.description || (service ? (p.notes || '') : ''),
              productType: service ? 'Service' : 'Product',
            };
          })
        : [emptyProduct()];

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

  const catalogValueFor = (line) => {
    if (line.productId && catalog.some((p) => String(p.id) === String(line.productId))) {
      return String(line.productId);
    }
    const match = catalog.find((p) => String(p.name).toLowerCase() === String(line.name || '').toLowerCase());
    return match ? String(match.id) : undefined;
  };

  const handleProductChange = (index, field, value) => {
    setFormData((prev) => {
      const products = prev.products.map((p, i) => {
        if (i !== index) return p;
        const amountInput = field === 'quantity' || field === 'rate' ? undefined : p.amountInput;
        return { ...p, [field]: value, amountInput };
      });
      return { ...prev, products };
    });
  };

  const changeLineAmount = (index, amountInput) => {
    setFormData((prev) => ({
      ...prev,
      products: prev.products.map((line, i) => {
        if (i !== index) return line;
        const quantity = Number(line.quantity);
        const amount = Number(amountInput);
        if (quantity <= 0 || !Number.isFinite(amount) || amount < 0) return line;
        return { ...line, amountInput, rate: amount / quantity };
      }),
    }));
  };

  const pickProduct = (index, productOrId) => {
    if (!productOrId) {
      setFormData((prev) => {
        const products = prev.products.map((line, i) => (
          i === index
            ? { ...emptyProduct(), _key: line._key }
            : line
        ));
        return { ...prev, products };
      });
      return;
    }
    const productId = typeof productOrId === 'object' ? productOrId.id : productOrId;
    const p = (typeof productOrId === 'object' && productOrId.id)
      ? productOrId
      : catalog.find((x) => String(x.id) === String(productId));
    if (!p) return;
    const fields = catalogFieldsForOrderLine(p);
    setFormData((prev) => {
      const products = prev.products.map((line, i) => (
        i === index
          ? {
              ...line,
              ...fields,
              amountInput: undefined,
              _key: line._key,
              notes: fields.productType === 'Service' ? (fields.description || '') : (line.notes || ''),
            }
          : line
      ));
      return { ...prev, products };
    });
  };

  const applyVariation = (index, product, variation) => {
    const fields = catalogFieldsForOrderLine(product, variation);
    setFormData((prev) => ({
      ...prev,
      products: prev.products.map((line, i) => (
        i === index ? { ...line, ...fields, amountInput: undefined, _key: line._key, quantity: line.quantity || 1 } : line
      )),
    }));
  };

  const goAddProduct = (index = -1, name = '') => {
    setQuickProduct({ open: true, index, name });
  };

  const lineHasCatalogProduct = (line) => Boolean(catalogValueFor(line));

  const addProduct = () => {
    setFormData((prev) => ({ ...prev, products: [...prev.products, emptyProduct()] }));
  };

  const setSaleType = (line, asJob) => {
    const key = line._key;
    const next = otherSide.current[key] || (asJob ? emptyJob() : emptyProduct());
    otherSide.current[key] = line;
    if (line.productId && line.name) unsaved.current?.mark();
    setFormData((prev) => ({
      ...prev,
      products: prev.products.map((p) => (p._key === key ? { ...next, _key: key } : p)),
    }));
  };

  const changeJob = (index, job) => {
    setFormData((prev) => ({ ...prev, products: prev.products.map((p, i) => (i === index ? job : p)) }));
  };

  const removeProduct = (index) => {
    setFormData((prev) => ({
      ...prev,
      products: prev.products.filter((_, i) => i !== index),
    }));
  };

  const calculateTotal = () => Number(formData.products.reduce((total, product) => total + lineAmount(product), 0).toFixed(2));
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
    const catalogLines = formData.products.filter((p) => !isJobLine(p));
    if (catalogLines.length && !catalog.length) {
      toast.error('Add a product to the catalog first');
      return;
    }
    const problem = formData.products.filter(isJobLine).map(jobProblem).find(Boolean);
    if (problem) {
      toast.error(problem);
      return;
    }
    if (!catalogLines.every(lineHasCatalogProduct)) {
      toast.error('Select a catalog product on every line (typed names are not allowed)');
      return;
    }
    if (isEdit && !orderId) {
      toast.error('Missing order id — refresh and try again (will not create duplicate)');
      return;
    }
    if (/^delivered$/i.test(String(formData.status || '')) && !linkedInvoiceId) {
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

    setLoading(true);
    try {
      const designerId = formData.assignedDesigner;
      const designerRow = designers.find((d) => String(d.id) === String(designerId))
        || designers.find((d) => String(d.name).toLowerCase() === String(designerId || '').toLowerCase());
      const designerName = designerRow?.name || formData.assignedDesigner || '';

      const cleanProducts = formData.products.map((p) => {
        if (isJobLine(p)) return jobForSave(p);
        const service = isServiceLine(p, catalog);
        const product = catalog.find((x) => String(x.id) === String(p.productId || ''));
        const qty = service ? 1 : (Number(p.quantity) || 0);
        const stock = product ? productStock(product, p.variationId) : 0;
        const tracked = product && !service && tracksInventory(product);
        const backorder = tracked ? (stock <= 0 ? qty : Math.max(0, qty - stock)) : 0;
        return {
          productId: p.productId || '',
          variationId: p.variationId || '',
          variationName: p.variationName || '',
          name: p.name || '',
          quantity: qty,
          rate: Number(p.rate) || 0,
          size: service ? '' : (p.size || ''),
          material: service ? '' : (p.material || ''),
          sku: p.sku || '',
          notes: service ? (p.description || p.notes || '') : (p.notes || ''),
          description: service ? (p.description || p.notes || '') : '',
          productType: service ? 'Service' : 'Product',
          backorder,
        };
      });
      const shortLines = cleanProducts.filter((p) => (Number(p.backorder) || 0) > 0);
      if (shortLines.length) {
        toast.message(`${shortLines.map((p) => p.name).join(', ')} is short on stock — the order will still be booked. Delivery waits until the purchase is received. Acknowledgments → Need to purchase.`);
      }

      const totalAmount = Number(cleanProducts.reduce((total, product) => total + lineAmount(product), 0).toFixed(2));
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
    <GuardedPage ref={unsaved} className="max-w-4xl mx-auto space-y-3 pb-6" data-testid="order-form">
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
                  {[formData.orderId, formData.quotationId && `Quote ${formData.quotationId}`]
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

      <form id="order-form-el" onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Card className="border-orange-100/80 shadow-sm rounded-2xl">
            <CardHeader className="py-2.5"><CardTitle className="text-base">Customer</CardTitle></CardHeader>
            <CardContent className="pt-0">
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
            </CardContent>
          </Card>

          <Card className="border-orange-100/80 shadow-sm rounded-2xl">
            <CardHeader className="py-2.5"><CardTitle className="text-base">Order Details</CardTitle></CardHeader>
            <CardContent className="pt-0 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                <div className="sm:col-span-2">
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
              </div>
              <div>
                <Label className="text-xs">Remarks</Label>
                <Textarea
                  value={formData.remarks}
                  onChange={(e) => setFormData((prev) => ({ ...prev, remarks: e.target.value }))}
                  rows={2}
                  data-testid="remarks-input"
                />
              </div>
            </CardContent>
          </Card>
        </div>

        <Card className="border-orange-100/80 shadow-sm rounded-2xl">
          <CardHeader className="py-3 flex flex-row items-center justify-between gap-2 space-y-0">
            <CardTitle className="text-base">Products / Items</CardTitle>
            <Button type="button" size="sm" variant="outline" onClick={goAddProduct} data-testid="goto-add-product">
              <PackagePlus className="h-4 w-4 mr-1.5" />
              Add New Product
            </Button>
          </CardHeader>
          <CardContent className="space-y-3 pt-0">
            {!catalog.length && (
              <div className="rounded-xl border border-dashed border-orange-300 bg-orange-50/60 p-4 text-center space-y-2">
                <p className="text-sm text-gray-700">The catalog is empty — add a product first, then book the order.</p>
                <Button type="button" size="sm" style={{ backgroundColor: accent }} className="text-white" onClick={goAddProduct}>
                  <PackagePlus className="h-4 w-4 mr-1.5" />
                  Add New Product
                </Button>
              </div>
            )}
            {formData.products.map((product, index) => {
              if (isJobLine(product)) {
                return (
                  <div key={product._key} className="rounded-xl border border-orange-200 bg-white p-3 space-y-2 shadow-sm" data-testid={`product-${index}`}>
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Item {index + 1} · Custom job</p>
                      {formData.products.length > 1 && (
                        <Button type="button" variant="ghost" size="icon" aria-label="Remove item" onClick={() => removeProduct(index)}>
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      )}
                    </div>
                    <SaleTypeSwitch job onChange={(asJob) => setSaleType(product, asJob)} testId={`sale-type-${index}`} />
                    <JobCostingEditor
                      job={product}
                      onChange={(job) => changeJob(index, job)}
                      catalog={catalog}
                      vendors={vendors}
                      onVendorAdded={(vendor) => setVendors((prev) => [vendor, ...prev])}
                      setup={materialSetup}
                      testId={`job-${index}`}
                    />
                  </div>
                );
              }
              const service = isServiceLine(product, catalog);
              return (
              <div key={product._key} className="rounded-xl border border-gray-100 bg-white p-3 space-y-2 shadow-sm" data-testid={`product-${index}`}>
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Item {index + 1}{service ? ' · Service' : ''}
                  </p>
                  {formData.products.length > 1 && (
                    <Button type="button" variant="ghost" size="icon" onClick={() => removeProduct(index)}>
                      <Trash2 className="h-4 w-4 text-red-600" />
                    </Button>
                  )}
                </div>
                <SaleTypeSwitch job={false} onChange={(asJob) => setSaleType(product, asJob)} testId={`sale-type-${index}`} />
                {service ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="sm:col-span-2">
                      <ProductPicker
                        catalog={catalog}
                        value={catalogValueFor(product) || ''}
                        selectedName={product.name}
                        onSelect={(p) => pickProduct(index, p)}
                        label="Service * (type to search)"
                        placeholder="Type any word to find service…"
                        testId={`product-select-${index}`}
                        required
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Label className="text-xs">Description *</Label>
                      <Textarea
                        className="bg-white min-h-[72px]"
                        value={product.description || product.notes || ''}
                        onChange={(e) => {
                          const v = e.target.value;
                          setFormData((prev) => ({
                            ...prev,
                            products: prev.products.map((p, i) => (
                              i === index ? { ...p, description: v, notes: v } : p
                            )),
                          }));
                        }}
                        placeholder="Service details…"
                        required
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Service Charges *</Label>
                      <Input
                        className="bg-white h-9"
                        type="number"
                        min="0"
                        step="0.01"
                        value={product.rate}
                        onChange={(e) => handleProductChange(index, 'rate', parseFloat(e.target.value) || 0)}
                        required
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Amount</Label>
                      <Input className="bg-orange-50 h-9 font-semibold" value={formatCurrency(Number(product.rate) || 0)} disabled />
                    </div>
                  </div>
                ) : (
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                  <div className="col-span-2 sm:col-span-3">
                    <ProductPicker
                      catalog={catalog}
                      value={catalogValueFor(product) || ''}
                      selectedName={product.name}
                      onSelect={(p) => pickProduct(index, p)}
                      onAddNew={(name) => goAddProduct(index, name)}
                      allowCreate
                      label="Product or service * (type to search)"
                      placeholder="Type any word to find it…"
                      testId={`product-select-${index}`}
                      required
                    />
                    {(() => {
                      const picked = catalog.find((x) => String(x.id) === String(product.productId || catalogValueFor(product)));
                      const vars = Array.isArray(picked?.variations) ? picked.variations : [];
                      if (!vars.length) return null;
                      return (
                        <select
                          className="mt-1 h-9 w-full rounded-md border px-2 text-sm"
                          value={product.variationId || ''}
                          onChange={(e) => applyVariation(index, picked, vars.find((v) => String(v.id) === e.target.value) || null)}
                        >
                          <option value="">Select variation</option>
                          {vars.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name || [v.size, v.color, v.material].filter(Boolean).join(' / ') || v.sku}
                              {v.price ? ` · Rs ${v.price}` : ''}
                            </option>
                          ))}
                        </select>
                      );
                    })()}
                    {!lineHasCatalogProduct(product) && (
                      <p className="text-[11px] text-red-600 mt-1">Product selection is required</p>
                    )}
                  </div>
                  <div>
                    <Label className="text-xs">Qty *</Label>
                    <Input
                      className="bg-white h-9"
                      type="number"
                      min="1"
                      value={product.quantity}
                      onChange={(e) => handleProductChange(index, 'quantity', parseInt(e.target.value, 10) || 1)}
                      required
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Rate *</Label>
                    <Input
                      className="bg-white h-9"
                      type="number"
                      min="0"
                      step="any"
                      value={product.rate}
                      onChange={(e) => handleProductChange(index, 'rate', parseFloat(e.target.value) || 0)}
                      required
                    />
                  </div>
                  <div>
                    <Label className="text-xs" htmlFor={`line-total-${product._key}`}>Item Total</Label>
                    <Input
                      id={`line-total-${product._key}`}
                      className="bg-orange-50 h-9 font-semibold"
                      type="number"
                      min="0"
                      step="0.01"
                      value={product.amountInput ?? lineAmount(product)}
                      onChange={(e) => changeLineAmount(index, e.target.value)}
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Size</Label>
                    <Input className="bg-white h-9" value={product.size} onChange={(e) => handleProductChange(index, 'size', e.target.value)} />
                  </div>
                  <div>
                    <Label className="text-xs">Material</Label>
                    <Input className="bg-white h-9" value={product.material} onChange={(e) => handleProductChange(index, 'material', e.target.value)} />
                  </div>
                  <div className="col-span-2 sm:col-span-4">
                    <Label className="text-xs">Notes</Label>
                    <Input className="bg-white h-9" value={product.notes} onChange={(e) => handleProductChange(index, 'notes', e.target.value)} />
                  </div>
                </div>
                )}
              </div>
              );
            })}

            <Button
              type="button"
              variant="outline"
              className="w-full border-dashed border-orange-300 text-orange-700 hover:bg-orange-50"
              onClick={addProduct}
              data-testid="add-product-button"
            >
              <Plus className="h-4 w-4 mr-2" />
              Add more items
            </Button>
          </CardContent>
        </Card>

        <Card className="border-orange-200 shadow-sm rounded-2xl overflow-hidden">
          <div className="h-1" style={{ backgroundColor: accent }} />
          <CardHeader className="py-2.5"><CardTitle className="text-base">Payment summary</CardTitle></CardHeader>
          <CardContent className="pt-0 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl p-3 bg-[#FFF6ED] border border-orange-100">
                <p className="text-[10px] uppercase tracking-wide text-gray-500">Order Total</p>
                <p className="font-bold text-xl" style={{ color: accent }}>{formatCurrency(calculateTotal())}</p>
              </div>
              <div>
                <Label className="text-xs">{isEdit ? 'Received' : 'Received at booking'}</Label>
                {isEdit ? (
                  <div className="space-y-2">
                    <p className="font-bold text-xl text-emerald-700" data-testid="advance-received">{formatCurrency(formData.advancePayment)}</p>
                    {savedMoney.balance > 0 && !/cancel/i.test(originalStatus) && (
                      <Button type="button" size="sm" variant="outline" className="text-emerald-700 border-emerald-200" onClick={() => setReceiveOpen(true)} data-testid="receive-payment-button">
                        <Wallet className="h-4 w-4 mr-1" />Receive Payment
                      </Button>
                    )}
                  </div>
                ) : <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={formData.advancePayment}
                  onChange={(e) => setFormData((prev) => ({ ...prev, advancePayment: parseFloat(e.target.value) || 0 }))}
                  data-testid="advance-payment-input"
                />}
              </div>
              <div className="rounded-xl p-3 bg-gray-50 border border-gray-100">
                <p className="text-[10px] uppercase tracking-wide text-gray-500">Balance Due</p>
                <p className="font-bold text-xl text-gray-900">{formatCurrency(calculateBalance())}</p>
              </div>
            </div>
            <p className="text-xs text-gray-500">
              {isEdit
                ? 'The same payment shows on the order and its invoice. To fix a wrong payment, an admin cancels it on the Payments page and enters it again.'
                : 'This payment is saved in Payments and moves to the invoice when it is made.'}
            </p>
          </CardContent>
        </Card>

        <div className="flex items-center gap-3 flex-wrap">
          <Button
            type="submit"
            style={{ backgroundColor: accent }}
            className="text-white"
            disabled={loading || deleting}
          >
            <Save className="h-4 w-4 mr-2" />
            {loading ? 'Saving…' : (isEdit ? 'Update Order' : 'Create Order')}
          </Button>
          <Button type="button" variant="outline" onClick={() => navigate('/orders')} data-testid="cancel-button">
            Cancel
          </Button>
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
            <div className="ml-auto">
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

      <ProductQuickCreate
        open={quickProduct.open}
        initialName={quickProduct.name}
        onOpenChange={(open) => setQuickProduct((q) => ({ ...q, open }))}
        onCreated={(created) => {
          setCatalog((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
          if (quickProduct.index >= 0) pickProduct(quickProduct.index, created);
        }}
      />
    </GuardedPage>
  );
};

export default OrderForm;
