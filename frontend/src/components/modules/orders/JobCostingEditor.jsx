import React, { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useMarkUnsaved } from '@/components/ui/unsaved-guard';
import ProductPicker from '@/components/shared/ProductPicker';
import { vendorsAPI } from '@/services/api';
import { formatCurrency } from '@/utils/helpers';
import { isServiceItem, tracksInventory } from '@/utils/inventoryTrack';
import { productStock } from '@/utils/purchaseNeeds';
import { COMMON_SERVICES, SERVICE_BASES, emptyMaterial, emptyService, jobTotals, priceJob } from '@/utils/jobCosting';
import { Eye, Layers, Lock, Plus, Trash2, Wrench } from 'lucide-react';
import { toast } from 'sonner';

const isMaterial = (p) => !isServiceItem(p) && tracksInventory(p);
const SELECT = 'h-9 w-full rounded-md border bg-white px-2 text-sm';
const ADD_VENDOR = '__add__';

function Num({ label, value, onChange, testId, ...props }) {
  const id = useId();
  return (
    <div>
      <Label className="text-xs" htmlFor={id}>{label}</Label>
      <Input
        id={id}
        className="bg-white h-9"
        type="number"
        min="0"
        step="any"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        data-testid={testId}
        {...props}
      />
    </div>
  );
}

function StockLine({ material, sheets, product }) {
  const perPack = Number(material.sheetsPerPack) || 0;
  if (!product || !perPack) return null;
  const packs = productStock(product, material.variationId);
  // Sheets this order already took are no longer in stock, but they are ours to use.
  const usable = Math.floor(packs * perPack + 1e-4) + (Number(material.taken) || 0);
  const short = sheets - usable;
  if (short > 0) {
    return (
      <p className="text-xs font-semibold text-red-700" data-testid="material-short">
        Only {usable} sheets available, {short} short. The order can be booked; it shows in Acknowledgments until you buy more.
      </p>
    );
  }
  return (
    <p className="text-xs text-emerald-700" data-testid="material-stock">
      {usable} sheets available{sheets ? `, ${usable - sheets} left after this job` : ''}
    </p>
  );
}

/** One custom job: the note for the customer, and the costing only staff see. */
export default function JobCostingEditor({ job, onChange, catalog = [], vendors = [], onVendorAdded, setup = {}, testId = 'job' }) {
  const markUnsaved = useMarkUnsaved();
  const listId = useId();
  const noteId = useId();
  const sizeId = useId();
  const detailsId = useId();
  const [vendorFor, setVendorFor] = useState(-1);
  const [newVendor, setNewVendor] = useState({ name: '', phone: '' });
  const [savingVendor, setSavingVendor] = useState(false);

  const { costing } = job;
  const totals = jobTotals(costing, job.quantity);
  const serviceCatalog = catalog.filter(isServiceItem);
  const serviceNames = [...new Set([...COMMON_SERVICES, ...serviceCatalog.map((p) => p.name)])];

  const change = (patch) => {
    markUnsaved?.();
    onChange(priceJob({ ...job, ...patch }));
  };
  const setCosting = (patch) => change({ costing: { ...costing, ...patch } });
  const setMaterial = (index, patch) => setCosting({ materials: costing.materials.map((m, i) => (i === index ? { ...m, ...patch } : m)) });
  const setService = (index, patch) => setCosting({ services: costing.services.map((s, i) => (i === index ? { ...s, ...patch } : s)) });
  const productOf = (id) => catalog.find((p) => String(p.id) === String(id));

  const pickMaterial = (index, product) => {
    if (!product) {
      setMaterial(index, { ...emptyMaterial(), _key: costing.materials[index]._key });
      return;
    }
    const known = setup[product.id];
    setMaterial(index, {
      productId: product.id,
      variationId: '',
      name: product.name,
      taken: 0,
      sheetsPerPack: known?.sheetsPerPack ?? '',
      rate: known?.rate ?? 0,
      cost: known ? Number((known.packCost / known.sheetsPerPack).toFixed(4)) : 0,
      rateTyped: Boolean(known),
    });
  };

  const setPackSize = (index, value) => {
    const material = costing.materials[index];
    const product = productOf(material.productId);
    const packPrice = Number(product?.effectivePrice || product?.basePrice) || 0;
    // Until a rate is typed, split the pack price over its sheets.
    const rate = !material.rateTyped && Number(value) > 0 ? Number((packPrice / Number(value)).toFixed(2)) : material.rate;
    setMaterial(index, { sheetsPerPack: value, rate });
  };

  const nameService = (index, name) => {
    const known = serviceCatalog.find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
    const service = costing.services[index];
    const price = Number(known?.effectivePrice || known?.basePrice) || 0;
    setService(index, { name, ...(price && !Number(service.rate) ? { rate: price } : {}) });
  };

  const pickVendor = (index, value) => {
    if (value === ADD_VENDOR) {
      setNewVendor({ name: '', phone: '' });
      setVendorFor(index);
      return;
    }
    const vendor = vendors.find((v) => String(v.id) === value);
    setService(index, vendor
      ? { outside: true, vendorId: vendor.id, vendorName: vendor.name }
      : { outside: false, vendorId: '', vendorName: '', vendorRate: 0 });
  };

  const saveVendor = async () => {
    if (!newVendor.name.trim()) {
      toast.error('Write the vendor name');
      return;
    }
    setSavingVendor(true);
    try {
      const { data } = await vendorsAPI.create({ name: newVendor.name.trim(), phone: newVendor.phone.trim() });
      onVendorAdded?.(data);
      setService(vendorFor, { outside: true, vendorId: data.id, vendorName: data.name });
      setVendorFor(-1);
      toast.success('Vendor added');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not add the vendor');
    } finally {
      setSavingVendor(false);
    }
  };

  return (
    <div className="space-y-3" data-testid={testId}>
      <div className="space-y-2">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800"><Eye className="h-3.5 w-3.5" />Customer sees this</p>
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
          <div className="col-span-2 sm:col-span-4">
            <Label className="text-xs" htmlFor={noteId}>Note *</Label>
            <Input id={noteId} className="bg-white h-9" value={job.name} onChange={(e) => change({ name: e.target.value })} placeholder="e.g. Customized book printing" data-testid={`${testId}-note`} />
          </div>
          <div>
            <Label className="text-xs" htmlFor={sizeId}>Size</Label>
            <Input id={sizeId} className="bg-white h-9" value={job.size || ''} onChange={(e) => change({ size: e.target.value })} placeholder="A4" />
          </div>
          <Num label="Quantity *" value={job.quantity} onChange={(quantity) => change({ quantity })} testId={`${testId}-quantity`} />
          <div className="col-span-2 sm:col-span-6">
            <Label className="text-xs" htmlFor={detailsId}>Details</Label>
            <Textarea id={detailsId} className="bg-white min-h-[52px]" value={job.notes || ''} onChange={(e) => change({ notes: e.target.value })} placeholder="Pages, colour, type of binding…" />
          </div>
        </div>
      </div>

      <div className="space-y-3 rounded-xl border border-orange-100 bg-[#FFF9F3] p-3" data-testid={`${testId}-costing`}>
        <p className="flex items-center gap-1.5 text-xs font-semibold text-[#a73206]"><Lock className="h-3.5 w-3.5" />Only staff see this</p>

        <section className="space-y-2">
          <h4 className="flex items-center gap-1.5 text-sm font-semibold"><Layers className="h-4 w-4 text-[#c84208]" />Paper and material</h4>
          {costing.materials.map((material, index) => {
            const row = totals.materials[index];
            const product = productOf(material.productId);
            const variations = Array.isArray(product?.variations) ? product.variations : [];
            return (
              <div key={material._key} className="space-y-1.5 rounded-lg border border-gray-100 bg-white p-2.5" data-testid={`${testId}-material-${index}`}>
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <ProductPicker
                      catalog={catalog}
                      filterFn={isMaterial}
                      value={material.productId}
                      selectedName={material.name}
                      onSelect={(p) => pickMaterial(index, p)}
                      label="From inventory"
                      placeholder="Search paper, e.g. photo paper 200g"
                      testId={`${testId}-material-pick-${index}`}
                    />
                  </div>
                  <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label="Remove material" onClick={() => setCosting({ materials: costing.materials.filter((_, i) => i !== index) })}>
                    <Trash2 className="h-4 w-4 text-red-600" />
                  </Button>
                </div>
                {variations.length > 0 && (
                  <select className={SELECT} aria-label="Variation" value={material.variationId || ''} onChange={(e) => setMaterial(index, { variationId: e.target.value, taken: 0 })}>
                    <option value="">Select variation</option>
                    {variations.map((v) => (
                      <option key={v.id} value={v.id}>{v.name || [v.size, v.color, v.material].filter(Boolean).join(' / ') || v.sku}</option>
                    ))}
                  </select>
                )}
                {material.productId && (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      <Num label="Sheets in 1 pack *" value={material.sheetsPerPack} onChange={(v) => setPackSize(index, v)} placeholder="100" testId={`${testId}-pack-${index}`} />
                      <Num label="Sheets per piece *" value={material.sheetsPerPiece} onChange={(v) => setMaterial(index, { sheetsPerPiece: v })} placeholder="20" testId={`${testId}-sheets-${index}`} />
                      <Num label="Extra (waste)" value={material.extraSheets} onChange={(v) => setMaterial(index, { extraSheets: v })} placeholder="0" />
                      <Num label="Charge per sheet" value={material.rate} onChange={(v) => setMaterial(index, { rate: v, rateTyped: true })} testId={`${testId}-rate-${index}`} />
                      <Num label="Our cost per sheet" value={material.cost} onChange={(v) => setMaterial(index, { cost: v })} />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <StockLine material={material} sheets={row.sheets} product={product} />
                      <p className="ml-auto text-sm">{row.sheets} sheets = <strong>{formatCurrency(row.amount)}</strong></p>
                    </div>
                  </>
                )}
              </div>
            );
          })}
          <Button type="button" size="sm" variant="outline" className="bg-white" onClick={() => setCosting({ materials: [...costing.materials, emptyMaterial()] })} data-testid={`${testId}-add-material`}>
            <Plus className="h-4 w-4 mr-1" />Add material
          </Button>
        </section>

        <section className="space-y-2">
          <h4 className="flex items-center gap-1.5 text-sm font-semibold"><Wrench className="h-4 w-4 text-[#c84208]" />Services</h4>
          <datalist id={listId}>{serviceNames.map((name) => <option key={name} value={name} />)}</datalist>
          {costing.services.map((service, index) => {
            const row = totals.services[index];
            return (
              <div key={service._key} className="space-y-1.5 rounded-lg border border-gray-100 bg-white p-2.5" data-testid={`${testId}-service-${index}`}>
                <div className="grid grid-cols-[1fr_1fr_2.25rem] sm:grid-cols-[1.4fr_0.8fr_1fr_2.25rem] gap-2">
                  <div className="col-span-2 sm:col-span-1">
                    <Label className="text-xs" htmlFor={`${listId}-n${index}`}>Service</Label>
                    <Input id={`${listId}-n${index}`} list={listId} className="bg-white h-9" value={service.name} onChange={(e) => nameService(index, e.target.value)} placeholder="Printing, binding, designing…" data-testid={`${testId}-service-name-${index}`} />
                  </div>
                  <div className="order-1 sm:order-none">
                    <Num label="Charge" value={service.rate} onChange={(rate) => setService(index, { rate })} testId={`${testId}-service-rate-${index}`} />
                  </div>
                  <div className="order-1 col-span-2 sm:order-none sm:col-span-1">
                    <Label className="text-xs" htmlFor={`${listId}-b${index}`}>Counted</Label>
                    <select id={`${listId}-b${index}`} className={SELECT} value={service.basis} onChange={(e) => setService(index, { basis: e.target.value })} data-testid={`${testId}-service-basis-${index}`}>
                      {SERVICE_BASES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
                    </select>
                  </div>
                  <Button type="button" variant="ghost" size="icon" className="h-9 w-9 self-end" aria-label="Remove service" onClick={() => setCosting({ services: costing.services.filter((_, i) => i !== index) })}>
                    <Trash2 className="h-4 w-4 text-red-600" />
                  </Button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-[1.4fr_0.8fr_1fr_2.25rem] items-end gap-2">
                  <div className="col-span-2 sm:col-span-1">
                    <Label className="text-xs" htmlFor={`${listId}-v${index}`}>Who does it</Label>
                    <select id={`${listId}-v${index}`} className={SELECT} value={service.outside ? String(service.vendorId) : ''} onChange={(e) => pickVendor(index, e.target.value)} data-testid={`${testId}-service-vendor-${index}`}>
                      <option value="">We do it ourselves (cost 0)</option>
                      <optgroup label="Outside vendor">
                        {service.outside && !vendors.some((v) => String(v.id) === String(service.vendorId)) && (
                          <option value={String(service.vendorId)}>{service.vendorName || 'Vendor'}</option>
                        )}
                        {vendors.map((v) => <option key={v.id} value={String(v.id)}>{v.name}</option>)}
                        <option value={ADD_VENDOR}>+ Add new vendor</option>
                      </optgroup>
                    </select>
                  </div>
                  {service.outside && (
                    <Num label={`Vendor takes (${SERVICE_BASES.find((b) => b.value === service.basis)?.label})`} value={service.vendorRate} onChange={(vendorRate) => setService(index, { vendorRate })} testId={`${testId}-vendor-rate-${index}`} />
                  )}
                  <p className="col-span-full text-right text-sm sm:col-span-2 sm:col-end-[-1] sm:whitespace-nowrap sm:pb-2">
                    {service.outside && <span className="mr-2 text-xs text-gray-500">Vendor bill {formatCurrency(row.vendorTotal)}</span>}
                    <strong>{formatCurrency(row.amount)}</strong>
                  </p>
                </div>
              </div>
            );
          })}
          <Button type="button" size="sm" variant="outline" className="bg-white" onClick={() => setCosting({ services: [...costing.services, emptyService()] })} data-testid={`${testId}-add-service`}>
            <Plus className="h-4 w-4 mr-1" />Add service
          </Button>
        </section>

        <section className="grid gap-3 border-t border-orange-100 pt-3 sm:grid-cols-2">
          <dl className="space-y-1 text-sm">
            {[['Material', totals.materialAmount], ['Services', totals.serviceAmount]].map(([label, value]) => (
              <div key={label} className="flex justify-between"><dt className="text-gray-600">{label}</dt><dd>{formatCurrency(value)}</dd></div>
            ))}
            <div className="flex justify-between border-t border-orange-100 pt-1 font-semibold"><dt>Calculated price</dt><dd data-testid={`${testId}-calculated`}>{formatCurrency(totals.calculated)}</dd></div>
            <div className="flex justify-between text-gray-600"><dt>Our cost (material + vendors)</dt><dd>{formatCurrency(totals.ownCost)}</dd></div>
            <div className={`flex justify-between font-semibold ${totals.profit < 0 ? 'text-red-700' : 'text-emerald-700'}`}><dt>Profit</dt><dd data-testid={`${testId}-profit`}>{formatCurrency(totals.profit)}</dd></div>
            {totals.costMissing && <p className="text-xs text-amber-800">Enter our cost per sheet to see the real profit.</p>}
          </dl>
          <div>
            <Num
              label="Final price for the customer"
              value={totals.hasFinal ? costing.finalPrice : totals.calculated}
              onChange={(value) => setCosting({ finalPrice: value })}
              testId={`${testId}-final`}
              style={{ fontWeight: 700 }}
            />
            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-gray-600">
              {Number(job.quantity) > 0 && <span>{formatCurrency(job.rate)} per piece</span>}
              {totals.hasFinal && totals.price !== totals.calculated && (
                <button type="button" className="font-semibold text-[#a73206] underline" onClick={() => setCosting({ finalPrice: null })}>Use the calculated price</button>
              )}
            </p>
          </div>
        </section>
      </div>

      <Dialog open={vendorFor >= 0} onOpenChange={(open) => { if (!open) setVendorFor(-1); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Add vendor</DialogTitle>
            <DialogDescription>Saved in Vendors, then selected for this service.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div><Label htmlFor={`${listId}-vn`}>Name</Label><Input id={`${listId}-vn`} value={newVendor.name} onChange={(e) => setNewVendor((v) => ({ ...v, name: e.target.value }))} /></div>
            <div><Label htmlFor={`${listId}-vp`}>Phone</Label><Input id={`${listId}-vp`} value={newVendor.phone} onChange={(e) => setNewVendor((v) => ({ ...v, phone: e.target.value }))} /></div>
          </div>
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
            <Button type="button" className="text-white" style={{ backgroundColor: '#c84208' }} disabled={savingVendor} onClick={saveVendor}>{savingVendor ? 'Saving…' : 'Save vendor'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
