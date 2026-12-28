import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link, useNavigate, useSearchParams, Navigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import CardMenu from '@/components/shared/CardMenu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { FormSection } from '@/components/ui/form-section';
import { vendorsAPI, purchasesAPI } from '@/services/api';
import { formatCardCurrency, formatCurrency } from '@/utils/helpers';
import { sortBy } from '@/utils/sortBy';
import FilterToggle from '@/components/shared/FilterToggle';
import SortBar from '@/components/shared/SortBar';
import PurchaseSectionNav from '@/components/modules/purchases/PurchaseSectionNav';
import VendorPaymentDialog from './VendorPaymentDialog';
import { useAuth } from '@/context/AuthContext';
import { aggregateVendorPurchases, canAccessVendors, canManageVendors } from '@/utils/vendorPayables';
import { Plus, Search, Edit, Trash2, Building2, Phone, Mail, MapPin, TrendingUp, Package, AlertCircle, X, Save, Shield, CreditCard, ReceiptText } from 'lucide-react';
import { toast } from 'sonner';

const VENDOR_SORT_OPTS = [
  { value: 'name', label: 'Name' },
  { value: 'phone', label: 'Phone' },
  { value: 'city', label: 'City' },
];

const emptyVendor = { name: '', contactPerson: '', phone: '', email: '', address: '', category: 'Materials', paymentTerms: 'Net 30', taxId: '', notes: '' };
const CATEGORIES = ['Materials', 'Ink & Toner', 'Machinery', 'Outsourced Printing', 'Packaging', 'Services', 'Other'];
const PAYMENT_TERMS = ['Cash on Delivery', 'Net 7', 'Net 15', 'Net 30', 'Net 60', 'Net 90', 'Advance'];

const Vendors = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const allowed = canAccessVendors(user);
  const canManage = canManageVendors(user);
  const [searchParams, setSearchParams] = useSearchParams();
  const [vendors, setVendors] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ field: 'name', dir: 'asc' });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [formData, setFormData] = useState(emptyVendor);
  const [saving, setSaving] = useState(false);
  const [payVendor, setPayVendor] = useState(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [vRes, pRes] = await Promise.all([
        vendorsAPI.getAll(),
        purchasesAPI.getAll().catch(() => ({ data: [] })),
      ]);
      setVendors(vRes.data || []);
      setPurchases(Array.isArray(pRes.data) ? pRes.data : []);
    } catch (err) {
      console.error('Failed to fetch vendors', err);
      setVendors([]);
      toast.error('Failed to load vendors');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (allowed) fetchAll();
  }, [allowed, fetchAll]);

  const aggregates = useMemo(() => aggregateVendorPurchases(purchases), [purchases]);

  const enriched = useMemo(() => vendors.map((v) => {
    const byId = aggregates[String(v.id)] || {};
    const byName = aggregates[String(v.name || '').trim()] || {};
    return {
      ...v,
      totalPurchases: Number(byId.totalPurchases || byName.totalPurchases || v.totalPurchases || 0),
      outstandingBalance: Number(v.outstandingBalance ?? byId.outstandingBalance ?? byName.outstandingBalance ?? 0),
    };
  }), [vendors, aggregates]);

  const filtered = enriched.filter((v) =>
    !search
    || v.name?.toLowerCase().includes(search.toLowerCase())
    || v.contactPerson?.toLowerCase().includes(search.toLowerCase())
    || v.phone?.includes(search)
  );

  const sorted = useMemo(() => sortBy(filtered, sort, {
    name: (v) => v.name || '',
    phone: (v) => v.phone || '',
    city: (v) => v.city || '',
  }), [filtered, sort]);

  const stats = {
    total: enriched.length,
    totalOutstanding: enriched.reduce((s, v) => s + (v.outstandingBalance || 0), 0),
    totalPurchases: enriched.reduce((s, v) => s + (v.totalPurchases || 0), 0),
    active: enriched.filter((v) => (v.totalPurchases || 0) > 0).length,
  };

  const openCreate = useCallback(() => {
    if (!canManage) {
      toast.error('You do not have permission to add vendors');
      return;
    }
    setEditing(null);
    setFormData(emptyVendor);
    setDialogOpen(true);
  }, [canManage]);

  const openEdit = (v) => {
    if (!canManage) {
      toast.error('You do not have permission to edit vendors');
      return;
    }
    setEditing(v);
    setFormData(v);
    setDialogOpen(true);
  };

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      openCreate();
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, openCreate]);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!canManage) return;
    setSaving(true);
    try {
      if (editing) {
        await vendorsAPI.update(editing.id, formData);
        toast.success('Updated');
      } else {
        await vendorsAPI.create(formData);
        toast.success('Vendor added');
      }
      setDialogOpen(false);
      fetchAll();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    if (!canManage) {
      toast.error('Only Admin / Accounts can delete vendors');
      return;
    }
    if (!window.confirm('Delete this vendor? This cannot be undone.')) return;
    try {
      await vendorsAPI.delete(id);
      toast.success('Deleted');
      fetchAll();
    } catch (err) {
      toast.error(err.response?.data?.message || 'The vendor could not be deleted');
    }
  };

  if (!allowed) {
    return <Navigate to="/overview" replace />;
  }

  return (
    <div className="space-y-6" data-testid="vendors-page">
      <div className="erp-page-banner flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold" style={{ color: '#24211e' }}>Vendors</h1>
          <p className="text-gray-600 mt-1">Suppliers, payables & purchase history</p>
          <p className="text-xs text-amber-700 mt-1 flex items-center gap-1">
            <Shield className="h-3.5 w-3.5" />
            Restricted — Admin / Accounts / Manager only
          </p>
        </div>
        {canManage && (
          <Button onClick={openCreate} style={{ backgroundColor: '#c84208' }} className="text-white" data-testid="add-vendor-button">
            <Plus className="h-4 w-4 mr-2" />Add Vendor
          </Button>
        )}
      </div>

      <PurchaseSectionNav />

      <div className="erp-stats grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card><CardContent className="p-4 flex items-center gap-3">
          <div className="w-12 h-12 rounded-lg flex items-center justify-center" style={{ backgroundColor: '#c84208' }}><Building2 className="h-6 w-6 text-white" /></div>
          <div><p className="text-xs text-gray-500 uppercase font-medium">Total Vendors</p><p className="text-2xl font-bold">{stats.total}</p></div>
        </CardContent></Card>
        <Card><CardContent className="p-4 flex items-center gap-3">
          <div className="w-12 h-12 rounded-lg flex items-center justify-center" style={{ backgroundColor: '#10B981' }}><TrendingUp className="h-6 w-6 text-white" /></div>
          <div><p className="text-xs text-gray-500 uppercase font-medium">Active</p><p className="text-2xl font-bold">{stats.active}</p></div>
        </CardContent></Card>
        <Card><CardContent className="p-4 flex items-center gap-3">
          <div className="w-12 h-12 rounded-lg flex items-center justify-center" style={{ backgroundColor: '#8B5CF6' }}><Package className="h-6 w-6 text-white" /></div>
          <div><p className="text-xs text-gray-500 uppercase font-medium">Total Purchases</p><p className="text-xl font-bold">{formatCurrency(stats.totalPurchases)}</p></div>
        </CardContent></Card>
        <Card><CardContent className="p-4 flex items-center gap-3">
          <div className="w-12 h-12 rounded-lg flex items-center justify-center" style={{ backgroundColor: '#EF4444' }}><AlertCircle className="h-6 w-6 text-white" /></div>
          <div><p className="text-xs text-gray-500 uppercase font-medium">Payable to vendors</p><p className="text-xl font-bold text-red-600" data-testid="vendor-total-payable">{formatCurrency(stats.totalOutstanding)}</p></div>
        </CardContent></Card>
      </div>

      <Card><CardContent className="p-4">
        <div className="erp-filters flex flex-col sm:flex-row gap-3 items-end">
          <div className="relative flex-1 w-full">
            <Search className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
            <Input placeholder="Search vendors..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" data-testid="vendor-search" />
            <FilterToggle />
          </div>
          <SortBar value={sort} onChange={setSort} options={VENDOR_SORT_OPTS} className="w-full sm:w-auto sm:min-w-[280px]" />
        </div>
      </CardContent></Card>

      <Card>
        <CardHeader><CardTitle>Vendor Directory</CardTitle></CardHeader>
        <CardContent>
          {loading ? <div className="text-center py-8 text-gray-500">Loading...</div>
            : sorted.length === 0 ? (
              <div className="text-center py-12">
                <Building2 className="h-12 w-12 mx-auto text-gray-300 mb-3" />
                <p className="text-gray-500 mb-4">No vendors yet.</p>
                {canManage && (
                  <Button onClick={openCreate} style={{ backgroundColor: '#c84208' }} className="text-white"><Plus className="h-4 w-4 mr-2" />Add First Vendor</Button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                {sorted.map((v) => (
                  <div key={v.id} className="bg-white border border-gray-200 rounded-xl p-3 hover:shadow-md hover:border-orange-300 transition-all" data-testid={`vendor-card-${v.id}`}>
                    <div className="flex items-start gap-2.5">
                      <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: '#FFF4EB' }}><Building2 className="h-4 w-4" style={{ color: '#c84208' }} /></div>
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-sm font-bold text-ink"><Link to={`/purchases/vendors/${encodeURIComponent(v.id)}`} className="hover:underline">{v.name}</Link></h3>
                        <p className="truncate text-xs text-gray-500">{[v.contactPerson, v.category].filter(Boolean).join(' · ')}</p>
                      </div>
                      {canManage && (
                        <CardMenu
                          name={v.name}
                          className="-mr-1.5 -mt-1"
                          testId={`vendor-menu-${v.id}`}
                          groups={[
                            { items: [{ label: 'Statement', icon: ReceiptText, onSelect: () => navigate(`/purchases/vendors/${encodeURIComponent(v.id)}`) }, { label: 'Edit vendor', icon: Edit, onSelect: () => openEdit(v) }] },
                            { items: [{ label: 'Delete vendor', icon: Trash2, danger: true, onSelect: () => handleDelete(v.id) }] },
                          ]}
                        />
                      )}
                    </div>
                    <div className="mt-2 space-y-0.5 text-xs text-gray-600">
                      {v.phone && <p className="flex items-center gap-1"><Phone className="h-3 w-3 shrink-0" />{v.phone}</p>}
                      {v.email && <p className="flex items-center gap-1 min-w-0"><Mail className="h-3 w-3 shrink-0" /><span className="truncate">{v.email}</span></p>}
                      {v.address && <p className="flex items-start gap-1"><MapPin className="h-3 w-3 mt-0.5 shrink-0" />{v.address}</p>}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-muted px-2.5 py-1.5">
                      <div className="flex-1"><p className="text-[10px] text-gray-500">Purchases</p><p className="text-[13px] font-bold text-ink">{formatCardCurrency(v.totalPurchases || 0)}</p></div>
                      <div className="flex-1"><p className="text-[10px] text-gray-500">Payable</p><p className={`text-[13px] font-bold ${(v.outstandingBalance || 0) > 0 ? 'text-red-600' : 'text-emerald-700'}`}>{formatCardCurrency(v.outstandingBalance || 0)}</p></div>
                      <Button asChild size="sm" variant="outline" className="shrink-0">
                        <Link to={`/purchases/vendors/${encodeURIComponent(v.id)}`} data-testid={`statement-${v.id}`} aria-label={`Statement of ${v.name}`}><ReceiptText className="h-3 w-3" />Statement</Link>
                      </Button>
                      {canManage && v.accountPaymentsEnabled && v.outstandingBalance > 0 && (
                        <Button size="sm" className="shrink-0" onClick={() => setPayVendor(v)}
                          data-testid={`pay-vendor-account-${v.id}`} aria-label={`Pay ${v.name}`}>
                          <CreditCard className="h-3 w-3" />Pay
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
        </CardContent>
      </Card>

      {payVendor && (
        <VendorPaymentDialog
          vendor={payVendor}
          onClose={() => setPayVendor(null)}
          onPayment={(balance) => setVendors((rows) => rows.map((vendor) => vendor.id === payVendor.id
            ? { ...vendor, outstandingBalance: balance } : vendor))}
        />
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle className="text-2xl font-bold" style={{ color: '#24211e' }}>{editing ? 'Edit Vendor' : 'Add New Vendor'}</DialogTitle></DialogHeader>
          <form onSubmit={handleSave} className="space-y-3">
            <FormSection title="Vendor" cols={2}>
              <div><Label>Vendor Name *</Label><Input value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} required data-testid="vendor-name-input" /></div>
              <div><Label>Contact Person</Label><Input value={formData.contactPerson} onChange={(e) => setFormData({ ...formData, contactPerson: e.target.value })} /></div>
              <div><Label>Phone (WhatsApp)</Label><Input value={formData.phone} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} placeholder="03XXXXXXXXX" /></div>
              <div><Label>Email</Label><Input type="email" value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} /></div>
              <div className="col-span-2"><Label>Address</Label><Textarea value={formData.address} onChange={(e) => setFormData({ ...formData, address: e.target.value })} rows={2} /></div>
            </FormSection>
            <FormSection title="Account" cols={3}>
              <div><Label>Category</Label>
                <Select value={formData.category} onValueChange={(v) => setFormData({ ...formData, category: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div><Label>Payment Terms</Label>
                <Select value={formData.paymentTerms} onValueChange={(v) => setFormData({ ...formData, paymentTerms: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{PAYMENT_TERMS.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="col-span-2 sm:col-span-1"><Label>Tax ID</Label><Input value={formData.taxId} onChange={(e) => setFormData({ ...formData, taxId: e.target.value })} /></div>
              <div className="col-span-full"><Label>Notes</Label><Textarea value={formData.notes} onChange={(e) => setFormData({ ...formData, notes: e.target.value })} rows={2} /></div>
            </FormSection>
            <DialogFooter className="gap-2 pt-4">
              <DialogClose asChild><Button type="button" variant="outline"><X className="h-4 w-4 mr-1" />Cancel</Button></DialogClose>
              <Button type="submit" style={{ backgroundColor: '#c84208' }} className="text-white" disabled={saving}><Save className="h-4 w-4 mr-1" />{saving ? 'Saving...' : editing ? 'Update' : 'Add'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Vendors;
