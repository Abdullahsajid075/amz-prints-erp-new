import AppLoader from '@/components/shared/AppLoader';
import { getLiveSnapshot, saveLiveSnapshot, useLiveRefresh } from '@/hooks/useLiveRefresh';
import { tokenStorage } from '@/services/tokenStorage';
import React, { useState, useCallback, useMemo, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import CardMenu from '@/components/shared/CardMenu';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { useBrand } from '@/context/BrandContext';
import { useAuth } from '@/context/AuthContext';
import { isAdminUser } from '@/utils/customerHelpers';
import { invoicesAPI } from '@/services/api';
import { notifyOrderEvent, openBlankWhatsAppTab } from '@/services/notifications';
import { lookupCustomerPhone, firstPhone } from '@/utils/notifyPhone';
import ReceivePaymentDialog from '@/components/shared/ReceivePaymentDialog';
import { formatCardCurrency, formatCurrency, formatDate, invoiceOrderIds, invoiceBalanceDue, invoicePendingScore, isCancelledInvoice } from '@/utils/helpers';
import { sortBy, pinFirst } from '@/utils/sortBy';
import FilterToggle from '@/components/shared/FilterToggle';
import SortBar from '@/components/shared/SortBar';
import { Plus, Search, Eye, Edit, FileText, Copy as CopyIcon, Wallet, Combine, Bell, Printer, Trash2, Ban } from 'lucide-react';
import { WhatsAppIcon } from '@/components/shared/WhatsAppIcon';
import ReceivablesDialog from '@/components/shared/ReceivablesDialog';
import { toast } from 'sonner';

const INVOICE_SORT_OPTS = [
  { value: 'date', label: 'Date' },
  { value: 'invoiceNumber', label: 'Invoice #' },
  { value: 'customerName', label: 'Customer' },
  { value: 'totalAmount', label: 'Amount' },
  { value: 'status', label: 'Status' },
];

const invoiceBalance = invoiceBalanceDue;

const Invoices = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const paymentTarget = searchParams.get('recordPayment');
  const { company } = useBrand();
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [adminPassword, setAdminPassword] = useState('');
  const [deletingInvoice, setDeletingInvoice] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [invoices, setInvoices] = useState(() => getLiveSnapshot('invoices')?.value || []);
  const [loading, setLoading] = useState(() => !getLiveSnapshot('invoices'));
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ field: 'date', dir: 'desc' });
  const [paymentInvoice, setPaymentInvoice] = useState(null);
  const [receivablesOpen, setReceivablesOpen] = useState(false);
  const [combineIds, setCombineIds] = useState([]);
  const [combineBusy, setCombineBusy] = useState(false);

  const loadInvoices = useCallback(async (background) => {
    const token = tokenStorage.getToken();
    if (!background) setLoading(true);
    try {
      const response = await invoicesAPI.getAll();
      const list = Array.isArray(response.data) ? response.data : [];
      saveLiveSnapshot('invoices', list, token);
      setInvoices(list);
      return true;
    } catch (error) {
      console.error('Error fetching invoices:', error);
      if (!background) toast.error(error?.response?.data?.message || 'Failed to load invoices');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchInvoices = useLiveRefresh('accounting', loadInvoices, 7000, 'invoices');

  async function deleteInvoice(event) {
    event.preventDefault();
    if (!deleteTarget || !adminPassword.trim() || deletingInvoice) return;
    setDeletingInvoice(true);
    setDeleteError('');
    try {
      const { data } = await invoicesAPI.deleteChecked(deleteTarget.id, adminPassword);
      if (!data?.success) throw new Error('Server did not confirm deletion.');
      setInvoices((current) => current.filter((invoice) => invoice.id !== deleteTarget.id));
      setCombineIds((current) => current.filter((id) => id !== deleteTarget.id));
      setDeleteTarget(null);
      toast.success('Invoice deleted');
      fetchInvoices();
    } catch (error) {
      setDeleteError(error?.response?.data?.message || error.message || 'Could not delete invoice');
    } finally {
      setAdminPassword('');
      setDeletingInvoice(false);
    }
  }

  async function cancelInvoice(invoice) {
    if (!window.confirm(`Cancel invoice ${invoice.invoiceNumber}? Its items go back in stock, and what the customer paid becomes their credit.`)) return;
    try {
      const { data } = await invoicesAPI.cancel(invoice.id);
      toast.success(data?.message || 'Invoice cancelled', { duration: 10000 });
      fetchInvoices();
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Could not cancel the invoice', { duration: 10000 });
    }
  }

  const invoiceMenu = (invoice, { row = false } = {}) => {
    const due = invoiceBalance(invoice) > 0;
    return (
      <CardMenu
        name={invoice.invoiceNumber}
        testId={`invoice-menu-${invoice.id}`}
        groups={[
          {
            items: [
              !row && { label: 'Edit invoice', icon: Edit, onSelect: () => navigate(`/invoices/${invoice.id}/edit`), testId: `edit-invoice-${invoice.id}` },
              due && { label: 'Receive payment', icon: Wallet, iconClass: 'text-emerald-700', onSelect: () => setPaymentInvoice(invoice), testId: `pay-invoice-${invoice.id}` },
              { label: 'Print invoice', icon: Printer, hint: 'A4 or PDF', onSelect: () => navigate(`/invoices/${invoice.id}`, { state: { print: true } }), testId: `print-invoice-${invoice.id}` },
            ],
          },
          {
            label: 'Message customer',
            icon: WhatsAppIcon,
            items: [
              { label: 'Send invoice', icon: WhatsAppIcon, iconClass: 'text-green-600', hint: 'WhatsApp', onSelect: () => shareOnWhatsApp(invoice), testId: `whatsapp-invoice-${invoice.id}` },
              due && { label: 'Ask for payment', icon: Bell, iconClass: 'text-amber-700', hint: 'WhatsApp', onSelect: () => sendPaymentReminder(invoice), testId: `remind-invoice-${invoice.id}` },
              { label: 'Copy invoice link', icon: CopyIcon, onSelect: () => copyShareLink(invoice), testId: `share-invoice-${invoice.id}` },
            ],
          },
          {
            items: [
              isAdmin && !isCancelledInvoice(invoice) && !invoiceOrderIds(invoice).length
                && { label: 'Cancel invoice', icon: Ban, danger: true, hint: 'Stock back', onSelect: () => cancelInvoice(invoice), testId: `cancel-invoice-${invoice.id}` },
              { label: 'Delete invoice', icon: Trash2, danger: true, hint: 'Admin password', onSelect: () => { setDeleteError(''); setAdminPassword(''); setDeleteTarget(invoice); } },
            ],
          },
        ]}
      />
    );
  };

  const filtered = (Array.isArray(invoices) ? invoices : []).filter(inv =>
    !search ||
    inv.invoiceNumber?.toLowerCase().includes(search.toLowerCase()) ||
    inv.customerName?.toLowerCase().includes(search.toLowerCase()) ||
    invoiceOrderIds(inv).some((id) => id.toLowerCase().includes(search.toLowerCase()))
  );

  const sorted = useMemo(() => pinFirst(sortBy(filtered, sort, {
    date: (inv) => inv.date || '',
    invoiceNumber: (inv) => inv.invoiceNumber || '',
    customerName: (inv) => inv.customerName || '',
    totalAmount: (inv) => Number(inv.totalAmount ?? inv.total ?? 0) || 0,
    total: (inv) => Number(inv.totalAmount ?? inv.total ?? 0) || 0,
    status: (inv) => inv.status || '',
  }), invoicePendingScore), [filtered, sort]);

  const { activeInvoices, settledInvoices } = useMemo(() => ({
    activeInvoices: sorted.filter((inv) => invoiceBalance(inv) > 0.009 || invoicePendingScore(inv)),
    settledInvoices: sorted.filter((inv) => !(invoiceBalance(inv) > 0.009 || invoicePendingScore(inv))),
  }), [sorted]);

  const copyShareLink = (invoice) => {
    if (!invoice.shareToken) {
      toast.error('Share link not ready yet');
      return;
    }
    const link = `${window.location.origin}/invoice/${invoice.shareToken}`;
    navigator.clipboard.writeText(link);
    toast.success('Shareable link copied to clipboard!');
  };

  const shareOnWhatsApp = async (invoice) => {
    const pendingWindow = openBlankWhatsAppTab();
    const bal = invoiceBalance(invoice);
    try {
      const phone = await lookupCustomerPhone({
        phone: firstPhone(invoice.customerPhone, invoice.phone),
        customerId: invoice.customerId,
        customerName: invoice.customerName,
      });
      if (!phone) {
        if (pendingWindow && !pendingWindow.closed) {
          try { pendingWindow.close(); } catch { /* ignore */ }
        }
        toast.error('Customer phone missing — WhatsApp not sent');
        return;
      }
      const result = await notifyOrderEvent({
        event: 'invoice_generated',
        order: {
          customerName: invoice.customerName,
          customerPhone: phone,
          orderId: invoice.orderId,
          totalAmount: invoice.totalAmount,
          balanceAmount: bal,
        },
        invoice: {
          ...invoice,
          customerPhone: phone,
          balanceAmount: bal,
          paidAmount: invoice.paidAmount || 0,
        },
        openWhatsApp: true,
        forceWhatsApp: true,
        sendEmail: false,
        pendingWindow,
      });
      if (result?.whatsappOpened) toast.message('WhatsApp opened — tap Send for invoice + pending payment');
      else toast.error('WhatsApp did not open — allow popups and check the phone number');
    } catch (err) {
      console.error(err);
      toast.error('Failed to open WhatsApp');
    }
  };

  const sendPaymentReminder = async (invoice) => {
    const bal = invoiceBalance(invoice);
    if (!(bal > 0)) {
      toast.error('No pending balance on this invoice');
      return;
    }
    const pendingWindow = openBlankWhatsAppTab();
    try {
      const phone = await lookupCustomerPhone({
        phone: firstPhone(invoice.customerPhone, invoice.phone),
        customerId: invoice.customerId,
        customerName: invoice.customerName,
      });
      if (!phone) {
        if (pendingWindow && !pendingWindow.closed) {
          try { pendingWindow.close(); } catch { /* ignore */ }
        }
        toast.error('Customer phone missing');
        return;
      }
      const result = await notifyOrderEvent({
        event: 'payment_reminder',
        order: {
          customerName: invoice.customerName,
          customerPhone: phone,
          orderId: invoice.orderId,
          totalAmount: invoice.totalAmount,
          balanceAmount: bal,
        },
        invoice: {
          ...invoice,
          customerPhone: phone,
          balanceAmount: bal,
          paidAmount: invoice.paidAmount || 0,
        },
        openWhatsApp: true,
        forceWhatsApp: true,
        sendEmail: false,
        pendingWindow,
      });
      if (result?.whatsappOpened) toast.success('Payment reminder WhatsApp opened — tap Send');
      else toast.error('WhatsApp did not open — allow popups and check the phone number');
    } catch (err) {
      console.error(err);
      toast.error('Failed to send reminder');
    }
  };

  useEffect(() => {
    if (!paymentTarget) return undefined;
    let active = true;

    invoicesAPI.getById(paymentTarget).then(({ data }) => {
      if (!active) return;
      if (!data?.id || invoiceBalance(data) <= 0 || /cancel|void/i.test(String(data.status || ''))) {
        toast.error('This invoice has no payable balance.');
        return;
      }
      setPaymentInvoice(data);
    }).catch(() => {
      if (active) toast.error('Could not open invoice payment.');
    }).finally(() => {
      if (!active) return;
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        next.delete('recordPayment');
        return next;
      }, { replace: true });
    });
    return () => { active = false; };
  }, [paymentTarget, setSearchParams]);

  const getStatusBadge = (status) => {
    const map = {
      'Paid': 'bg-green-100 text-green-800',
      'Partial': 'bg-yellow-100 text-yellow-800',
      'Unpaid': 'bg-red-100 text-red-800',
      'Overdue': 'bg-red-200 text-red-900'
    };
    return map[status] || 'bg-gray-100 text-gray-700';
  };

  const stats = {
    total: invoices.length,
    paid: invoices.filter(i => i.status === 'Paid').length,
    unpaid: invoices.filter(i => i.status === 'Unpaid' || i.status === 'Partial').length,
    totalAmount: invoices.reduce((s, i) => s + (isCancelledInvoice(i) ? 0 : i.totalAmount || 0), 0),
    receivable: invoices.reduce((s, i) => s + invoiceBalance(i), 0)
  };

  return (
    <div className="space-y-6" data-testid="invoices-page">
      <div className="erp-page-banner flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold" style={{ color: '#24211e' }}>Invoices</h1>
          <p className="text-gray-600 mt-1">Create, manage & share professional invoices</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={combineBusy || combineIds.length < 2}
            onClick={async () => {
              const picked = invoices.filter((inv) => combineIds.includes(inv.id));
              const sameId = picked.every((inv) => String(inv.customerId || '') && String(inv.customerId) === String(picked[0].customerId));
              const phone = String(picked[0]?.customerPhone || '').replace(/\D/g, '').slice(-10);
              const samePhone = !!(phone && picked.every((inv) => String(inv.customerPhone || '').replace(/\D/g, '').slice(-10) === phone));
              if (!sameId && !samePhone) {
                toast.error('Combine only open invoices of the same customer');
                return;
              }
              if (!window.confirm(`Combine ${picked.length} invoices into one for ${picked[0].customerName}?`)) return;
              setCombineBusy(true);
              try {
                const res = await invoicesAPI.combine({ invoiceIds: combineIds });
                toast.success(`Combined into ${res.data?.invoiceNumber || 'one invoice'}`);
                setCombineIds([]);
                fetchInvoices();
                if (res.data?.id) navigate(`/invoices/${res.data.id}`);
              } catch (err) {
                toast.error(err?.response?.data?.message || err?.message || 'Could not combine invoices');
              } finally {
                setCombineBusy(false);
              }
            }}
            data-testid="combine-invoices-button"
          >
            <Combine className="h-4 w-4 mr-2" />
            {combineBusy ? 'Combining…' : `Combine invoices${combineIds.length ? ` (${combineIds.length})` : ''}`}
          </Button>
          <Button
            onClick={() => navigate('/invoices/new')}
            style={{ backgroundColor: '#c84208' }}
            className="text-white"
            data-testid="create-invoice-button"
          >
            <Plus className="h-4 w-4 mr-2" />
            Create Invoice
          </Button>
        </div>
      </div>

      <div className="erp-stats grid grid-cols-2 md:grid-cols-5 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-gray-500 uppercase font-medium mb-1">Total</p>
            <p className="text-2xl font-bold" style={{ color: '#24211e' }}>{stats.total}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-gray-500 uppercase font-medium mb-1">Paid</p>
            <p className="text-2xl font-bold text-green-600">{stats.paid}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-gray-500 uppercase font-medium mb-1">Pending</p>
            <p className="text-2xl font-bold text-red-600">{stats.unpaid}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-gray-500 uppercase font-medium mb-1">Total Value</p>
            <p className="text-xl font-bold" style={{ color: '#c84208' }}>{formatCurrency(stats.totalAmount)}</p>
          </CardContent>
        </Card>
        <Card className="cursor-pointer hover:border-orange-200" onClick={() => setReceivablesOpen(true)}>
          <CardContent className="p-4">
            <p className="text-xs text-gray-500 uppercase font-medium mb-1">Receivable</p>
            <p className="text-xl font-bold text-orange-700">{formatCurrency(stats.receivable)}</p>
            <p className="text-[10px] text-gray-400 mt-1">Click for unpaid list</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="p-4">
          <div className="erp-filters flex flex-col sm:flex-row gap-3 items-end">
            <div className="relative flex-1 w-full">
              <Search className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
              <Input
                placeholder="Search by invoice number, order ID, or customer name..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-10"
                data-testid="invoice-search"
              />
            <FilterToggle />
            </div>
            <SortBar value={sort} onChange={setSort} options={INVOICE_SORT_OPTS} className="w-full sm:w-auto sm:min-w-[280px]" />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Open invoices ({activeInvoices.length})</CardTitle>
          <p className="text-xs text-gray-500 font-normal mt-1">Tick two or more invoices of the same customer, then Combine. Drag extra orders onto an invoice from Invoice edit.</p>
        </CardHeader>
        <CardContent>
          {loading ? (
            <AppLoader compact label="Loading invoices" />
          ) : sorted.length === 0 ? (
            <div className="text-center py-12">
              <FileText className="h-12 w-12 mx-auto text-gray-300 mb-3" />
              <p className="text-gray-500 mb-4">No invoices found. Create your first invoice from an order.</p>
              <Button onClick={() => navigate('/invoices/new')} style={{ backgroundColor: '#c84208' }} className="text-white">
                <Plus className="h-4 w-4 mr-2" />
                Create Invoice
              </Button>
            </div>
          ) : activeInvoices.length === 0 ? (
            <p className="text-center py-6 text-gray-500 text-sm">No open invoices.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {activeInvoices.map(invoice => (
                <div
                  key={invoice.id}
                  className={`group relative bg-white border rounded-xl p-3 hover:shadow-md hover:border-orange-200 transition-all ${
                    invoicePendingScore(invoice)
                      ? 'border-orange-300 ring-1 ring-orange-100'
                      : 'border-gray-100'
                  }`}
                  data-testid={`invoice-card-${invoice.id}`}
                >
                  <div className="absolute top-0 left-0 right-0 h-0.5 rounded-t-xl" style={{ background: 'linear-gradient(90deg, #c84208, #24211e)' }} />
                  <div className="flex items-start justify-between gap-1 mb-1">
                    <label className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={combineIds.includes(invoice.id)}
                        onChange={(e) => {
                          setCombineIds((prev) => (
                            e.target.checked ? [...prev, invoice.id] : prev.filter((id) => id !== invoice.id)
                          ));
                        }}
                        aria-label={`Select ${invoice.invoiceNumber}`}
                      />
                      <div className="min-w-0">
                      <h3 className="text-sm font-bold break-words" style={{ color: '#1F2937' }}>{invoice.invoiceNumber}</h3>
                      {invoiceOrderIds(invoice).length > 0 && (
                        <p className="text-[10px] text-orange-600 truncate">
                          Ord: {invoiceOrderIds(invoice).join(', ')}
                        </p>
                      )}
                      </div>
                    </label>
                    <div className="-mr-1.5 -mt-1 flex shrink-0 items-center gap-0.5">
                      <Badge className={`${getStatusBadge(invoice.status)} text-[9px] shrink-0`}>{invoice.status}</Badge>
                      {invoiceMenu(invoice)}
                    </div>
                  </div>

                  <p className="text-sm font-semibold truncate text-ink">{invoice.customerName}</p>

                  <div className="grid grid-cols-2 gap-2 my-2 rounded-lg bg-muted px-2.5 py-1.5">
                    <div><p className="text-[9px] text-gray-500 uppercase">Total</p><p className="text-[13px] font-bold" style={{ color: '#c84208' }}>{formatCardCurrency(invoice.totalAmount)}</p></div>
                    <div><p className="text-[9px] text-gray-500 uppercase">Balance</p><p className={`text-[13px] font-bold ${invoicePendingScore(invoice) ? 'text-red-600' : 'text-gray-700'}`}>{formatCardCurrency(invoiceBalance(invoice))}</p></div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-gray-500">{formatDate(invoice.date)}</span>
                    <Button size="sm" className="rounded-lg" onClick={() => navigate(`/invoices/${invoice.id}`)} data-testid={`view-invoice-${invoice.id}`}>
                      <Eye className="h-3 w-3" />View
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Settled invoices ({settledInvoices.length})</CardTitle>
          <p className="text-xs text-gray-500 font-normal mt-1">Paid and closed invoices</p>
        </CardHeader>
        <CardContent>
          {settledInvoices.length === 0 ? (
            <p className="text-center py-6 text-gray-500 text-sm">No settled invoices yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-gray-50">
                    <th className="text-left py-2 px-3 text-xs uppercase font-semibold text-gray-600">Invoice</th>
                    <th className="text-left py-2 px-3 text-xs uppercase font-semibold text-gray-600">Customer</th>
                    <th className="text-right py-2 px-3 text-xs uppercase font-semibold text-gray-600">Amount</th>
                    <th className="text-left py-2 px-3 text-xs uppercase font-semibold text-gray-600">Status</th>
                    <th className="text-right py-2 px-3 text-xs uppercase font-semibold text-gray-600">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {settledInvoices.map((invoice) => (
                    <tr key={invoice.id} className="border-b hover:bg-orange-50/40">
                      <td className="py-2.5 px-3 font-semibold">{invoice.invoiceNumber}</td>
                      <td className="py-2.5 px-3 truncate max-w-[180px]">{invoice.customerName}</td>
                      <td className="py-2.5 px-3 text-right">{formatCurrency(invoice.totalAmount)}</td>
                      <td className="py-2.5 px-3"><Badge className={getStatusBadge(invoice.status)}>{invoice.status}</Badge></td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button size="sm" variant="outline" onClick={() => navigate(`/invoices/${invoice.id}`)}><Eye className="h-3 w-3" />View</Button>
                          {invoiceMenu(invoice, { row: true })}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog guard={false} open={!!deleteTarget} onOpenChange={(open) => {
        if (!open && !deletingInvoice) { setDeleteTarget(null); setAdminPassword(''); }
      }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete {deleteTarget?.invoiceNumber}</DialogTitle>
            <DialogDescription>Sign in as an admin and confirm your password to permanently delete this invoice.</DialogDescription>
          </DialogHeader>
          <form onSubmit={deleteInvoice} className="space-y-4">
            <div>
              <Label htmlFor="delete-invoice-password">Admin password</Label>
              <Input id="delete-invoice-password" type="password" autoComplete="current-password" value={adminPassword}
                onChange={(event) => setAdminPassword(event.target.value)} required maxLength={256} disabled={deletingInvoice} />
            </div>
            {deleteError && <p role="alert" className="text-sm text-red-700">{deleteError}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={deletingInvoice} onClick={() => { setDeleteTarget(null); setAdminPassword(''); }}>Cancel</Button>
              <Button type="submit" variant="destructive" disabled={deletingInvoice || !adminPassword.trim()}>{deletingInvoice ? 'Deleting…' : 'Delete Invoice'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ReceivePaymentDialog invoice={paymentInvoice} onClose={() => setPaymentInvoice(null)} onSaved={() => fetchInvoices()} />
      <ReceivablesDialog open={receivablesOpen} onOpenChange={setReceivablesOpen} />
    </div>
  );
};

export default Invoices;
