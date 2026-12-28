import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import CardMenu from '@/components/shared/CardMenu';
import { StageColumn, StageTab } from './OrderBoard';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import JobCostingSummary from '@/components/modules/orders/JobCostingSummary';
import JobApproval, { JobApprovalCount } from './JobApproval';
import { isJobLine, jobApprovals } from '@/utils/jobCosting';
import { ordersAPI, settingsAPI, invoicesAPI, productsAPI } from '@/services/api';
import { openInvoicesForCustomer } from '@/utils/invoiceOrders';
import { escapeHtml } from '@/utils/priceTags';
import { formatCardCurrency, formatCurrency, formatDate, getStatusColor, invoiceBalanceDue } from '@/utils/helpers';
import { documentFileName } from '@/utils/printHelpers';
import { printOrderBookSlip } from '@/utils/orderBookSlip';
import { emailNoticeText } from '@/utils/orderEmail';
import { ORDER_STATUS, ORDER_STATUS_OPTIONS, OPEN_ORDER_STATUSES, isOpenOrder, isNotStartedOrder, isSettledOrderStatus, isCancelledOrderStatus, isWebsiteOrder, isPendingStatus, isPendingWebsiteOrder, normalizeOrderStatus } from '@/utils/constants';
import { INVOICE_REQUIRED_MESSAGE, STOCK_REQUIRED_MESSAGE, canManuallyDeliver, isReadyForDeliveryStatus } from '@/utils/deliveryRules';
import { confirmCancelOrder } from '@/utils/confirmCancelOrder';
import { sortBy, pinFirst } from '@/utils/sortBy';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import FilterToggle from '@/components/shared/FilterToggle';
import SortBar from '@/components/shared/SortBar';
import PageHeader from '@/components/shared/PageHeader';
import { openWhatsAppChat, fillTemplate, buildTemplateVars, resolveWhatsAppTemplate, notifyOrderEvent } from '@/services/notifications';
import { addBeforeSignature, orderReminderMessage } from '@/utils/whatsappMessages';
import { orderIsDeliveredWithBalance, openUrduBalanceWhatsApp } from '@/utils/customerHelpers';
import ReceivePaymentDialog from '@/components/shared/ReceivePaymentDialog';
import { useLiveOrderData } from '@/context/LiveOrdersContext';
import { Plus, Search, RefreshCw, Eye, Edit, Copy, Trash2, User, Phone, Mail, MapPin, Calendar, Package, FileText, X, Printer, Receipt, Truck, Link2, Bell, StickyNote, Wallet, Link, Globe, CheckCircle2, ChevronDown } from 'lucide-react';
import { WhatsAppIcon } from '@/components/shared/WhatsAppIcon';
import { toast } from 'sonner';

const ORDER_SORT_OPTS = [
  { value: 'date', label: 'Date' },
  { value: 'orderId', label: 'Order ID' },
  { value: 'customerName', label: 'Customer' },
  { value: 'status', label: 'Status' },
  { value: 'totalAmount', label: 'Amount' },
];

const COMPLETED_STATUSES = ['Delivered', 'Cancelled'];

const isLockedOrder = (order) => /^(delivered|completed|complete)$/i.test(String(order?.status || ''));

function orderDisplayTotal(order) {
  const direct = Number(order?.totalAmount);
  if (direct > 0) return direct;
  const fromProducts = (Array.isArray(order?.products) ? order.products : [])
    .reduce((s, p) => s + (Number(p.quantity) || 0) * (Number(p.rate) || 0), 0);
  return fromProducts || 0;
}

function orderBalanceDue(order) {
  const stored = Number(order?.balanceAmount);
  if (Number.isFinite(stored) && stored >= 0) return stored;
  return Math.max(0, orderDisplayTotal(order) - Number(order?.advancePayment || 0));
}

function trackingLinkFor(order) {
  const code = String(order?.trackingNumber || '').trim();
  return code ? `https://erp.amzprints.com/track/${encodeURIComponent(code)}` : '';
}

/** True when any advance has been recorded on the order. */
function hasAdvanceReceived(order) {
  return Number(order?.advancePayment || 0) > 0;
}

/** Design/proof already approved — hide Approval + Docs reminders. An order with jobs waits until each job is approved. */
function isDesignApproved(order) {
  const s = String(order?.status || '').trim().toLowerCase();
  if (!s) return false;
  const { jobs, waiting } = jobApprovals(order);
  if (jobs.length && !['ready', 'delivered', 'complete', 'cancel'].some((stage) => s.startsWith(stage))) return !waiting.length;
  if (/design\s*approved|proof\s*approved|approved/.test(s) && !/proof\s*approval/.test(s)) return true;
  // Past Proof Approval stage
  return ['printing', 'finishing', 'packing', 'ready', 'delivered', 'completed', 'complete'].some(
    (stage) => s === stage || s.startsWith(stage)
  );
}

/** Still waiting on design approval / docs — show those reminders. */
function needsDesignDocsReminder(order) {
  return !isDesignApproved(order);
}

const OrdersList = () => {
  const navigate = useNavigate();
  const { orderId: routeOrderId } = useParams();
  const { orders: allOrders, setOrders, loading, error, refresh: fetchOrders } = useLiveOrderData();
  useEffect(() => {
    if (error) toast.error('Failed to fetch orders');
  }, [error]);
  const [viewOrder, setViewOrder] = useState(null);
  const [viewOpen, setViewOpen] = useState(false);
  const [filters, setFilters] = useState({ search: '', status: undefined });
  const [sort, setSort] = useState({ field: 'date', dir: 'desc' });
  const [company, setCompany] = useState({});
  const [paymentOrder, setPaymentOrder] = useState(null);
  const [statusBusyId, setStatusBusyId] = useState('');
  const [addInvoicePick, setAddInvoicePick] = useState(null);
  const [phoneStage, setPhoneStage] = useState('');
  // null: closed, except while a search or status filter is looking for these orders.
  const [completedOpen, setCompletedOpen] = useState(null);
  const [addInvoiceBusy, setAddInvoiceBusy] = useState(false);
  const [catalog, setCatalog] = useState([]);

  const orders = useMemo(() => {
    const query = filters.search.trim().toLowerCase();
    const digits = query.replace(/\D/g, '');
    const words = query.split(/\s+/).filter(Boolean);
    return allOrders.filter((order) => {
      const type = String(order.docType || order.doctype || 'Order').toLowerCase();
      if (type === 'pos' || /pos\s*sale/i.test(String(order.remarks || ''))) return false;
      if (filters.status && normalizeOrderStatus(order.status) !== normalizeOrderStatus(filters.status)) return false;
      if (filters.payment === 'pending' && orderDisplayTotal(order) <= Number(order.advancePayment || 0)) return false;
      if (!query) return true;
      const text = [
        order.orderId, order.id, order.customerName, order.customerPhone, order.customerEmail,
        order.trackingNumber, order.status, order.remarks,
      ].map((value) => String(value || '').toLowerCase()).join(' ');
      return text.includes(query)
        || (words.length > 1 && words.every((word) => text.includes(word)))
        || (digits.length >= 3 && String(order.customerPhone || '').replace(/\D/g, '').includes(digits));
    });
  }, [allOrders, filters]);

  useEffect(() => {
    settingsAPI.get().then(res => setCompany(res.data?.company || {})).catch(() => {});
    productsAPI.getInventory().then((res) => setCatalog(res.data || [])).catch(() => setCatalog([]));
  }, []);

  useEffect(() => {
    if (!viewOpen) return;
    setViewOrder((current) => {
      const latest = current && allOrders.find((order) => String(order.id) === String(current.id));
      return latest ? { ...current, ...latest } : current;
    });
  }, [allOrders, viewOpen]);

  const sortedOrders = useMemo(() => sortBy(orders, sort, {
    date: (o) => o.date || o.orderDate || '',
    orderId: (o) => o.orderId || o.id || '',
    customerName: (o) => o.customerName || '',
    status: (o) => o.status || '',
    totalAmount: (o) => orderDisplayTotal(o),
  }), [orders, sort]);

  const { inProgress, completed } = useMemo(() => {
    const ip = pinFirst(
      sortedOrders.filter(isOpenOrder),
      (o) => (isNotStartedOrder(o) ? 1 : 0)
    );
    const co = sortedOrders.filter((o) => !isOpenOrder(o) && (COMPLETED_STATUSES.includes(o.status) || isSettledOrderStatus(o.status)));
    return { inProgress: ip, completed: co };
  }, [sortedOrders]);

  const lookingForCompleted = !!filters.search.trim() || (!!filters.status && !OPEN_ORDER_STATUSES.includes(normalizeOrderStatus(filters.status)));
  useEffect(() => { setCompletedOpen(null); }, [lookingForCompleted]);

  const columns = useMemo(() => OPEN_ORDER_STATUSES.map((status) => ({
    status,
    orders: inProgress.filter((order) => normalizeOrderStatus(order.status).toLowerCase() === status.toLowerCase()),
  })), [inProgress]);

  // A phone shows one stage at a time. If the chosen one empties, move on to a stage that has orders.
  const shownStage = (columns.find((c) => c.status === phoneStage && c.orders.length)
    || columns.find((c) => c.orders.length))?.status;

  const handleView = useCallback(async (orderId) => {
    try {
      const response = await ordersAPI.getById(orderId);
      setViewOrder(response.data);
      setViewOpen(true);
    } catch (error) {
      console.error('Error fetching order:', error);
      toast.error('Failed to load order details');
    }
  }, []);

  useEffect(() => {
    if (routeOrderId) void handleView(routeOrderId);
  }, [routeOrderId, handleView]);

  const handleDuplicate = async (orderId) => {
    try {
      await ordersAPI.duplicate(orderId);
      toast.success('Order duplicated successfully');
      fetchOrders();
    } catch (err) { toast.error(err?.response?.data?.message || 'Failed to duplicate order'); }
  };

  const handleDelete = async (orderId) => {
    const order = orders.find((o) => String(o.id) === String(orderId));
    if (isLockedOrder(order)) {
      toast.error('Delivered order is locked and cannot be deleted');
      return;
    }
    if (!window.confirm('Are you sure you want to delete this order?')) return;
    try {
      await ordersAPI.delete(orderId);
      toast.success('Order deleted successfully');
      fetchOrders();
    } catch (err) { toast.error(err?.response?.data?.message || 'Failed to delete order'); }
  };

  /** `isUndo` puts an order back without messaging the customer again. */
  const changeOrderStatus = async (order, status, { isUndo = false } = {}) => {
    if (!order?.id || String(order.status) === String(status)) return;
    if (/^delivered$/i.test(String(status)) || /^closed$/i.test(String(status))) {
      const gate = canManuallyDeliver(order, catalog);
      if (!gate.ok) {
        toast.error(gate.message || INVOICE_REQUIRED_MESSAGE);
        return;
      }
    }
    if (isCancelledOrderStatus(status) && !isCancelledOrderStatus(order.status) && !(await confirmCancelOrder(order))) return;
    const canUndo = !isUndo && OPEN_ORDER_STATUSES.includes(status) && isOpenOrder(order);
    const showStatus = (next) => setOrders((prev) => prev.map((o) => (String(o.id) === String(order.id) ? { ...o, status: next } : o)));
    setStatusBusyId(order.id);
    showStatus(status);
    try {
      const res = await ordersAPI.updateStatus(order.id, status);
      const updated = res.data || { ...order, status };
      if (viewOrder && String(viewOrder.id) === String(order.id)) {
        setViewOrder((prev) => ({ ...prev, status }));
      }
      const emailNotice = (!isUndo && emailNoticeText(updated)) || undefined;
      const undoToast = {
        description: emailNotice,
        ...(canUndo && {
          duration: 12000,
          action: { label: 'Undo', onClick: () => changeOrderStatus({ ...order, status }, order.status, { isUndo: true }) },
        }),
      };
      const toastId = toast.success(`${order.orderId || 'Order'} → ${status}`, undoToast);
      if (updated.jobNotice) toast.warning(updated.jobNotice, { duration: 12000 });
      if (isUndo) return;
      if (/cancel/i.test(String(status)) && updated.invoiceSync?.message) {
        toast.message(updated.invoiceSync.message);
      }
      const confirmingWebsite = isPendingStatus(order.status)
        && String(status) === ORDER_STATUS.RECEIVED
        && isWebsiteOrder(order);
      if (isPendingStatus(status)) {
        toast.message('Website order is Pending — Confirm to send WhatsApp');
      } else if (updated.customerPhone || order.customerPhone) {
        await notifyOrderEvent({
          event: confirmingWebsite ? 'website_confirmed' : 'status',
          order: { ...order, ...updated, status },
          openWhatsApp: true,
          sendEmail: false,
        });
        const whatsappNotice = confirmingWebsite
          ? 'Confirmation WhatsApp opened — tap Send'
          : 'Status WhatsApp opened — tap Send';
        // Added to the same message, because a second one would cover the Undo button.
        if (canUndo) {
          toast.success(`${order.orderId || 'Order'} → ${status}`, {
            ...undoToast, id: toastId, description: [emailNotice, whatsappNotice].filter(Boolean).join(' · '),
          });
        } else toast.message(whatsappNotice);
      }
    } catch (err) {
      showStatus(order.status);
      toast.error(err?.response?.data?.message || 'Could not update status');
    } finally {
      setStatusBusyId('');
    }
  };

  const approveJob = async (order, job, approved) => {
    setStatusBusyId(order.id);
    try {
      const res = await ordersAPI.approveJob(order.id, job.productId, approved);
      const { products } = res.data;
      setOrders((prev) => prev.map((o) => (String(o.id) === String(order.id) ? { ...o, products } : o)));
      setViewOrder((prev) => (prev && String(prev.id) === String(order.id) ? { ...prev, products } : prev));
      const { waiting } = jobApprovals({ products });
      toast.success(approved ? 'Job approved' : 'Approval taken back', {
        description: waiting.length ? `${waiting.length} still waiting for approval` : 'Every job of this order is approved.',
      });
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not save the approval');
    } finally {
      setStatusBusyId('');
    }
  };

  const confirmWebsiteOrder = async (order) => {
    if (!isPendingWebsiteOrder(order)) {
      toast.message('This order is already confirmed');
      return;
    }
    setStatusBusyId(order.id);
    try {
      const res = await ordersAPI.updateStatus(order.id, ORDER_STATUS.RECEIVED);
      const updated = { ...order, ...(res.data || {}), status: ORDER_STATUS.RECEIVED };
      setOrders((prev) => prev.map((o) => (String(o.id) === String(order.id) ? { ...o, ...updated } : o)));
      if (viewOrder && String(viewOrder.id) === String(order.id)) {
        setViewOrder((prev) => ({ ...prev, ...updated }));
      }
      toast.success(`${updated.orderId || 'Website order'} confirmed`, { description: emailNoticeText(updated) || undefined });
      if (updated.customerPhone || order.customerPhone) {
        await notifyOrderEvent({
          event: 'website_confirmed',
          order: updated,
          openWhatsApp: true,
          sendEmail: false,
        });
        toast.message('Confirmation WhatsApp opened — tap Send');
      } else {
        toast.message('Confirmed — add a customer phone to send WhatsApp');
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not confirm website order');
    } finally {
      setStatusBusyId('');
    }
  };

  const confirmManualDeliver = async (order) => {
    const gate = canManuallyDeliver(order, catalog);
    if (!gate.ok) {
      toast.error(gate.message || INVOICE_REQUIRED_MESSAGE);
      return;
    }
    if (gate.already) {
      toast.message('This order is already delivered');
      return;
    }
    if (!window.confirm(`Confirm delivery of ${order.orderId || order.id}? This will mark the order Delivered.`)) {
      return;
    }
    setStatusBusyId(order.id);
    try {
      const res = await ordersAPI.deliver(order.id).catch(() => ordersAPI.updateStatus(order.id, ORDER_STATUS.DELIVERED));
      const updated = res.data || { ...order, status: ORDER_STATUS.DELIVERED };
      setOrders((prev) => prev.map((o) => (String(o.id) === String(order.id) ? { ...o, ...updated, status: updated.status || ORDER_STATUS.DELIVERED } : o)));
      if (viewOrder && String(viewOrder.id) === String(order.id)) {
        setViewOrder((prev) => ({ ...prev, ...updated, status: updated.status || ORDER_STATUS.DELIVERED }));
      }
      toast.success(`${order.orderId || 'Order'} delivered and closed`, { description: emailNoticeText(updated) || undefined });
      if (updated.customerPhone || order.customerPhone) {
        await notifyOrderEvent({
          event: 'status',
          order: { ...order, ...updated, status: ORDER_STATUS.DELIVERED },
          openWhatsApp: true,
          sendEmail: false,
        });
      }
      fetchOrders();
    } catch (err) {
      toast.error(err?.response?.data?.message || INVOICE_REQUIRED_MESSAGE);
    } finally {
      setStatusBusyId('');
    }
  };

  const StatusSelect = ({ order, compact, tinted }) => (
    <Select
      value={normalizeOrderStatus(order.status) || ORDER_STATUS.RECEIVED}
      disabled={!!statusBusyId}
      onValueChange={(v) => changeOrderStatus(order, v)}
    >
      <SelectTrigger
      className={tinted
          ? `h-8 min-w-0 flex-1 rounded-lg border-transparent px-2.5 text-xs font-semibold shadow-none [&>span]:truncate ${getStatusColor(normalizeOrderStatus(order.status) || ORDER_STATUS.RECEIVED)}`
          : compact ? 'h-7 w-[132px] text-[10px] px-2 rounded-lg bg-white/70' : 'h-8 w-full text-xs rounded-lg bg-white/70'}
        aria-label={`Status of ${order.orderId || 'order'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {ORDER_STATUS_OPTIONS.map((s) => {
          const gate = canManuallyDeliver(order, catalog);
          const deliverChoice = s === ORDER_STATUS.DELIVERED;
          const blocked = deliverChoice && !gate.ok;
          const label = !blocked
            ? s
            : (gate.message === STOCK_REQUIRED_MESSAGE ? 'Delivered (purchase required)' : 'Delivered (invoice required)');
          return (
          <SelectItem
            key={s}
            value={s}
            disabled={blocked}
          >
            {label}
          </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );

  const openPayment = (order) => {
    if (isCancelledOrderStatus(order.status)) {
      toast.error('A cancelled order cannot receive payment');
      return;
    }
    if (!(orderBalanceDue(order) > 0)) {
      toast.message('This order is already fully paid');
      return;
    }
    setPaymentOrder(order);
  };

  const handleWhatsApp = async (order) => {
    try {
      const ready = normalizeOrderStatus(order.status) === ORDER_STATUS.READY;
      const full = order.customerPhone && !ready ? order : (await ordersAPI.getById(order.id)).data;
      if (!full.customerPhone) { toast.error('Customer phone not available'); return; }
      const trackUrl = trackingLinkFor(full);
      const vars = buildTemplateVars(
        full,
        company,
        { trackUrl, TrackUrl: trackUrl }
      );
      let templates = null;
      try {
        const settingsRes = await settingsAPI.get();
        templates = settingsRes.data?.notifications?.whatsappTemplates || null;
      } catch { /* use defaults */ }
      const template = resolveWhatsAppTemplate(templates, 'status', full.status);
      let msg = fillTemplate(template, vars);
      // Only append track link if template didn't already include it
      if (normalizeOrderStatus(full.status) !== ORDER_STATUS.READY && trackUrl && !String(msg || '').includes(trackUrl) && !/Track your order/i.test(msg)) {
        msg = addBeforeSignature(msg, `Track your order: ${trackUrl}`);
      }
      const result = openWhatsAppChat(full.customerPhone, msg);
      if (!result.ok) toast.error('Could not open WhatsApp');
      else toast.message('WhatsApp opened — tap Send');
    } catch (err) { console.error(err); toast.error('Failed to open WhatsApp'); }
  };

  const handleUrduBalanceRequest = async (order) => {
    try {
      const full = order.customerPhone ? order : (await ordersAPI.getById(order.id)).data;
      if (!orderIsDeliveredWithBalance(full)) {
        toast.error('Balance reminder is for delivered/completed orders with remaining amount');
        return;
      }
      if (!full.customerPhone) {
        toast.error('Customer phone required for WhatsApp');
        return;
      }
      const outstanding = orderBalanceDue(full);
      const result = openUrduBalanceWhatsApp(
        { name: full.customerName, phone: full.customerPhone, customerCode: full.customerCode },
        { outstanding, orderId: full.orderId || full.id },
      );
      if (result?.ok) toast.message('WhatsApp opened — remaining balance reminder (tap Send)');
      else toast.error('Could not open WhatsApp');
    } catch (err) {
      console.error(err);
      toast.error('Failed to open balance reminder');
    }
  };

  const sendOrderReminder = async (order, type) => {
    try {
      if ((type === 'approval' || type === 'documents') && isDesignApproved(order)) {
        toast.message('Design already approved — this reminder is locked');
        return;
      }
      if (type === 'advance' && hasAdvanceReceived(order)) {
        toast.message('Advance payment already received — reminder not needed');
        return;
      }
      const full = order.customerPhone ? order : (await ordersAPI.getById(order.id)).data;
      if (!full.customerPhone) {
        toast.error('Customer phone not available');
        return;
      }
      if (type === 'advance' && hasAdvanceReceived(full)) {
        toast.message('Advance payment already received — reminder not needed');
        return;
      }
      const oid = full.orderId || full.id || '';
      const total = orderDisplayTotal(full);
      const advance = Number(full.advancePayment || 0);
      const balance = Math.max(0, total - advance);
      const msg = orderReminderMessage(type, {
        name: full.customerName, orderNo: oid, total, balance, companyName: company?.name, jobs: jobApprovals(full).waiting,
      });
      if (!msg) {
        toast.error('Unknown reminder type');
        return;
      }
      const result = openWhatsAppChat(full.customerPhone, msg);
      if (!result.ok) toast.error('Could not open WhatsApp');
      else if (type === 'approval') toast.message('Approval reminder opened — tap Send');
      else if (type === 'documents') toast.message('Documents reminder opened — tap Send');
      else toast.message('Advance payment reminder opened — tap Send');
    } catch (err) {
      console.error(err);
      toast.error('Failed to open reminder');
    }
  };

  const copyTrackingLink = (order) => {
    const link = trackingLinkFor(order);
    if (!link) {
      toast.error('No tracking ID on this order');
      return;
    }
    navigator.clipboard.writeText(link).then(() => {
      toast.success('Customer tracking link copied (no login)');
    }).catch(() => toast.message(link));
  };

  const handlePrint = async (order) => {
    try {
      const res = await ordersAPI.getById(order.id);
      // A name or note such as "5 < 10" has to print as it was typed.
      const asTyped = (row) => Object.fromEntries(Object.entries(row || {})
        .map(([key, value]) => [key, typeof value === 'string' ? escapeHtml(value) : value]));
      const full = asTyped(res.data);
      const firm = asTyped(company);
      const productRows = (full.products || []).map(asTyped).map((p, i) => `
        <tr>
          <td>${i + 1}</td>
          <td>${p.name}${p.size ? ` <small>(${p.size})</small>` : ''}${p.material ? ` <small>· ${p.material}</small>` : ''}</td>
          <td style="text-align:right">${p.quantity}</td>
          <td style="text-align:right">${formatCurrency(p.rate)}</td>
          <td style="text-align:right">${formatCurrency((p.quantity || 0) * (p.rate || 0))}</td>
        </tr>`).join('');
      const printTitle = documentFileName({
        docType: 'Order',
        customerName: res.data.customerName,
        orderNumber: res.data.orderId,
      });
      const win = window.open('', '_blank', 'width=900,height=1100');
      if (!win) { toast.error('Popup blocked — please allow popups to print'); return; }
      win.document.write(`<!doctype html><html><head><title>${escapeHtml(printTitle)}</title>
        <style>
          @page { size: A4; margin: 12mm; }
          body { font-family: 'Poppins', system-ui, sans-serif; color: #1F2937; margin: 0; }
          .head { display:flex; justify-content:space-between; align-items:center; border-bottom:3px solid #c84208; padding-bottom:12px; margin-bottom:16px; }
          .brand { font-size: 22px; font-weight: 800; color:#c84208; }
          .tag { font-size: 11px; color:#6B7280; }
          .meta { text-align:right; font-size:12px; }
          .meta .id { font-size:18px; font-weight:700; color:#1F2937; }
          .grid { display:grid; grid-template-columns:1fr 1fr; gap:16px; margin-bottom:16px; }
          .box { border:1px solid #E5E7EB; border-radius:8px; padding:10px 12px; font-size:12px; }
          .box h4 { margin:0 0 6px; font-size:10px; text-transform:uppercase; letter-spacing:.08em; color:#c84208; }
          table { width:100%; border-collapse:collapse; margin-top:8px; font-size:12px; }
          th { background:#1F2937; color:#fff; padding:8px; text-align:left; text-transform:uppercase; font-size:10px; letter-spacing:.06em; }
          td { padding:8px; border-bottom:1px solid #E5E7EB; }
          .totals { margin-top:12px; margin-left:auto; width:280px; font-size:12px; }
          .totals div { display:flex; justify-content:space-between; padding:4px 8px; }
          .totals .grand { background:#c84208; color:white; border-radius:6px; padding:8px; font-weight:700; font-size:14px; }
          .footer { margin-top:24px; text-align:center; font-size:10px; color:#6B7280; border-top:1px solid #E5E7EB; padding-top:10px; }
          @media print { .no-print { display:none } }
        </style></head><body>
        <div class="head">
          <div>
            <div class="brand">${firm.name || 'AMZ Prints'}</div>
            <div class="tag">${firm.tagline || 'Professional Printing & Advertising'}</div>
            <div class="tag">${[firm.address, firm.phone, firm.email].filter(Boolean).join(' · ')}</div>
          </div>
          <div class="meta">
            <div>ORDER</div>
            <div class="id">${full.orderId}</div>
            <div>Date: ${formatDate(full.date)}</div>
            <div>Delivery: ${formatDate(full.deliveryDate)}</div>
          </div>
        </div>
        <div class="grid">
          <div class="box">
            <h4>Bill To</h4>
            <strong>${full.customerName || ''}</strong><br/>
            ${full.customerAddress || ''}<br/>
            ${full.customerPhone ? '📞 ' + full.customerPhone : ''}<br/>
            ${full.customerEmail ? '✉ ' + full.customerEmail : ''}
          </div>
          <div class="box">
            <h4>Order Info</h4>
            Status: <strong>${full.status}</strong><br/>
            Assigned to: ${full.assignedDesigner || '—'}<br/>
            ${full.remarks ? 'Remarks: ' + full.remarks : ''}
          </div>
        </div>
        <table>
          <thead><tr><th>#</th><th>Description</th><th style="text-align:right">Qty</th><th style="text-align:right">Rate</th><th style="text-align:right">Amount</th></tr></thead>
          <tbody>${productRows || '<tr><td colspan="5" style="text-align:center; color:#6B7280">No products listed</td></tr>'}</tbody>
        </table>
        <div class="totals">
          <div><span>Subtotal</span><span>${formatCurrency(full.totalAmount || 0)}</span></div>
          <div><span>Advance</span><span>${formatCurrency(full.advancePayment || 0)}</span></div>
          <div class="grand"><span>Balance Due</span><span>${formatCurrency(orderBalanceDue(full))}</span></div>
        </div>
        <div class="footer">Thank you for your business! · ${firm.name || 'AMZ Prints'} · ${firm.website || ''}</div>
        <script>window.onload = () => { window.print(); setTimeout(() => window.close(), 300); };</script>
      </body></html>`);
      win.document.close();
    } catch (err) { console.error(err); toast.error('Failed to print order'); }
  };

  const handlePrintOrderSlip = async (order) => {
    try {
      const res = await ordersAPI.getById(order.id);
      const full = res.data || order;
      const printed = await printOrderBookSlip(full, { company });
      if (!printed?.ok) toast.error('Print dialog blocked — allow printing for order slip');
      else toast.message('Customer order slip sent to POS printer');
    } catch (err) {
      console.error(err);
      toast.error('Failed to print customer order slip');
    }
  };

  const handleGenerateInvoice = async (order) => {
    if (isCancelledOrderStatus(order?.status)) {
      toast.error('Cancelled orders cannot be invoiced.');
      return;
    }
    if (order?.invoiceId) {
      navigate(`/invoices/${order.invoiceId}`);
      return;
    }
    try {
      const created = await ordersAPI.createInvoice(order.id);
      const data = created.data || {};
      toast.success(`Invoice ${data.invoiceNumber || data.invoiceId || ''} generated. Order is eligible for delivery — it was not marked Delivered.`);
      fetchOrders();
      if (data.invoiceId) navigate(`/invoices/${data.invoiceId}`);
    } catch (err) {
      console.error(err);
      toast.error(err?.response?.data?.message || 'Failed to generate invoice');
    }
  };

  const attachOrderToInvoice = async (order, invoice) => {
    if (!order || !invoice) return;
    if (isCancelledOrderStatus(order?.status)) {
      toast.error('Cancelled orders cannot be invoiced.');
      return;
    }
    setAddInvoiceBusy(true);
    try {
      await invoicesAPI.addOrder(invoice.id, { orderId: order.orderId || order.id });
      toast.success(`Order ${order.orderId || order.id} added to ${invoice.invoiceNumber || 'invoice'}`);
      setAddInvoicePick(null);
      fetchOrders();
      navigate(`/invoices/${invoice.id}`);
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Could not add order to invoice');
    } finally {
      setAddInvoiceBusy(false);
    }
  };

  const handleAddToCurrentInvoice = async (order) => {
    if (isCancelledOrderStatus(order?.status)) {
      toast.error('Cancelled orders cannot be invoiced.');
      return;
    }
    if (order?.invoiceId) {
      navigate(`/invoices/${order.invoiceId}`);
      return;
    }
    try {
      const res = await invoicesAPI.getAll();
      const open = openInvoicesForCustomer(res.data || [], order);
      if (!open.length) {
        toast.message('No open invoice for this customer — creating a new invoice');
        await handleGenerateInvoice(order);
        return;
      }
      if (open.length === 1) {
        await attachOrderToInvoice(order, open[0]);
        return;
      }
      setAddInvoicePick({ order, invoices: open });
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not load invoices');
    }
  };

  const orderMenu = (order, { row = false } = {}) => {
    const cancelled = isCancelledOrderStatus(order.status);
    const deliverGate = canManuallyDeliver(order, catalog);
    const showDesignReminders = needsDesignDocsReminder(order);
    return (
      <CardMenu
        name={order.orderId}
        testId={`order-menu-${order.id}`}
        groups={[
          {
            items: [
              !row && !isLockedOrder(order) && {
                label: 'Mark delivered',
                icon: Truck,
                hint: deliverGate.ok ? '' : (deliverGate.message === STOCK_REQUIRED_MESSAGE ? 'Needs stock' : 'Invoice required'),
                disabled: !!statusBusyId,
                onSelect: () => confirmManualDeliver(order),
                testId: `deliver-order-${order.id}`,
              },
              { label: 'Receive payment', icon: Wallet, iconClass: 'text-emerald-700', onSelect: () => openPayment(order), testId: `pay-order-${order.id}` },
              !row && !isLockedOrder(order) && { label: 'Edit order', icon: Edit, onSelect: () => navigate(`/orders/${order.id}/edit`), testId: `edit-order-${order.id}` },
              row && { label: 'Duplicate order', icon: Copy, onSelect: () => handleDuplicate(order.id) },
            ],
          },
          {
            items: [
              order.invoiceId && { label: 'Open invoice', icon: FileText, hint: order.invoiceNumber, onSelect: () => navigate(`/invoices/${order.invoiceId}`), testId: `invoice-order-${order.id}` },
              !order.invoiceId && !cancelled && { label: 'Create invoice', icon: FileText, onSelect: () => handleGenerateInvoice(order), testId: `invoice-order-${order.id}` },
              !order.invoiceId && !cancelled && { label: 'Add to current invoice', icon: Link, onSelect: () => handleAddToCurrentInvoice(order), testId: `add-current-invoice-${order.id}` },
            ],
          },
          {
            label: 'Print',
            icon: Printer,
            items: [
              { label: 'Order sheet', icon: Printer, hint: 'A4 page', onSelect: () => handlePrint(order), testId: `print-order-${order.id}` },
              { label: 'Customer slip', icon: Receipt, hint: 'POS printer', onSelect: () => handlePrintOrderSlip(order), testId: `order-slip-${order.id}` },
              !row && isReadyForDeliveryStatus(order.status) && { label: 'Delivery slip', icon: Truck, hint: 'With the parcel', onSelect: () => navigate(`/orders/${order.id}/delivery-slip`), testId: `delivery-slip-${order.id}` },
            ],
          },
          {
            label: 'Message customer',
            icon: WhatsAppIcon,
            items: [
              { label: 'Order status', icon: WhatsAppIcon, iconClass: 'text-green-600', hint: 'WhatsApp', onSelect: () => handleWhatsApp(order), testId: `whatsapp-order-${order.id}` },
              showDesignReminders && { label: 'Ask for approval', icon: Bell, iconClass: 'text-amber-700', hint: 'WhatsApp', onSelect: () => sendOrderReminder(order, 'approval'), testId: `reminder-approval-${order.id}` },
              showDesignReminders && { label: 'Ask for docs / data', icon: Bell, iconClass: 'text-sky-700', hint: 'WhatsApp', onSelect: () => sendOrderReminder(order, 'documents'), testId: `reminder-docs-${order.id}` },
              { label: 'Ask for advance', icon: Bell, iconClass: 'text-emerald-700', hint: hasAdvanceReceived(order) ? 'Already paid' : 'WhatsApp', disabled: hasAdvanceReceived(order), onSelect: () => sendOrderReminder(order, 'advance'), testId: `reminder-advance-${order.id}` },
              orderIsDeliveredWithBalance(order) && { label: 'Ask for balance', icon: Bell, iconClass: 'text-green-700', hint: 'WhatsApp', onSelect: () => handleUrduBalanceRequest(order), testId: `balance-urdu-${order.id}` },
              { label: 'Copy tracking link', icon: Link2, onSelect: () => copyTrackingLink(order), testId: `track-link-${order.id}` },
            ],
          },
        ]}
      />
    );
  };

  const renderCard = (order) => (
    <div
      key={order.id}
      className={`order-card-3d ${isNotStartedOrder(order) ? 'order-card-3d--priority' : ''}`}
      data-testid={`order-card-${order.id}`}
    >
      <div className="order-card-3d-inner !p-3 md:!p-2.5">
        <div className="order-card-3d-body">
          <div className="flex items-center gap-1.5">
            <h3 className="min-w-0 truncate font-display text-base font-bold text-ink">{order.orderId}</h3>
            {isWebsiteOrder(order) && (
              <Badge title="Website order" className="h-4 shrink-0 bg-sky-100 px-1.5 py-0 text-[9px] text-sky-800" data-testid={`website-badge-${order.id}`}>
                <Globe className="h-2.5 w-2.5" /><span className="order-card-wide ml-0.5">Website</span>
              </Badge>
            )}
            <div className="-mr-1.5 ml-auto shrink-0">{orderMenu(order)}</div>
          </div>
          <p className="truncate text-sm font-semibold text-ink">{order.customerName}</p>
          <p className="mt-0.5 flex justify-between gap-2 text-[11px] text-slate-500">
            <span className="order-card-wide">{formatDate(order.date)}</span>
            <span>Due {formatDate(order.deliveryDate)}</span>
          </p>
          <div className="order-glass-money !my-2 !flex flex-wrap justify-between !gap-x-1.5 !gap-y-1 !px-2 !py-1.5">
            <div>
              <p className="text-[9px] uppercase tracking-wider text-slate-500 font-bold">Total</p>
              <p className="text-xs font-bold" style={{ color: '#c84208' }}>{formatCardCurrency(orderDisplayTotal(order))}</p>
            </div>
            <div>
              <p className="text-[9px] uppercase tracking-wider text-slate-500 font-bold">Received</p>
              <p className="text-xs font-bold text-emerald-700">{formatCardCurrency(order.advancePayment || 0)}</p>
            </div>
            <div>
              <p className="text-[9px] uppercase tracking-wider text-slate-500 font-bold">Balance</p>
              <p className="text-xs font-bold text-ink">{formatCardCurrency(orderBalanceDue(order))}</p>
            </div>
          </div>
          <JobApprovalCount order={order} />
          {isPendingWebsiteOrder(order) && (
            <Button
              size="sm"
              className="mb-1.5 w-full rounded-lg bg-emerald-700 text-white hover:bg-emerald-800"
              disabled={!!statusBusyId}
              onClick={() => confirmWebsiteOrder(order)}
              data-testid={`confirm-website-${order.id}`}
            >
              <CheckCircle2 className="h-3 w-3" />Confirm order
            </Button>
          )}
          <div className="order-card-foot flex items-center gap-1.5">
            <StatusSelect order={order} tinted />
            <Button size="sm" className="shrink-0 rounded-lg" onClick={() => handleView(order.id)} data-testid={`view-order-${order.id}`}>
              <Eye className="h-3 w-3" />View
            </Button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="erp-page space-y-5" data-testid="orders-list">
      <PageHeader
        eyebrow={loading ? 'Sales' : `Sales · ${allOrders.length} Total Orders`}
        title="Orders"
        subtitle="Open orders in a column for each status · completed orders in the list below"
        actions={(
          <>
            <Button variant="outline" onClick={fetchOrders} className="rounded-xl" data-testid="search-button">
              <RefreshCw className="h-4 w-4" />Refresh
            </Button>
            <Button variant="outline" onClick={() => navigate('/orders/delivery-slips')} className="rounded-xl" data-testid="delivery-slips-button">
              <Truck className="h-4 w-4" />Delivery slips
            </Button>
            <Button onClick={() => navigate('/orders/new')} className="rounded-xl" data-testid="create-order-button">
              <Plus className="h-4 w-4" />Create Order
            </Button>
          </>
        )}
      />

      <div className="erp-filters erp-panel flex flex-wrap items-center gap-2.5 p-3.5" data-testid="orders-filter-toolbar">
        <div className="relative min-w-0 basis-full flex-1 md:basis-56">
          <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <Input placeholder="Search by order ID or customer..." value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} className="h-10 rounded-xl pl-10" data-testid="search-input" />
          <FilterToggle active={!!(filters.status || filters.payment)} />
        </div>
        <Select value={filters.status || 'all'} onValueChange={(v) => setFilters({ ...filters, status: v === 'all' ? undefined : v })}>
          <SelectTrigger className="erp-filter-more h-10 w-auto min-w-[132px] flex-1 rounded-xl md:flex-none xl:min-w-[160px]" aria-label="Filter by status" data-testid="status-filter"><SelectValue placeholder="All Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            {ORDER_STATUS_OPTIONS.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filters.payment || 'all'} onValueChange={(v) => setFilters({ ...filters, payment: v === 'all' ? undefined : v })}>
          <SelectTrigger className="erp-filter-more h-10 w-auto min-w-[132px] flex-1 rounded-xl md:flex-none xl:min-w-[160px]" aria-label="Filter by payment" data-testid="payment-filter"><SelectValue placeholder="All Payments" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Payments</SelectItem>
            <SelectItem value="pending">Pending Payment</SelectItem>
          </SelectContent>
        </Select>
        <SortBar value={sort} onChange={setSort} options={ORDER_SORT_OPTS} inline className="basis-full sm:basis-auto md:ml-0.5 md:border-l md:border-border md:pl-3" />
      </div>

      {/* In-progress orders as cards */}
      <div>
        <div className="mb-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-gray-700">In Progress ({inProgress.length})</h2>
          <p className="text-[11px] text-gray-500 mt-0.5">Pick a new status on a card to move it to the next stage.<span className="max-md:hidden"> Stages with no orders stay closed.</span></p>
        </div>
        {loading ? (
          <div className="text-center py-8 text-gray-500">Loading...</div>
        ) : inProgress.length === 0 ? (
          <Card><CardContent className="p-8 text-center text-gray-500 text-sm">No in-progress orders.</CardContent></Card>
        ) : (
          <>
            <div className="erp-stage-counts mb-3 grid grid-cols-2 gap-1.5 md:hidden" data-testid="order-status-counts">
              {columns.map(({ status, orders: list }) => (
                <StageTab key={status} stage={status} count={list.length} active={status === shownStage} onClick={() => setPhoneStage(status)} />
              ))}
            </div>
            <div className="flex gap-2 md:overflow-x-auto md:pb-3" data-testid="order-board">
              {columns.map(({ status, orders: list }) => (
                <StageColumn key={status} stage={status} count={list.length} shownOnPhone={status === shownStage}>
                  {list.map(renderCard)}
                </StageColumn>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Completed / cancelled orders as list */}
      <Collapsible open={completedOpen ?? lookingForCompleted} onOpenChange={setCompletedOpen}>
      <Card>
        <CollapsibleTrigger className="group flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-left hover:bg-gray-50 md:px-6" data-testid="completed-orders-toggle">
          <span className="text-sm font-semibold uppercase tracking-wider text-gray-700">Completed & Cancelled ({completed.length})</span>
          <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-gray-600">
            <span className="group-data-[state=open]:hidden">Show</span>
            <span className="group-data-[state=closed]:hidden">Hide</span>
            <ChevronDown className="h-4 w-4 transition-transform group-data-[state=open]:rotate-180" />
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent>
        <CardContent>
          <p className="mb-3 text-[11px] text-gray-500">Only manually delivered or cancelled jobs appear here. An invoice makes a job eligible — it does not move it here.</p>
          {completed.length === 0 ? (
            <p className="text-center py-6 text-gray-500 text-sm">No completed orders yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm max-md:block">
                <thead className="max-md:hidden">
                  <tr className="border-b bg-gray-50">
                    <th className="text-left py-2 px-3 text-xs uppercase font-semibold text-gray-600">Order</th>
                    <th className="text-left py-2 px-3 text-xs uppercase font-semibold text-gray-600">Customer</th>
                    <th className="text-left py-2 px-3 text-xs uppercase font-semibold text-gray-600 hidden md:table-cell">Date</th>
                    <th className="text-left py-2 px-3 text-xs uppercase font-semibold text-gray-600 hidden md:table-cell">Delivery</th>
                    <th className="text-right py-2 px-3 text-xs uppercase font-semibold text-gray-600">Amount</th>
                    <th className="text-left py-2 px-3 text-xs uppercase font-semibold text-gray-600">Status</th>
                    <th className="text-right py-2 px-3 text-xs uppercase font-semibold text-gray-600">Actions</th>
                  </tr>
                </thead>
                <tbody className="max-md:block">
                  {completed.map(order => (
                    <tr key={order.id} className="border-b hover:bg-orange-50/40 max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:items-center max-md:gap-y-1.5 max-md:py-2.5 max-md:[&>td]:!p-0" data-testid={`order-row-${order.id}`}>
                      <td className="py-2.5 px-3 font-semibold max-md:order-3 max-md:text-xs" style={{ color: '#1F2937' }}>{order.orderId}<span className="font-normal text-slate-500 md:hidden"> · {formatDate(order.date)}</span></td>
                      <td className="py-2.5 px-3 truncate max-w-[180px] max-md:order-1 max-md:max-w-none max-md:font-semibold">{order.customerName}</td>
                      <td className="py-2.5 px-3 text-gray-600 hidden md:table-cell">{formatDate(order.date)}</td>
                      <td className="py-2.5 px-3 text-gray-600 hidden md:table-cell">{formatDate(order.deliveryDate)}</td>
                      <td className="py-2.5 px-3 text-right font-bold max-md:order-2" style={{ color: '#c84208' }}>{formatCurrency(orderDisplayTotal(order))}</td>
                      <td className="py-2.5 px-3 max-md:order-4 max-md:text-right"><StatusSelect order={order} compact /></td>
                      <td className="py-2.5 px-3 text-right max-md:order-5 max-md:col-span-2">
                        <div className="flex items-center gap-1 justify-end">
                          <Button size="sm" variant="outline" onClick={() => handleView(order.id)}><Eye className="h-3 w-3" />View</Button>
                          {orderMenu(order, { row: true })}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
        </CollapsibleContent>
      </Card>
      </Collapsible>

      {/* View dialog */}
      <Dialog guard={false} open={viewOpen} onOpenChange={(open) => {
        setViewOpen(open);
        if (!open && routeOrderId) navigate('/orders', { replace: true });
      }}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto" data-testid="view-order-dialog">
          <DialogHeader>
            <div className="flex items-start justify-between max-md:flex-col max-md:gap-3 max-md:pr-10 max-md:text-left">
              <div>
                <DialogTitle className="text-2xl font-bold flex items-center gap-3" style={{ color: '#1F2937' }}>
                  <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ backgroundColor: '#c84208' }}>
                    <FileText className="h-5 w-5 text-white" />
                  </div>
                  Order Details
                </DialogTitle>
                <DialogDescription className="mt-2">
                  {viewOrder?.orderId}
                  {isWebsiteOrder(viewOrder) ? ' · Website' : ''}
                  {viewOrder?.trackingNumber ? ` · Track ${viewOrder.trackingNumber}` : ''}
                  {' — Complete order information'}
                </DialogDescription>
              </div>
              {viewOrder && (
                <div className="w-[160px] space-y-2">
                  <StatusSelect order={viewOrder} />
                  {isPendingWebsiteOrder(viewOrder) && (
                    <Button
                      size="sm"
                      className="w-full text-white text-xs h-8 rounded-lg"
                      style={{ backgroundColor: '#10B981' }}
                      disabled={!!statusBusyId}
                      onClick={() => confirmWebsiteOrder(viewOrder)}
                      data-testid="confirm-website-dialog"
                    >
                      <CheckCircle2 className="h-3 w-3 mr-1" />Confirm + WhatsApp
                    </Button>
                  )}
                </div>
              )}
            </div>
          </DialogHeader>

          {viewOrder && (
            <div className="space-y-4 mt-4">
              <div className="rounded-lg p-4" style={{ backgroundColor: '#FFF4EB' }}>
                <h4 className="text-sm font-semibold uppercase tracking-wider mb-3 flex items-center gap-2" style={{ color: '#c84208' }}>
                  <User className="h-4 w-4" />Customer Information
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div><p className="text-xs text-gray-500 mb-1">Name</p><p className="font-semibold" style={{ color: '#1F2937' }}>{viewOrder.customerName}</p></div>
                  <div><p className="text-xs text-gray-500 mb-1 flex items-center gap-1"><Phone className="h-3 w-3" /> Phone</p><p className="font-semibold" style={{ color: '#1F2937' }}>{viewOrder.customerPhone || 'N/A'}</p></div>
                  <div><p className="text-xs text-gray-500 mb-1 flex items-center gap-1"><Mail className="h-3 w-3" /> Email</p><p className="font-semibold" style={{ color: '#1F2937' }}>{viewOrder.customerEmail || 'N/A'}</p></div>
                  <div><p className="text-xs text-gray-500 mb-1 flex items-center gap-1"><MapPin className="h-3 w-3" /> Address</p><p className="font-semibold" style={{ color: '#1F2937' }}>{viewOrder.customerAddress || 'N/A'}</p></div>
                </div>
              </div>

              <div className="bg-gray-50 rounded-lg p-4">
                <h4 className="text-sm font-semibold uppercase tracking-wider mb-3 flex items-center gap-2 text-gray-700">
                  <Calendar className="h-4 w-4" />Order Timeline
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div><p className="text-xs text-gray-500 mb-1">Order Date</p><p className="font-semibold">{formatDate(viewOrder.date)}</p></div>
                  <div><p className="text-xs text-gray-500 mb-1">Delivery Date</p><p className="font-semibold">{formatDate(viewOrder.deliveryDate)}</p></div>
                  <div><p className="text-xs text-gray-500 mb-1">Who does the work</p><p className="font-semibold">{viewOrder.assignedDesigner || 'Not given yet'}</p></div>
                </div>
              </div>

              {(viewOrder.remarks || viewOrder.notes) && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                  <h4 className="text-sm font-semibold uppercase tracking-wider mb-2 flex items-center gap-2 text-amber-900">
                    <StickyNote className="h-4 w-4" />Order Notes / Remarks
                  </h4>
                  <p className="text-sm text-gray-800 whitespace-pre-wrap">{viewOrder.remarks || viewOrder.notes}</p>
                </div>
              )}

              {viewOrder.products?.length > 0 && (
                <div className="bg-white border border-gray-200 rounded-lg p-4">
                  <h4 className="text-sm font-semibold uppercase tracking-wider mb-3 flex items-center gap-2 text-gray-700">
                    <Package className="h-4 w-4" />Products ({viewOrder.products.length})
                  </h4>
                  <div className="space-y-3">
                    {viewOrder.products.map((product) => (
                      <div key={product.id || `${product.name}-${product.quantity}-${product.rate}`} className="flex flex-wrap items-start justify-between p-3 bg-gray-50 rounded-lg">
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold truncate" style={{ color: '#1F2937' }}>{product.name}</p>
                          <div className="flex flex-wrap gap-4 mt-1 text-xs text-gray-600">
                            {product.size && <span>Size: {product.size}</span>}
                            {product.material && <span>Material: {product.material}</span>}
                          </div>
                          {(product.notes || product.description) && (
                            <p className="mt-2 text-xs text-gray-700 bg-white border border-gray-100 rounded px-2 py-1.5 whitespace-pre-wrap">
                              <span className="font-semibold text-gray-500">Note: </span>
                              {product.notes || product.description}
                            </p>
                          )}
                        </div>
                        <div className="text-right shrink-0 ml-3">
                          <p className="text-sm text-gray-600">{product.quantity} × {formatCurrency(product.rate)}</p>
                          <p className="font-bold" style={{ color: '#c84208' }}>{formatCurrency(product.quantity * product.rate)}</p>
                          {Number(product.discount) > 0 && <p className="text-xs text-gray-600">after discount {formatCurrency(product.discount)}</p>}
                        </div>
                        {isJobLine(product) && (
                          <JobApproval
                            job={product}
                            locked={isLockedOrder(viewOrder)}
                            busy={!!statusBusyId}
                            onChange={(approved) => approveJob(viewOrder, product, approved)}
                          />
                        )}
                        {isJobLine(product) && <JobCostingSummary line={product} />}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {!viewOrder.remarks && !viewOrder.notes && !(viewOrder.products || []).some((p) => p.notes || p.description) && (
                <div className="rounded-lg border border-dashed border-gray-200 p-3 text-sm text-gray-500">
                  No order notes on this job.
                </div>
              )}

              <div className="rounded-lg p-4" style={{ background: 'linear-gradient(135deg, #c84208 0%, #cc5700 100%)' }}>
                <h4 className="text-sm font-semibold uppercase tracking-wider mb-3 text-white/90">Payment Summary</h4>
                <div className="grid grid-cols-3 gap-4">
                  <div><p className="text-xs text-white/80 mb-1">Total</p><p className="text-xl font-bold text-white">{formatCurrency(viewOrder.totalAmount || 0)}</p></div>
                  <div><p className="text-xs text-white/80 mb-1">Received</p><p className="text-xl font-bold text-white">{formatCurrency(viewOrder.advancePayment || 0)}</p></div>
                  <div><p className="text-xs text-white/80 mb-1">Balance</p><p className="text-xl font-bold text-white">{formatCurrency(orderBalanceDue(viewOrder))}</p></div>
                </div>
                {(viewOrder.paymentMethod || viewOrder.paymentStatus || viewOrder.orderSource) && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3 pt-3 border-t border-white/20 text-white/95 text-sm">
                    {viewOrder.orderSource ? <p>Source: <strong>{viewOrder.orderSource}</strong></p> : null}
                    {viewOrder.paymentMethod ? <p>Method: <strong>{viewOrder.paymentMethod}</strong></p> : null}
                    {viewOrder.paymentStatus ? <p>Status: <strong>{viewOrder.paymentStatus}</strong></p> : null}
                  </div>
                )}
              </div>
            </div>
          )}

          <DialogFooter className="mt-6 gap-2 flex-wrap">
            <Button variant="outline" onClick={() => setViewOpen(false)} data-testid="close-dialog-button">
              <X className="h-4 w-4 mr-1" />Close
            </Button>
            {viewOrder && (
              <>
                <Button variant="outline" onClick={() => copyTrackingLink(viewOrder)}>
                  <Link2 className="h-4 w-4 mr-1" />Copy Track Link
                </Button>
                <Button variant="outline" className="text-orange-700 border-orange-200" onClick={() => handlePrintOrderSlip(viewOrder)} data-testid="view-order-slip">
                  <Receipt className="h-4 w-4 mr-1" />Customer slip
                </Button>
                <Button variant="outline" onClick={() => handlePrint(viewOrder)}><Printer className="h-4 w-4 mr-1" />Print</Button>
                {isReadyForDeliveryStatus(viewOrder.status) && (
                  <Button variant="outline" onClick={() => { setViewOpen(false); navigate(`/orders/${viewOrder.id}/delivery-slip`); }}>
                    <Truck className="h-4 w-4 mr-1" />Delivery Slip
                  </Button>
                )}
                {!isLockedOrder(viewOrder) && (
                  <Button
                    className="text-white"
                    style={{ backgroundColor: canManuallyDeliver(viewOrder, catalog).ok ? '#24211e' : '#94a3b8' }}
                    onClick={() => confirmManualDeliver(viewOrder)}
                    data-testid="deliver-from-dialog-button"
                  >
                    <Truck className="h-4 w-4 mr-1" />Deliver
                  </Button>
                )}
                {needsDesignDocsReminder(viewOrder) && (
                  <>
                    <Button variant="outline" className="text-amber-800 border-amber-200" onClick={() => sendOrderReminder(viewOrder, 'approval')}>
                      <Bell className="h-4 w-4 mr-1" />Approval reminder
                    </Button>
                    <Button variant="outline" className="text-sky-800 border-sky-200" onClick={() => sendOrderReminder(viewOrder, 'documents')}>
                      <FileText className="h-4 w-4 mr-1" />Docs reminder
                    </Button>
                  </>
                )}
                <Button
                  variant="outline"
                  className={hasAdvanceReceived(viewOrder) ? 'text-gray-400 border-gray-200' : 'text-emerald-800 border-emerald-200'}
                  disabled={hasAdvanceReceived(viewOrder)}
                  onClick={() => sendOrderReminder(viewOrder, 'advance')}
                  title={hasAdvanceReceived(viewOrder) ? 'Advance already received' : 'Soft reminder for advance payment'}
                >
                  <Wallet className="h-4 w-4 mr-1" />
                  {hasAdvanceReceived(viewOrder) ? 'Advance paid' : 'Advance reminder'}
                </Button>
                {orderIsDeliveredWithBalance(viewOrder) && (
                  <Button
                    variant="outline"
                    className="text-green-800 border-green-200"
                    onClick={() => handleUrduBalanceRequest(viewOrder)}
                    title="WhatsApp — remaining balance"
                  >
                    <WhatsAppIcon className="h-4 w-4 mr-1" />Balance due (WhatsApp)
                  </Button>
                )}
                <Button variant="outline" className="text-green-700" onClick={() => handleWhatsApp(viewOrder)}><WhatsAppIcon className="h-4 w-4 mr-1" />WhatsApp</Button>
                {viewOrder.invoiceId ? (
                  <Button variant="outline" onClick={() => navigate(`/invoices/${viewOrder.invoiceId}`)}>
                    <Receipt className="h-4 w-4 mr-1" style={{ color: '#c84208' }} />{viewOrder.invoiceNumber || 'Invoice'}
                  </Button>
                ) : !isCancelledOrderStatus(viewOrder.status) ? (
                  <>
                    <Button variant="outline" onClick={() => handleGenerateInvoice(viewOrder)}>
                      <Receipt className="h-4 w-4 mr-1" style={{ color: '#c84208' }} />Create invoice
                    </Button>
                    <Button variant="outline" onClick={() => handleAddToCurrentInvoice(viewOrder)}>
                      <Link className="h-4 w-4 mr-1" />Add to current invoice
                    </Button>
                  </>
                ) : null}
                <Button variant="outline" className="text-emerald-700 border-emerald-200" onClick={() => openPayment(viewOrder)}>
                  <Wallet className="h-4 w-4 mr-1" />Receive Payment
                </Button>
                {!isLockedOrder(viewOrder) && (
                  <Button style={{ backgroundColor: '#c84208' }} className="text-white" onClick={() => { setViewOpen(false); navigate(`/orders/${viewOrder.id}/edit`); }} data-testid="edit-from-dialog-button">
                    <Edit className="h-4 w-4 mr-1" />Edit
                  </Button>
                )}
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ReceivePaymentDialog
        order={paymentOrder && { ...paymentOrder, totalAmount: orderDisplayTotal(paymentOrder), balanceAmount: orderBalanceDue(paymentOrder) }}
        onClose={() => setPaymentOrder(null)}
        onSaved={({ order }) => {
          fetchOrders();
          if (order) setViewOrder((current) => (current?.id === order.id ? { ...current, ...order } : current));
        }}
      />

      <Dialog open={!!addInvoicePick} onOpenChange={(open) => { if (!open && !addInvoiceBusy) setAddInvoicePick(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add to current invoice</DialogTitle>
            <DialogDescription>
              {addInvoicePick?.order?.orderId} · {addInvoicePick?.order?.customerName} — pick the open invoice to attach this order.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {(addInvoicePick?.invoices || []).map((inv) => (
              <button
                key={inv.id}
                type="button"
                disabled={addInvoiceBusy}
                className="w-full text-left rounded-xl border px-3 py-2 hover:border-orange-300 hover:bg-orange-50"
                onClick={() => attachOrderToInvoice(addInvoicePick.order, inv)}
              >
                <p className="font-semibold">{inv.invoiceNumber}</p>
                <p className="text-xs text-gray-500">Balance {formatCurrency(invoiceBalanceDue(inv))}</p>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default OrdersList;
