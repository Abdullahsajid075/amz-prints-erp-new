import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import CardMenu from '@/components/shared/CardMenu';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import PageHeader from '@/components/shared/PageHeader';
import { ordersAPI, productsAPI, purchasesAPI, invoicesAPI, customersAPI, vendorsAPI } from '@/services/api';
import { clearGasCache } from '@/services/gasClient';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { buildPurchaseNeeds, buildLowQuantityAlerts, LOW_QUANTITY_THRESHOLD } from '@/utils/purchaseNeeds';
import {
  buildLateOrders,
  buildCustomerBalanceReminders,
  buildPurchaseDeliveryReminders,
  loadResolvedAckKeys,
  saveResolvedAckKey,
  isAckExplicitlyResolved,
  loadAckSchedule,
  markAckReminded,
  rescheduleAck,
  filterVisibleAckRows,
  todayKey,
} from '@/utils/ackAlerts';
import { formatCurrency, formatDate } from '@/utils/helpers';
import { isOpenBookingOrder } from '@/utils/purchaseNeeds';
import { outsideServices } from '@/utils/jobCosting';
import { openUrduBalanceWhatsApp } from '@/utils/customerHelpers';
import { openWhatsAppChat, openBlankWhatsAppTab } from '@/services/notifications/whatsappChannel';
import { useBrand } from '@/context/BrandContext';
import { ClipboardCheck, ShoppingBag, Package, RefreshCw, Clock, Truck, Receipt, Bell, CalendarClock, ChevronDown, AlertTriangle, Handshake } from 'lucide-react';
import { toast } from 'sonner';

function vendorPhone(vendors, row) {
  if (row.vendorPhone) return row.vendorPhone;
  const byId = (vendors || []).find((v) => String(v.id) === String(row.vendorId));
  if (byId?.phone) return byId.phone;
  const byName = (vendors || []).find((v) => String(v.name || '').toLowerCase() === String(row.vendorName || '').toLowerCase());
  return byName?.phone || '';
}

function poDeliveryMessage(row, companyName) {
  const items = (row.items || [])
    .slice(0, 8)
    .map((it, i) => `${i + 1}. ${it.name || 'Item'} × ${it.quantity || 0}`)
    .join('\n');
  const more = (row.items || []).length > 8 ? `\n… +${(row.items || []).length - 8} more` : '';
  return (
    `Dear ${row.vendorName || 'Vendor'},\n\n`
    + `*Reminder — Delivery*\n\n`
    + `Please deliver PO *${row.poNumber}* as per schedule.`
    + (row.expectedDeliveryDate ? `\nExpected delivery: *${formatDate(row.expectedDeliveryDate)}*` : '')
    + (row.totalAmount ? `\n\nPO total: ${formatCurrency(row.totalAmount)}` : '')
    + (items ? `\n\nItems:\n${items}${more}` : '')
    + `\n\nKindly confirm delivery status.\n\nThank you.\n${companyName}`
  );
}

const Acknowledgments = () => {
  const navigate = useNavigate();
  const { company } = useBrand();
  const [purchaseRows, setPurchaseRows] = useState([]);
  const [lowQuantityRows, setLowQuantityRows] = useState([]);
  const [lateOrders, setLateOrders] = useState([]);
  const [balances, setBalances] = useState([]);
  const [poReminders, setPoReminders] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [outsideRows, setOutsideRows] = useState([]);
  const [resolvedMap, setResolvedMap] = useState(() => loadResolvedAckKeys());
  const [schedule, setSchedule] = useState(() => loadAckSchedule());
  const [loading, setLoading] = useState(true);
  const [rescheduleRow, setRescheduleRow] = useState(null);
  const [rescheduleDate, setRescheduleDate] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      clearGasCache();
      const [ordRes, prodRes, poRes, invRes, custRes, vendRes] = await Promise.all([
        ordersAPI.getAll(),
        productsAPI.getForPicker(),
        purchasesAPI.getAll().catch(() => ({ data: [] })),
        invoicesAPI.getAll().catch(() => ({ data: [] })),
        customersAPI.getAll().catch(() => ({ data: [] })),
        vendorsAPI.getAll().catch(() => ({ data: [] })),
      ]);
      const orders = Array.isArray(ordRes.data) ? ordRes.data : [];
      const products = Array.isArray(prodRes.data) ? prodRes.data : [];
      const purchases = Array.isArray(poRes.data) ? poRes.data : [];
      const invoices = Array.isArray(invRes.data) ? invRes.data : [];
      const customers = Array.isArray(custRes.data) ? custRes.data : [];
      setVendors(Array.isArray(vendRes.data) ? vendRes.data : []);
      setPurchaseRows(buildPurchaseNeeds({ orders, products, purchases }));
      setOutsideRows(outsideServices(orders, isOpenBookingOrder).map((row) => {
        const vendorBill = purchases.find((p) => p.id === `jobbill_${row.id}_${row.vendorId}`);
        return { ...row, due: vendorBill ? Math.max(0, Number(vendorBill.totalAmount) - Number(vendorBill.paidAmount)) : 0, billed: Boolean(vendorBill) };
      }));
      setLowQuantityRows(buildLowQuantityAlerts({ products }));
      setLateOrders(buildLateOrders(orders));
      setBalances(buildCustomerBalanceReminders({ invoices, customers }));
      setPoReminders(buildPurchaseDeliveryReminders(purchases));
      setResolvedMap(loadResolvedAckKeys());
      setSchedule(loadAckSchedule());
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not load acknowledgments');
      setPurchaseRows([]);
      setLowQuantityRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const visiblePurchases = useMemo(
    () => purchaseRows.filter((row) => !isAckExplicitlyResolved(row, resolvedMap)),
    [purchaseRows, resolvedMap],
  );
  const visibleBalances = useMemo(() => filterVisibleAckRows(balances, schedule), [balances, schedule]);
  const visiblePos = useMemo(() => filterVisibleAckRows(poReminders, schedule), [poReminders, schedule]);

  const resolvePurchase = (row) => {
    saveResolvedAckKey(row.key, { required: row.required, remaining: row.remaining });
    setResolvedMap(loadResolvedAckKeys());
    toast.message('Requirement marked resolved. It will return if the shortage changes.');
  };

  const sendBalanceReminder = (row) => {
    const customer = row.customer || {
      name: row.customerName,
      phone: row.customerPhone,
      customerCode: row.customerCode,
      id: row.customerId,
    };
    if (!customer.phone) {
      toast.error('Customer phone required for WhatsApp');
      return;
    }
    const pending = openBlankWhatsAppTab();
    const result = openUrduBalanceWhatsApp(customer, { outstanding: row.outstanding, pendingWindow: pending });
    if (!result?.ok) {
      toast.error('Could not open WhatsApp — check customer phone / allow popups');
      return;
    }
    setSchedule(markAckReminded(row.key));
    toast.success('Payment reminder opened — tap Send. This acknowledgment is hidden until you reschedule it.');
  };

  const sendPoReminder = (row) => {
    const phone = vendorPhone(vendors, row);
    if (!phone) {
      toast.error('Vendor WhatsApp phone missing — add phone in Vendors');
      return;
    }
    const pending = openBlankWhatsAppTab();
    const result = openWhatsAppChat(phone, poDeliveryMessage(row, company?.name || 'Amazon Printing Services'), { pendingWindow: pending });
    if (!result?.ok) {
      toast.error('Could not open WhatsApp');
      return;
    }
    setSchedule(markAckReminded(row.key));
    toast.success('PO delivery reminder opened — tap Send. This acknowledgment is hidden until you reschedule it.');
  };

  const openReschedule = (row) => {
    setRescheduleRow(row);
    setRescheduleDate(todayKey());
  };

  const saveReschedule = () => {
    if (!rescheduleRow || !rescheduleDate) {
      toast.error('Pick a date');
      return;
    }
    setSchedule(rescheduleAck(rescheduleRow.key, rescheduleDate));
    toast.success(`Reminder will appear again on ${formatDate(rescheduleDate)}`);
    setRescheduleRow(null);
  };

  return (
    <div className="erp-page space-y-4" data-testid="acknowledgments-page">
      <PageHeader
        eyebrow="Operations"
        title="Acknowledgments"
        subtitle="Open purchase needs, low quantity (under 3), late jobs, customer payment reminders, and vendor delivery reminders. Delivered orders are not listed here."
        testId="acknowledgments-header"
        actions={(
          <Button variant="outline" onClick={load}>
            <RefreshCw className="h-4 w-4 mr-1" />Refresh
          </Button>
        )}
      />

      {loading ? (
        <p className="p-8 text-center text-slate-500">Loading…</p>
      ) : (
        <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5" data-testid="acknowledgment-columns">
          <section className="min-w-0 space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-2" data-testid="ack-purchase-needs">
            <h2 className="flex items-center justify-between gap-2 rounded-lg bg-amber-100 px-3 py-2 text-xs font-bold text-amber-900"><span>Purchase requirements</span><Badge variant="secondary">{visiblePurchases.length}</Badge></h2>
            {!visiblePurchases.length ? (
              <div className="erp-panel p-8 text-center text-slate-500">
                <ClipboardCheck className="h-10 w-10 mx-auto mb-2 opacity-40" />
                <p>No open purchase acknowledgments. Partial coverage stays listed until the remaining quantity is zero.</p>
              </div>
            ) : visiblePurchases.map((row) => (
              <article key={row.key} className="erp-panel min-w-0 p-3" data-testid="ack-need-row">
                <div className="flex flex-wrap items-start gap-2">
                  <div className="h-8 w-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                    <Package className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1 basis-[calc(100%_-_2.5rem)]">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="break-words text-sm font-semibold text-ink">{row.name}</h3>
                      <Badge className={row.status === 'Partially covered'
                        ? 'bg-sky-100 text-sky-800 border-sky-200'
                        : 'bg-amber-100 text-amber-800 border-amber-200'}
                      >
                        {row.status}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-x-2 gap-y-1 mt-2 text-xs">
                      <p>Required <strong>{row.required}</strong></p>
                      <p>Ordered <strong>{row.ordered}</strong></p>
                      <p>On-hand <strong>{Number(row.stock.toFixed(2))}</strong></p>
                      <p>Remaining <strong className="text-amber-800">{row.remaining}</strong></p>
                    </div>
                    {row.sheets > 0 && <p className="mt-1 text-xs font-semibold text-amber-800">{row.sheets} sheets short for custom jobs. Numbers above are packs.</p>}
                    <p className="text-xs text-slate-500 mt-1">
                      Booked on {row.orders.map((o) => o.orderId).join(', ')}
                      {row.orders[0]?.customerName ? ` · ${row.orders[0].customerName}` : ''}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    className="text-white"
                    style={{ backgroundColor: '#c84208' }}
                    onClick={() => navigate('/purchases?' + new URLSearchParams({ product: row.productId || row.name, qty: row.remaining, variation: row.variationId || '' }))}
                  >
                    <ShoppingBag className="h-4 w-4 mr-1" />Create vendor PO
                  </Button>
                  <CardMenu
                    name={row.name}
                    groups={[{ items: [{ label: 'Mark resolved', icon: ClipboardCheck, hint: 'Hides this card', onSelect: () => resolvePurchase(row) }] }]}
                  />
                </div>
              </article>
            ))}
          </section>

          <Collapsible defaultOpen className="min-w-0 space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-2" data-testid="ack-low-quantity">
            <CollapsibleTrigger
              className="group w-full rounded-lg bg-rose-100 px-3 py-2 flex items-center gap-2 text-left hover:bg-rose-50"
              data-testid="ack-low-quantity-toggle"
            >
              <div className="h-8 w-8 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1 basis-[calc(100%_-_2.5rem)]">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700">Low quantity</h2>
                <p className="text-xs text-slate-500">
                  On-hand less than {LOW_QUANTITY_THRESHOLD}
                  {lowQuantityRows.length ? ` · ${lowQuantityRows.length} item${lowQuantityRows.length === 1 ? '' : 's'}` : ''}
                </p>
              </div>
              {lowQuantityRows.length > 0 && (
                <Badge className="bg-rose-100 text-rose-800 border-rose-200">{lowQuantityRows.length}</Badge>
              )}
              <ChevronDown className="h-4 w-4 text-slate-500 shrink-0 transition-transform group-data-[state=open]:rotate-180" />
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-2">
              {!lowQuantityRows.length ? (
                <p className="erp-panel p-4 text-sm text-slate-500">No tracked items below quantity {LOW_QUANTITY_THRESHOLD}.</p>
              ) : lowQuantityRows.map((row) => (
                <article key={row.key} className="erp-panel min-w-0 p-3" data-testid="ack-low-qty-row">
                  <div className="flex flex-wrap items-start gap-2">
                    <div className="h-8 w-8 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                      <Package className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1 basis-[calc(100%_-_2.5rem)]">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="break-words text-sm font-semibold text-ink">{row.name}</h3>
                        <Badge className="bg-rose-100 text-rose-800 border-rose-200">Low quantity</Badge>
                      </div>
                      <div className="grid grid-cols-2 gap-x-2 gap-y-1 mt-2 text-xs">
                        <p>On-hand <strong className="text-rose-700">{Number(row.stock.toFixed(2))}</strong></p>
                        <p>Alert below <strong>{row.threshold}</strong></p>
                        {row.sku ? <p>SKU <strong>{row.sku}</strong></p> : null}
                      </div>
                    </div>
                    <Button
                      size="sm"
                    className="text-white"
                      style={{ backgroundColor: '#c84208' }}
                      onClick={() => navigate('/purchases?' + new URLSearchParams({ product: row.productId || row.name, qty: row.restockQty, variation: row.variationId || '' }))}
                    >
                      <ShoppingBag className="h-4 w-4 mr-1" />Create vendor PO
                    </Button>
                  </div>
                </article>
              ))}
            </CollapsibleContent>
          </Collapsible>

          <section className="min-w-0 space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-2" data-testid="ack-outside-services">
            <h2 className="flex items-center justify-between gap-2 rounded-lg bg-violet-100 px-3 py-2 text-xs font-bold text-violet-900"><span>Services from vendors</span><Badge variant="secondary">{outsideRows.length}</Badge></h2>
            {!outsideRows.length ? (
              <p className="erp-panel p-4 text-sm text-slate-500">No open order has a service done by an outside vendor.</p>
            ) : outsideRows.map((row) => (
              <article key={row.key} className="erp-panel min-w-0 p-3 flex flex-wrap items-start gap-2">
                <Handshake className="h-5 w-5 text-violet-700 mt-0.5" />
                <div className="min-w-0 flex-1 basis-[calc(100%_-_2.5rem)]">
                  <p className="break-words text-sm font-semibold">{row.service} · {row.vendorName}</p>
                  <p className="text-xs leading-relaxed text-slate-600">
                    {row.orderId} · {row.jobName}{row.customerName ? ` · ${row.customerName}` : ''}{row.deliveryDate ? ` · due ${formatDate(row.deliveryDate)}` : ''}
                  </p>
                  <p className="text-xs text-slate-600">
                    Charges <strong>{formatCurrency(row.vendorTotal)}</strong>
                    {row.billed && (row.due > 0
                      ? <span className="font-semibold text-rose-700"> · {formatCurrency(row.due)} to pay on this order</span>
                      : <span className="font-semibold text-emerald-700"> · paid</span>)}
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => navigate(row.due > 0 ? '/vendors' : '/orders')}>{row.due > 0 ? 'Open vendors' : 'Open orders'}</Button>
              </article>
            ))}
          </section>

          <section className="min-w-0 space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-2" data-testid="ack-late-orders">
            <h2 className="flex items-center justify-between gap-2 rounded-lg bg-rose-100 px-3 py-2 text-xs font-bold text-rose-900"><span>Late orders</span><Badge variant="secondary">{lateOrders.length}</Badge></h2>
            {!lateOrders.length ? (
              <p className="erp-panel p-4 text-sm text-slate-500">No overdue open orders.</p>
            ) : lateOrders.map((row) => (
              <article key={row.key} className="erp-panel min-w-0 p-3 flex flex-wrap items-start gap-2">
                <Clock className="h-5 w-5 text-rose-600 mt-0.5" />
                <div className="min-w-0 flex-1 basis-[calc(100%_-_2.5rem)]">
                  <p className="break-words text-sm font-semibold">{row.orderId} · {row.customerName || 'Customer'}</p>
                  <p className="text-xs leading-relaxed text-slate-600">
                    Expected {formatDate(row.dueDate)} · {row.overdueDays} day{row.overdueDays === 1 ? '' : 's'} overdue · {row.status}
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => navigate('/orders')}>Open orders</Button>
              </article>
            ))}
          </section>

          <section className="min-w-0 space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-2" data-testid="ack-customer-balances">
            <h2 className="flex items-center justify-between gap-2 rounded-lg bg-sky-100 px-3 py-2 text-xs font-bold text-sky-900"><span>Payment reminders</span><Badge variant="secondary">{visibleBalances.length}</Badge></h2>
            {!visibleBalances.length ? (
              <p className="erp-panel p-4 text-sm text-slate-500">No overdue customer balances right now.</p>
            ) : visibleBalances.map((row) => (
              <article key={row.key} className="erp-panel min-w-0 p-3 flex flex-wrap items-start gap-2" data-testid="ack-balance-row">
                <Receipt className="h-5 w-5 text-sky-700 mt-0.5" />
                <div className="min-w-0 flex-1 basis-[calc(100%_-_2.5rem)]">
                  <p className="break-words text-sm font-semibold">{row.customerName}</p>
                  <p className="text-xs leading-relaxed text-slate-600">
                    Overall balance {formatCurrency(row.outstanding)}
                    {row.dueDate ? ` · oldest due ${formatDate(row.dueDate)}` : ''}
                    {row.overdueDays ? ` · ${row.overdueDays} day${row.overdueDays === 1 ? '' : 's'} overdue` : ''}
                    {row.invoiceCount ? ` · ${row.invoiceCount} open invoice${row.invoiceCount === 1 ? '' : 's'}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    className="text-white"
                    style={{ backgroundColor: '#25D366' }}
                    onClick={() => sendBalanceReminder(row)}
                    data-testid={`ack-balance-reminder-${row.customerId || row.key}`}
                  >
                    <Bell className="h-4 w-4 mr-1" />Reminder
                  </Button>
                  <CardMenu
                    name={row.customerName || row.poNumber}
                    groups={[{ items: [{ label: 'Reschedule', icon: CalendarClock, hint: 'Pick a date', onSelect: () => openReschedule(row) }] }]}
                  />
                </div>
              </article>
            ))}
          </section>

          <section className="min-w-0 space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-2" data-testid="ack-po-delivery">
            <h2 className="flex items-center justify-between gap-2 rounded-lg bg-orange-100 px-3 py-2 text-xs font-bold text-orange-900"><span>Purchase order reminders</span><Badge variant="secondary">{visiblePos.length}</Badge></h2>
            <p className="text-xs text-slate-500">Shown from 2 days before the expected delivery date until the PO is received.</p>
            {!visiblePos.length ? (
              <p className="erp-panel p-4 text-sm text-slate-500">No purchase orders due in the next 2 days.</p>
            ) : visiblePos.map((row) => (
              <article key={row.key} className="erp-panel min-w-0 p-3 flex flex-wrap items-start gap-2" data-testid="ack-po-row">
                <Truck className="h-5 w-5 text-amber-700 mt-0.5" />
                <div className="min-w-0 flex-1 basis-[calc(100%_-_2.5rem)]">
                  <p className="break-words text-sm font-semibold">{row.poNumber} · {row.vendorName}</p>
                  <p className="text-xs leading-relaxed text-slate-600">
                    Expected {formatDate(row.expectedDeliveryDate)}
                    {row.daysUntil > 0 ? ` · in ${row.daysUntil} day${row.daysUntil === 1 ? '' : 's'}` : row.daysUntil === 0 ? ' · due today' : ` · ${Math.abs(row.daysUntil)} day${Math.abs(row.daysUntil) === 1 ? '' : 's'} overdue`}
                    {row.totalAmount ? ` · ${formatCurrency(row.totalAmount)}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    className="text-white"
                    style={{ backgroundColor: '#25D366' }}
                    onClick={() => sendPoReminder(row)}
                    data-testid={`ack-po-reminder-${row.id || row.poNumber}`}
                  >
                    <Bell className="h-4 w-4 mr-1" />Reminder
                  </Button>
                  <CardMenu
                    name={row.customerName || row.poNumber}
                    groups={[{ items: [{ label: 'Reschedule', icon: CalendarClock, hint: 'Pick a date', onSelect: () => openReschedule(row) }] }]}
                  />
                </div>
              </article>
            ))}
          </section>
        </div>
      )}

      <Dialog open={!!rescheduleRow} onOpenChange={(open) => { if (!open) setRescheduleRow(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Reschedule reminder</DialogTitle>
            <DialogDescription>
              This acknowledgment will hide and appear again on the date you choose.
            </DialogDescription>
          </DialogHeader>
          <div>
            <Input type="date" value={rescheduleDate} onChange={(e) => setRescheduleDate(e.target.value)} />
          </div>
          <DialogFooter>
            <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
            <Button className="text-white" style={{ backgroundColor: '#c84208' }} onClick={saveReschedule}>Save date</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Acknowledgments;
