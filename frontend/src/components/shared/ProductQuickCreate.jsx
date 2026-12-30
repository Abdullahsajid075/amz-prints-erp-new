import React, { useEffect, useState } from 'react';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import NoProfitNote from '@/components/shared/NoProfitNote';
import { useAuth } from '@/context/AuthContext';
import { productsAPI, settingsAPI } from '@/services/api';
import { clearGasCache } from '@/services/gasClient';
import { mergeInventorySettings } from '@/utils/moduleSettings';
import { toast } from 'sonner';

const empty = {
  name: '',
  category: '',
  material: '',
  costPrice: '',
  basePrice: '',
  stock: 0,
  description: '',
  productType: 'Product',
};

export default function ProductQuickCreate({
  open,
  onOpenChange,
  onCreated,
  accent = '#c84208',
  initialName = '',
  initialType = 'Product',
}) {
  const { hasFullAccess: isAdmin } = useAuth();
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [options, setOptions] = useState({ categories: [], materials: [] });

  useEffect(() => {
    if (!open) return;
    setForm({ ...empty, name: initialName || '', productType: initialType });
    settingsAPI.get().then((res) => {
      const inv = mergeInventorySettings(res.data || {});
      setOptions({
        categories: inv.categories || [],
        materials: inv.materials || [],
      });
    }).catch(() => {});
  }, [open, initialName, initialType]);

  const save = async () => {
    if (!String(form.name || '').trim()) {
      toast.error('Product name is required');
      return;
    }
    if (!(Number(form.basePrice) > 0)) {
      toast.error('Enter the sale price: what the customer pays');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        productType: form.productType || 'Product',
        category: form.category || '',
        material: form.material || '',
        basePrice: Number(form.basePrice) || 0,
        rate: Number(form.basePrice) || 0,
        ...(Number(form.costPrice) > 0 ? { costPrice: Number(form.costPrice) } : {}),
        stock: 0,
        trackInventory: form.productType !== 'Service',
        description: form.description || '',
        active: true,
        variations: [],
      };
      const res = await productsAPI.create(payload);
      const created = res.data || payload;
      clearGasCache();
      toast.success('Product added — returning to the previous form');
      onCreated?.(created);
      onOpenChange?.(false);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not add product');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-testid="quick-product-dialog">
        <DialogHeader>
          <DialogTitle>Add product</DialogTitle>
          <DialogDescription>Saved to the catalog. Your current form stays as-is.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Name *</Label>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <Label>Type</Label>
              <select className="mt-1 h-10 w-full rounded-md border px-3 text-sm" value={form.productType} onChange={(e) => setForm({ ...form, productType: e.target.value })}>
                <option value="Product">Product</option>
                <option value="Service">Service</option>
              </select>
            </div>
            <div>
              <Label>Category</Label>
              <select className="mt-1 h-10 w-full rounded-md border px-3 text-sm" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="">Select</option>
                {options.categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <Label>Material</Label>
              <select className="mt-1 h-10 w-full rounded-md border px-3 text-sm" value={form.material} onChange={(e) => setForm({ ...form, material: e.target.value })}>
                <option value="">Select</option>
                {options.materials.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            {isAdmin && <div>
              <Label htmlFor="quick-cost">{form.productType === 'Service' ? 'Your cost (Rs)' : 'Purchase price (Rs)'}</Label>
              <Input id="quick-cost" type="number" min="0" step="0.01" value={form.costPrice} onChange={(e) => setForm({ ...form, costPrice: e.target.value })} data-testid="quick-product-cost" />
              <p className="mt-1 text-[11px] text-slate-600">What you buy it for. Never billed.</p>
            </div>}
            <div>
              <Label htmlFor="quick-sale">Sale price (Rs) *</Label>
              <Input id="quick-sale" type="number" min="0" step="0.01" value={form.basePrice} onChange={(e) => setForm({ ...form, basePrice: e.target.value })} data-testid="quick-product-sale" />
              <p className="mt-1 text-[11px] text-slate-600">What the customer pays.</p>
            </div>
            <NoProfitNote product={form} rate={form.basePrice} className="col-span-2" />
            {form.productType !== 'Service' ? (
              <div className="col-span-2 rounded-md border border-dashed bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                On-hand starts at 0. Quantity increases when a purchase is received.
              </div>
            ) : null}
          </div>
          <div>
            <Label>Description</Label>
            <Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
        </div>
        <DialogFooter>
          <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
          <Button className="text-white" style={{ backgroundColor: accent }} disabled={saving} onClick={save} data-testid="save-quick-product">
            {saving ? 'Saving…' : 'Save product'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
