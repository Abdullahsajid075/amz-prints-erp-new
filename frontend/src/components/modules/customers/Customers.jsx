import { todayKey } from '@/utils/today';
import { preparePaymentChime } from '@/utils/paymentSound';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import CardMenu from '@/components/shared/CardMenu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { customersAPI } from '@/services/api';
import { clearGasCache } from '@/services/gasClient';
import { finishPaymentRecording } from '@/utils/paymentActions';
import { useBrand } from '@/context/BrandContext';
import { formatCurrency, formatDate } from '@/utils/helpers';
import { customerMatchesQuery } from '@/utils/customerSearch';
import { customerPortalUrl, printCustomerCard, qrPngDataUrl, downloadDataUrl, canvasPngDataUrl } from '@/utils/customerDocuments';
import { compressPortraitFile } from '@/utils/productImage';
import { QRCodeCanvas } from 'qrcode.react';
import CustomerIdCard from '@/components/modules/customers/CustomerIdCard';
import Barcode from '@/components/shared/Barcode';
import {
  isCustomerBlocked, canUnblockCustomer, customerDisplayCode, customerHasPendingPayment,
  openUrduBalanceWhatsApp, openCustomerWelcomeWhatsApp, openLedgerWhatsApp,
} from '@/utils/customerHelpers';
import { openBlankWhatsAppTab } from '@/services/notifications';
import { useAuth } from '@/context/AuthContext';
import { sortBy } from '@/utils/sortBy';
import FilterToggle from '@/components/shared/FilterToggle';
import SortBar from '@/components/shared/SortBar';
import { Plus, Search, User, TrendingUp, X, Save, BookOpen, Bell, Kanban, ShieldBan, Wallet, QrCode, Camera, IdCard, Download, Edit, KeyRound, Trash2 } from 'lucide-react';
import { WhatsAppIcon } from '@/components/shared/WhatsAppIcon';
import { toast } from 'sonner';

const CUSTOMER_SORT_OPTS = [
  { value: 'name', label: 'Name' },
  { value: 'phone', label: 'Phone' },
  { value: 'city', label: 'City' },
  { value: 'outstanding', label: 'Balance' },
];

const empty = {
  name: '', phone: '', email: '', address: '', city: '', notes: '', photo: '',
  notifyWhatsApp: true, notifyEmail: true,
};

const Customers = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { company } = useBrand();
  const canUnblock = canUnblockCustomer(user);
  const [searchParams, setSearchParams] = useSearchParams();
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ field: 'name', dir: 'asc' });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [formData, setFormData] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [ledger, setLedger] = useState(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [balanceSending, setBalanceSending] = useState(false);
  const [blockDialogOpen, setBlockDialogOpen] = useState(false);
  const [blockTarget, setBlockTarget] = useState(null);
  const [blockReason, setBlockReason] = useState('');
  const [blockSaving, setBlockSaving] = useState(false);
  const [payCustomer, setPayCustomer] = useState(null);
  const [payData, setPayData] = useState({ amount: '', method: 'Cash', notes: '', date: todayKey(), reference: '' });
  const [paySaving, setPaySaving] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [webCustomer, setWebCustomer] = useState(null);
  const [webPassword, setWebPassword] = useState('');
  const [webSaving, setWebSaving] = useState(false);
  const [qrCustomer, setQrCustomer] = useState(null);
  const [cardCustomer, setCardCustomer] = useState(null);
  const [qrPng, setQrPng] = useState('');
  const qrCanvasWrap = React.useRef(null);
  const photoFileRef = React.useRef(null);
  const [photoTarget, setPhotoTarget] = useState(null);

  const withBalanceCount = useMemo(
    () => customers.filter((c) => Number(c.outstanding) > 0).length,
    [customers],
  );
  const blockedCount = useMemo(
    () => customers.filter((c) => isCustomerBlocked(c)).length,
    [customers],
  );

  const fetchCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await customersAPI.getAll();
      setCustomers(res.data || []);
    } catch (err) { console.error(err); toast.error('Failed to load customers'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchCustomers(); }, [fetchCustomers]);

  const filtered = customers.filter((c) => customerMatchesQuery(c, search));
  const sorted = useMemo(() => sortBy(filtered, sort, {
    name: (c) => c.name || '',
    phone: (c) => c.phone || '',
    city: (c) => c.city || '',
    outstanding: (c) => Number(c.outstanding) || 0,
  }), [filtered, sort]);

  const openCreate = useCallback(() => { setEditing(null); setFormData(empty); setDialogOpen(true); }, []);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      openCreate();
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, openCreate]);
  const openEdit = (c) => {
    setEditing(c);
    setFormData({
      ...empty,
      ...c,
      notifyWhatsApp: c.notifyWhatsApp !== false,
      notifyEmail: c.notifyEmail !== false,
    });
    setDialogOpen(true);
  };

  const openLedger = async (c) => {
    setLedger(null); setLedgerOpen(true); setLedgerLoading(true);
    try {
      const res = await customersAPI.getLedger(c.id);
      const payload = res.data?.customer || res.data?.statement
        ? res.data
        : (res.data?.data || res.data);
      if (!payload || (!payload.customer && !payload.statement)) {
        toast.error('Could not load ledger');
        setLedger(null);
      } else {
        setLedger({
          ...payload,
          customer: payload.customer || c,
          statement: Array.isArray(payload.statement) ? payload.statement : [],
        });
      }
    } catch (err) { console.error(err); toast.error(err?.response?.data?.message || 'Failed to load ledger'); }
    finally { setLedgerLoading(false); }
  };

  const savePhotoFor = async (c, file) => {
    if (!c?.id || !file) return;
    setImageBusy(true);
    try {
      const dataUrl = await compressPortraitFile(file);
      await customersAPI.update(c.id, {
        name: c.name,
        phone: c.phone,
        email: c.email,
        address: c.address,
        city: c.city,
        notes: c.notes,
        notifyWhatsApp: c.notifyWhatsApp,
        notifyEmail: c.notifyEmail,
        photo: dataUrl,
      });
      clearGasCache();
      toast.success('Customer photo saved');
      fetchCustomers();
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Photo save failed');
    } finally {
      setImageBusy(false);
      setPhotoTarget(null);
    }
  };

  const onPickPhoto = async (ev) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    setImageBusy(true);
    try {
      const dataUrl = await compressPortraitFile(file);
      setFormData((prev) => ({ ...prev, photo: dataUrl }));
      toast.success('Photo ready');
    } catch (err) {
      toast.error(err.message || 'Photo failed');
    } finally {
      setImageBusy(false);
    }
  };

  const printCardFor = async (c) => {
    if (!customerHasPendingPayment(c)) {
      toast.error('Customer cards open only when a payment is pending. Advance-paid accounts do not get a card.');
      return;
    }
    try {
      const res = await printCustomerCard({
        customer: { ...c, customerCode: customerDisplayCode(c), photo: c.photo || '' },
        company,
        outstanding: formatCurrency(c.outstanding),
        creditBalance: formatCurrency(c.creditBalance),
      });
      if (!res?.ok) toast.error('Allow popups to print the customer card');
    } catch (err) {
      toast.error(err.message || 'Could not print card');
    }
  };

  const openQr = async (c) => {
    setQrCustomer(c);
    setQrPng('');
    try {
      const png = await qrPngDataUrl(customerPortalUrl(c.id), 220);
      setQrPng(png);
    } catch {
      setQrPng('');
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...formData,
        photo: formData.photo || '',
        image: formData.photo || '',
      };
      if (editing) { await customersAPI.update(editing.id, payload); toast.success('Customer updated'); }
      else {
        const res = await customersAPI.create(payload);
        toast.success('Customer added');
        let created = res.data || {};
        if (created.id && customerDisplayCode(created) === created.id) {
          const saved = await customersAPI.getById(created.id).catch(() => null);
          if (saved?.data) created = { ...created, ...(saved.data.customer || saved.data) };
        }
        const welcome = created.id && customerDisplayCode(created) !== created.id
          ? openCustomerWelcomeWhatsApp(created) : { ok: false };
        if (welcome.ok) toast.message('Welcome WhatsApp opened — tap Send with Customer ID');
      }
      clearGasCache();
      setDialogOpen(false); fetchCustomers();
    } catch (err) { console.error(err); toast.error(err.response?.data?.message || 'Failed to save'); }
    finally { setSaving(false); }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this customer?')) return;
    try { await customersAPI.delete(id); toast.success('Deleted'); fetchCustomers(); }
    catch (err) { console.error(err); toast.error(err.response?.data?.message || 'Failed to delete'); }
  };

  const sendBalanceRequest = (customer, outstanding) => {
    const amount = Number(outstanding ?? customer?.outstanding ?? 0);
    if (!(amount > 0)) {
      toast.error('No outstanding balance to request');
      return;
    }
    const phone = customer?.phone || customer?.customerPhone;
    if (!phone) {
      toast.error('Customer phone required for WhatsApp');
      return;
    }
    setBalanceSending(true);
    try {
      const pendingWindow = openBlankWhatsAppTab();
      const result = openUrduBalanceWhatsApp(customer, { outstanding: amount, pendingWindow });
      if (result?.ok) toast.message('WhatsApp opened — tap Send (remaining balance reminder)');
      else toast.error('Could not open WhatsApp — check customer phone / allow popups');
    } finally {
      setBalanceSending(false);
    }
  };

  const sendLedgerWhatsApp = () => {
    const customer = ledger?.customer;
    const phone = customer?.phone || customer?.customerPhone;
    if (!phone) {
      toast.error('Customer phone required for WhatsApp');
      return;
    }
    setBalanceSending(true);
    try {
      const result = openLedgerWhatsApp(customer, ledger);
      if (result?.ok) toast.message('WhatsApp opened — tap Send for the customer ledger');
      else toast.error('Could not open WhatsApp — check customer phone / allow popups');
    } finally {
      setBalanceSending(false);
    }
  };

  const openBlockDialog = (c) => {
    setBlockTarget(c);
    setBlockReason('');
    setBlockDialogOpen(true);
  };

  const handleBlock = async () => {
    if (!blockTarget?.id) return;
    const reason = blockReason.trim();
    if (!reason) {
      toast.error('Block reason is required');
      return;
    }
    setBlockSaving(true);
    try {
      await customersAPI.block(blockTarget.id, { blockReason: reason });
      toast.success('Customer blocked');
      setBlockDialogOpen(false);
      fetchCustomers();
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || 'Failed to block customer');
    } finally {
      setBlockSaving(false);
    }
  };

  const handleUnblock = async (c) => {
    if (!canUnblock) {
      toast.error('Only Admin (Settings access) can unblock — contact Admin');
      return;
    }
    if (!window.confirm(`Unblock ${c.name}?`)) return;
    try {
      await customersAPI.unblock(c.id);
      toast.success('Customer unblocked');
      fetchCustomers();
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || 'Failed to unblock');
    }
  };

  const saveWebPassword = async (event) => {
    event.preventDefault();
    setWebSaving(true);
    try {
      await customersAPI.setPortalPassword(webCustomer.id, webPassword);
      toast.success(`Website login is ready for ${webCustomer.name}. They sign in with their phone number.`);
      setWebCustomer(null);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save the website password');
    } finally {
      setWebSaving(false);
    }
  };

  const openCustomerPayment = (c) => {
    setPayCustomer(c);
    setPayData({
      amount: Number(c.outstanding) > 0 ? c.outstanding : '',
      method: 'Cash',
      notes: '',
      date: todayKey(),
      reference: '',
    });
  };

  const saveCustomerPayment = async (e) => {
    e.preventDefault();
    if (!payCustomer?.id) return;
    const amount = Number(payData.amount) || 0;
    if (!(amount > 0)) {
      toast.error('Enter a valid amount');
      return;
    }
    setPaySaving(true);
    try {
      const payload = {
        amount,
        method: payData.method,
        notes: payData.notes,
        date: payData.date,
        reference: payData.reference,
      };
      if (payData.reference?.trim()) {
        if (/^inv/i.test(payData.reference.trim())) payload.linkedInvoiceId = payData.reference.trim();
        else payload.linkedOrderId = payData.reference.trim();
      }
      const playChime = preparePaymentChime();
      const res = await customersAPI.recordPayment(payCustomer.id, payload);
      const data = res.data || {};
      playChime?.();
      await finishPaymentRecording(data.payment || data, {
        company,
        extras: {
          customerName: payCustomer.name,
          customerPhone: payCustomer.phone,
          customerEmail: payCustomer.email,
          reference: payData.reference,
        },
        notify: true,
        sendEmail: false,
      });
      if (Array.isArray(data.allocations) && data.allocations.length) {
        toast.message(`Applied to ${data.allocations.map((a) => a.invoiceNo || a.invoiceId).filter(Boolean).join(', ')}`);
      }
      if (Number(data.extra) > 0 || Number(data.creditBalance) > 0) {
        toast.message(`Unallocated credit: ${formatCurrency(data.extra || data.creditBalance)}`);
      }
      toast.success('Payment recorded');
      setPayCustomer(null);
      fetchCustomers();
      if (ledgerOpen && ledger?.customer?.id === payCustomer.id) {
        const lr = await customersAPI.getLedger(payCustomer.id);
        setLedger(lr.data);
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Payment failed');
    } finally {
      setPaySaving(false);
    }
  };

  return (
    <div className="space-y-6" data-testid="customers-page">
      <div className="erp-page-banner flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold" style={{ color: '#1F2937' }}>Customer Portal</h1>
          <p className="text-gray-600 mt-1">Complete customer directory with order history, ledger & running balance</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => navigate('/crm')} data-testid="open-crm-button">
            <Kanban className="h-4 w-4 mr-2" />Open CRM
          </Button>
          <Button onClick={openCreate} style={{ backgroundColor: '#c84208' }} className="text-white" data-testid="add-customer-button">
            <Plus className="h-4 w-4 mr-2" />Add Customer
          </Button>
        </div>
      </div>

      <div className="erp-stats grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card><CardContent className="p-4 flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl flex items-center justify-center" style={{ backgroundColor: '#c84208' }}><User className="h-5 w-5 text-white" /></div>
          <div><p className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">Total Customers</p><p className="text-lg font-bold">{customers.length}</p></div>
        </CardContent></Card>
        <Card><CardContent className="p-4 flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl flex items-center justify-center" style={{ backgroundColor: '#10B981' }}><TrendingUp className="h-5 w-5 text-white" /></div>
          <div><p className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">Active</p><p className="text-lg font-bold text-emerald-700">{customers.length}</p></div>
        </CardContent></Card>
        <Card><CardContent className="p-4 flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl flex items-center justify-center" style={{ backgroundColor: '#8B5CF6' }}><BookOpen className="h-5 w-5 text-white" /></div>
          <div><p className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">With Balance</p><p className="text-lg font-bold">{withBalanceCount}</p></div>
        </CardContent></Card>
        <Card><CardContent className="p-4 flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl flex items-center justify-center bg-red-100"><ShieldBan className="h-5 w-5 text-red-700" /></div>
          <div><p className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">Blocked</p><p className="text-lg font-bold text-red-700">{blockedCount}</p></div>
        </CardContent></Card>
      </div>

      <Card><CardContent className="p-4">
        <div className="erp-filters flex flex-col sm:flex-row gap-3 items-end">
          <div className="relative flex-1 w-full">
            <Search className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
            <Input placeholder="Search by name, phone, or email..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" data-testid="customer-search" />
            <FilterToggle />
          </div>
          <SortBar value={sort} onChange={setSort} options={CUSTOMER_SORT_OPTS} className="w-full sm:w-auto sm:min-w-[280px]" />
        </div>
      </CardContent></Card>

      <Card>
        <CardHeader><CardTitle>Customer Directory</CardTitle></CardHeader>
        <CardContent>
          {loading ? <div className="text-center py-8 text-gray-500">Loading...</div>
            : sorted.length === 0 ? (
              <div className="text-center py-12">
                <User className="h-12 w-12 mx-auto text-gray-300 mb-3" />
                <p className="text-gray-500 mb-4">No customers yet.</p>
                <Button onClick={openCreate} style={{ backgroundColor: '#c84208' }} className="text-white"><Plus className="h-4 w-4 mr-2" />Add First Customer</Button>
              </div>
            ) : (
              <div className="overflow-x-auto" data-testid="customer-directory-table">
                <table className="w-full text-sm max-md:block">
                  <thead className="max-md:hidden">
                    <tr className="text-left text-xs uppercase tracking-wide text-slate-500 border-b">
                      <th className="py-2 px-2">Customer</th>
                      <th className="py-2 px-2">Phone</th>
                      <th className="py-2 px-2">City</th>
                      <th className="py-2 px-2 text-right">Balance</th>
                      <th className="py-2 px-2 text-right">Advance</th>
                      <th className="py-2 px-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="max-md:block">
                    {sorted.map((c) => {
                      const pending = customerHasPendingPayment(c);
                      const blocked = isCustomerBlocked(c);
                      return (
                        <tr key={c.id} className="border-b last:border-0 hover:bg-orange-50/40 max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:items-center max-md:py-2" data-testid={`customer-row-${c.id}`}>
                          <td className="py-2 px-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="w-8 h-8 rounded-lg overflow-hidden bg-slate-100 shrink-0 flex items-center justify-center text-xs font-bold" style={{ color: '#24211e' }}>
                                {c.photo ? <img src={c.photo} alt="" className="w-full h-full object-cover" /> : (c.name || 'C').charAt(0).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold truncate">{c.name}</p>
                                <p className="text-[11px] text-slate-500 font-mono">{customerDisplayCode(c)}</p>
                                {blocked ? <span className="text-[10px] font-bold text-red-600">Blocked</span> : null}
                              </div>
                            </div>
                          </td>
                          <td className="py-2 px-2 text-slate-600 max-md:order-3 max-md:py-0.5">{c.phone || '—'}</td>
                          <td className="py-2 px-2 text-slate-600 max-md:hidden">{c.city || '—'}</td>
                          <td className={`py-2 px-2 text-right font-bold whitespace-nowrap max-md:order-2 ${pending ? 'text-rose-600' : 'text-emerald-700'}`}><span className="md:hidden block text-[10px] font-semibold uppercase text-slate-500">Balance</span>{formatCurrency(c.outstanding)}</td>
                          <td className="py-2 px-2 text-right text-sky-700 whitespace-nowrap max-md:order-4 max-md:py-0.5"><span className="md:hidden text-xs">Advance </span>{formatCurrency(c.creditBalance)}</td>
                          <td className="py-2 px-2 max-md:order-5 max-md:col-span-2 max-md:py-0.5">
                            <div className="flex items-center justify-end gap-1">
                              <Button size="sm" variant="outline" onClick={() => openLedger(c)}><BookOpen className="h-3 w-3" />Ledger</Button>
                              <CardMenu
                                name={c.name}
                                testId={`customer-menu-${c.id}`}
                                groups={[
                                  {
                                    items: [
                                      { label: 'Edit customer', icon: Edit, onSelect: () => openEdit(c) },
                                      { label: 'Receive payment', icon: Wallet, iconClass: 'text-emerald-700', onSelect: () => openCustomerPayment(c) },
                                      { label: 'Balance message', icon: WhatsAppIcon, iconClass: 'text-green-600', hint: 'WhatsApp', disabled: balanceSending, onSelect: () => sendBalanceRequest(c, c.outstanding) },
                                      canUnblock && c.id !== 'cust_walkin' && { label: 'Website login', icon: KeyRound, onSelect: () => { setWebCustomer(c); setWebPassword(''); } },
                                    ],
                                  },
                                  {
                                    label: 'Customer card',
                                    items: [
                                      { label: 'View card', icon: IdCard, disabled: !pending, hint: pending ? '' : 'Only with a balance', onSelect: () => setCardCustomer(c) },
                                      { label: 'Print card', icon: Download, disabled: !pending, hint: pending ? 'Or save as PDF' : 'Only with a balance', onSelect: () => printCardFor(c) },
                                    ],
                                  },
                                  {
                                    items: [
                                      blocked && canUnblock
                                        ? { label: 'Unblock customer', icon: ShieldBan, onSelect: () => handleUnblock(c) }
                                        : { label: 'Block customer', icon: ShieldBan, danger: true, onSelect: () => openBlockDialog(c) },
                                      { label: 'Delete customer', icon: Trash2, danger: true, onSelect: () => handleDelete(c.id) },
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
        </CardContent>
      </Card>

      <input
        ref={photoFileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(ev) => {
          const file = ev.target.files?.[0];
          ev.target.value = '';
          if (file && photoTarget) savePhotoFor(photoTarget, file);
        }}
      />

      {/* Create/Edit dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto" data-testid="customer-dialog">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">{editing ? 'Edit Customer' : 'Add Customer'}</DialogTitle>
            <DialogDescription>Contact details are saved to the customer portal and reused across invoices.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-3 mt-3">
            <label className="flex items-center gap-3 rounded-xl border border-dashed border-orange-300 bg-orange-50/60 p-3 cursor-pointer">
              <div className="w-20 h-20 rounded-lg border bg-white overflow-hidden flex items-center justify-center shrink-0">
                {formData.photo ? (
                  <img src={formData.photo} alt="" className="w-full h-full object-cover" />
                ) : (
                  <Camera className="h-7 w-7 text-orange-500" />
                )}
              </div>
              <div className="space-y-1 flex-1">
                <p className="text-sm font-bold">Customer photo (DP)</p>
                <p className="text-xs text-slate-500">{imageBusy ? 'Processing…' : 'Click to upload a picture for the customer card'}</p>
                <Input type="file" accept="image/*" onChange={onPickPhoto} disabled={imageBusy} className="text-xs" />
                {formData.photo && (
                  <Button type="button" variant="ghost" size="sm" className="h-7 text-xs text-red-600 px-0" onClick={() => setFormData({ ...formData, photo: '' })}>
                    Remove photo
                  </Button>
                )}
              </div>
            </label>
            <div><Label>Name *</Label><Input value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} required data-testid="customer-name-input" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Phone</Label><Input value={formData.phone} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} /></div>
              <div><Label>Email</Label><Input type="email" value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} /></div>
            </div>
            <div><Label>Address</Label><Textarea rows={2} value={formData.address} onChange={(e) => setFormData({ ...formData, address: e.target.value })} /></div>
            <div><Label>City</Label><Input value={formData.city} onChange={(e) => setFormData({ ...formData, city: e.target.value })} /></div>
            <div><Label>Notes</Label><Textarea rows={2} value={formData.notes} onChange={(e) => setFormData({ ...formData, notes: e.target.value })} /></div>
            <div className="rounded-lg border p-3 space-y-3" style={{ backgroundColor: '#FFF6ED' }}>
              <p className="text-sm font-semibold flex items-center gap-2" style={{ color: '#24211e' }}>
                <Bell className="h-4 w-4" style={{ color: '#c84208' }} /> Notification preferences
              </p>
              <div className="flex items-center justify-between">
                <Label>WhatsApp notifications</Label>
                <Switch
                  checked={formData.notifyWhatsApp !== false}
                  onCheckedChange={(v) => setFormData({ ...formData, notifyWhatsApp: v })}
                />
              </div>
              <div className="flex items-center justify-between">
                <Label>Email notifications</Label>
                <Switch
                  checked={formData.notifyEmail !== false}
                  onCheckedChange={(v) => setFormData({ ...formData, notifyEmail: v })}
                />
              </div>
            </div>
            <DialogFooter className="gap-2 pt-3">
              <DialogClose asChild><Button type="button" variant="outline"><X className="h-4 w-4 mr-1" />Cancel</Button></DialogClose>
              <Button type="submit" style={{ backgroundColor: '#c84208' }} className="text-white" disabled={saving || imageBusy}><Save className="h-4 w-4 mr-1" />{saving ? 'Saving...' : editing ? 'Update' : 'Add'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Ledger dialog */}
      <Dialog open={ledgerOpen} onOpenChange={setLedgerOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto" data-testid="ledger-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><BookOpen className="h-5 w-5" style={{ color: '#c84208' }} />
              Customer Ledger — {ledger?.customer?.name || '...'}
            </DialogTitle>
            <DialogDescription>
              {ledger?.customer ? `Customer ID: ${customerDisplayCode(ledger.customer)}` : 'Orders, invoices and payments recorded against this customer.'}
            </DialogDescription>
          </DialogHeader>
          {ledgerLoading ? <div className="text-center py-8 text-gray-500">Loading ledger...</div>
            : !ledger ? <div className="text-center py-8 text-gray-500">No data</div>
            : (
              <div className="space-y-4 mt-3">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-3 rounded-lg" style={{ backgroundColor: '#FFF4EB' }}>
                    <p className="text-[10px] uppercase tracking-wider text-gray-500 font-semibold">Total Billed</p>
                    <p className="text-lg font-bold" style={{ color: '#c84208' }}>{formatCurrency(ledger.totalBilled)}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-emerald-50">
                    <p className="text-[10px] uppercase tracking-wider text-gray-500 font-semibold">Total Paid</p>
                    <p className="text-lg font-bold text-emerald-700">{formatCurrency(ledger.totalPaid)}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-rose-50">
                    <p className="text-[10px] uppercase tracking-wider text-gray-500 font-semibold">Outstanding</p>
                    <p className={`text-lg font-bold ${ledger.outstanding > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{formatCurrency(ledger.outstanding)}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-sky-50">
                    <p className="text-[10px] uppercase tracking-wider text-gray-500 font-semibold">Credit</p>
                    <p className="text-lg font-bold text-sky-700">{formatCurrency(ledger.creditBalance || ledger.customer?.creditBalance || 0)}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" className="text-white" style={{ backgroundColor: '#c84208' }} onClick={() => openCustomerPayment(ledger.customer)}>
                    <Wallet className="h-4 w-4 mr-2" />Record payment
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="text-green-700 border-green-200"
                    disabled={balanceSending}
                    onClick={sendLedgerWhatsApp}
                    data-testid="send-ledger-whatsapp"
                  >
                    <WhatsAppIcon className="h-4 w-4 mr-2" />
                    {balanceSending ? 'Opening…' : 'Send ledger — WhatsApp'}
                  </Button>
                  {ledger.outstanding > 0 && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        className="text-green-700 border-green-200"
                        disabled={balanceSending}
                        onClick={() => sendBalanceRequest(ledger.customer, ledger.outstanding)}
                        data-testid="send-balance-request"
                      >
                        <WhatsAppIcon className="h-4 w-4 mr-2" />
                        {balanceSending ? 'Opening…' : 'Balance due — WhatsApp'}
                      </Button>
                    </>
                  )}
                </div>
                <div className="overflow-x-auto rounded-lg border border-gray-100">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-gray-50 text-[10px] uppercase tracking-wider text-gray-500">
                        <th className="text-left py-2 px-2 font-semibold">Date</th>
                        <th className="text-left py-2 px-2 font-semibold">Particulars</th>
                        <th className="text-left py-2 px-2 font-semibold">Ref</th>
                        <th className="text-right py-2 px-2 font-semibold">Debit</th>
                        <th className="text-right py-2 px-2 font-semibold">Credit</th>
                        <th className="text-right py-2 px-2 font-semibold">Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(ledger.statement || []).length === 0 ? (
                        <tr><td colSpan={6} className="py-8 text-center text-gray-500 text-sm">No transactions yet.</td></tr>
                      ) : ledger.statement.map((line, i) => {
                        const reference = line.reference || line.invoiceNumber;
                        const invoice = (ledger.invoices || []).find((item) => item.id === reference || item.invoiceNumber === reference);
                        const order = (ledger.orders || []).find((item) => item.id === reference || item.orderId === reference);
                        const href = invoice?.id ? '/invoices/' + encodeURIComponent(invoice.id)
                          : order?.id ? '/orders/' + encodeURIComponent(order.id) : '';
                        return (
                        <tr key={`${line.date}-${line.reference}-${i}`} className="border-b last:border-0">
                          <td className="py-2 px-2 text-gray-600 whitespace-nowrap">{formatDate(line.date)}</td>
                          <td className="py-2 px-2">
                            {href ? (
                              <Link to={href} onClick={() => setLedgerOpen(false)} className="font-medium text-orange-800 underline underline-offset-2">{line.particular}</Link>
                            ) : <p className="font-medium text-gray-800">{line.particular}</p>}
                            {line.method ? <p className="text-[11px] text-gray-400">{line.method}</p> : null}
                          </td>
                          <td className="py-2 px-2 text-xs" style={{ color: '#c84208' }}>{href ? <Link to={href} onClick={() => setLedgerOpen(false)} className="underline underline-offset-2">{reference}</Link> : (reference || '—')}</td>
                          <td className="py-2 px-2 text-right text-rose-600">{line.debit ? formatCurrency(line.debit) : '—'}</td>
                          <td className="py-2 px-2 text-right text-emerald-700">{line.credit ? formatCurrency(line.credit) : '—'}</td>
                          <td className={`py-2 px-2 text-right font-semibold ${Number(line.balance) > 0 ? 'text-gray-900' : 'text-emerald-700'}`}>{formatCurrency(line.balance)}</td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!payCustomer} onOpenChange={(open) => { if (!open && !paySaving) setPayCustomer(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Record Customer Payment</DialogTitle>
            <DialogDescription>{payCustomer?.name} · {customerDisplayCode(payCustomer)}</DialogDescription>
          </DialogHeader>
          {payCustomer && (
            <form onSubmit={saveCustomerPayment} className="space-y-3 mt-2">
              <div>
                <Label>Date</Label>
                <Input type="date" value={payData.date} onChange={(e) => setPayData((p) => ({ ...p, date: e.target.value }))} required />
              </div>
              <div>
                <Label>Amount *</Label>
                <Input type="number" min="0.01" step="0.01" value={payData.amount} onChange={(e) => setPayData((p) => ({ ...p, amount: e.target.value }))} required />
              </div>
              <div>
                <Label>Invoice or order # (optional)</Label>
                <Input value={payData.reference} onChange={(e) => setPayData((p) => ({ ...p, reference: e.target.value }))} placeholder="INV-… or ORD-… (blank = customer credit)" />
                <p className="text-[11px] text-gray-500 mt-1">An order number creates or links an invoice before the payment is saved.</p>
              </div>
              <div>
                <Label>Method</Label>
                <Select value={payData.method} onValueChange={(method) => setPayData((p) => ({ ...p, method }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {['Cash', 'Bank Transfer', 'UPI', 'Card', 'Cheque'].map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Notes</Label>
                <Input value={payData.notes} onChange={(e) => setPayData((p) => ({ ...p, notes: e.target.value }))} />
              </div>
              <p className="text-xs text-gray-500">Extra amount is saved as customer credit for future invoices/orders.</p>
              <DialogFooter className="gap-2">
                <DialogClose asChild><Button type="button" variant="outline" disabled={paySaving}>Cancel</Button></DialogClose>
                <Button type="submit" className="text-white" style={{ backgroundColor: '#c84208' }} disabled={paySaving}>
                  <Wallet className="h-4 w-4 mr-1" />{paySaving ? 'Saving…' : 'Record & print receipt'}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!webCustomer} onOpenChange={(open) => { if (!open) setWebCustomer(null); }}>
        <DialogContent className="max-w-md" data-testid="web-password-dialog">
          <DialogHeader>
            <DialogTitle>Website login</DialogTitle>
            <DialogDescription>
              Set a password for {webCustomer?.name}. They sign in on the website with {webCustomer?.phone || 'their phone number'} and see their orders and balance.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveWebPassword} className="space-y-3">
            <div>
              <Label htmlFor="web-password">New password *</Label>
              <Input id="web-password" type="text" autoComplete="off" minLength={6} required value={webPassword} onChange={(e) => setWebPassword(e.target.value)} />
            </div>
            <DialogFooter className="gap-2">
              <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
              <Button type="submit" className="text-white" style={{ backgroundColor: '#c84208' }} disabled={webSaving || !webCustomer?.phone}>
                {webSaving ? 'Saving…' : 'Save password'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={blockDialogOpen} onOpenChange={setBlockDialogOpen}>
        <DialogContent className="max-w-md" data-testid="block-customer-dialog">
          <DialogHeader>
            <DialogTitle className="text-red-700 flex items-center gap-2">
              <ShieldBan className="h-5 w-5" />Block Customer
            </DialogTitle>
            <DialogDescription>
              {blockTarget?.name} ({customerDisplayCode(blockTarget)}) will not be able to book orders or tokens. Contact Admin to unblock.
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label>Reason for blocking *</Label>
            <Textarea
              rows={3}
              value={blockReason}
              onChange={(e) => setBlockReason(e.target.value)}
              placeholder="e.g. Repeated non-payment, abusive behaviour…"
              className="mt-1"
            />
          </div>
          <DialogFooter className="gap-2">
            <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
            <Button type="button" className="bg-red-600 text-white hover:bg-red-700" disabled={blockSaving} onClick={handleBlock}>
              {blockSaving ? 'Blocking…' : 'Block Customer'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!cardCustomer} onOpenChange={(open) => { if (!open) setCardCustomer(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Customer card</DialogTitle>
            <DialogDescription>Print or download this card. Only customers with a pending balance have a card.</DialogDescription>
          </DialogHeader>
          {cardCustomer && (
            <CustomerIdCard
              customer={cardCustomer}
              company={company}
              onPrint={() => printCardFor(cardCustomer)}
              onDownload={() => printCardFor(cardCustomer)}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!qrCustomer} onOpenChange={(open) => { if (!open) setQrCustomer(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><QrCode className="h-4 w-4" />Customer QR</DialogTitle>
            <DialogDescription>
              {qrCustomer?.name} · {qrCustomer ? customerDisplayCode(qrCustomer) : ''}
            </DialogDescription>
          </DialogHeader>
          {qrCustomer && (
            <div className="flex flex-col items-center gap-3 py-2">
              <div className="w-full rounded-xl bg-slate-50 border px-3 py-2">
                <Barcode value={customerDisplayCode(qrCustomer)} height={44} className="w-full" />
              </div>
              <div ref={qrCanvasWrap} className="bg-white p-3 border rounded-xl">
                <QRCodeCanvas
                  value={customerPortalUrl(qrCustomer.id)}
                  size={200}
                  level="M"
                  includeMargin
                  bgColor="#ffffff"
                  fgColor="#24211e"
                />
              </div>
              <p className="text-xs text-slate-500 text-center">Barcode = customer ID · QR opens the customer portal (login required).</p>
              <div className="flex flex-wrap gap-2 justify-center">
                <Button
                  type="button"
                  className="text-white"
                  style={{ backgroundColor: '#c84208' }}
                  onClick={() => {
                    const canvas = qrCanvasWrap.current?.querySelector('canvas');
                    const png = canvasPngDataUrl(canvas) || qrPng;
                    downloadDataUrl(png, `${customerDisplayCode(qrCustomer)}-qr.png`);
                    toast.success('QR downloaded');
                  }}
                >
                  Download QR
                </Button>
                <Button type="button" variant="outline" onClick={() => printCardFor(qrCustomer)}>
                  Print card
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Customers;
