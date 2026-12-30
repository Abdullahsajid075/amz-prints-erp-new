import React, { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useMarkUnsaved } from '@/components/ui/unsaved-guard';
import { useAuth } from '@/context/AuthContext';
import OffsetRateDialog from '@/components/modules/calculator/OffsetRateDialog';
import LineVariations from '@/components/shared/LineVariations';
import ProductPicker from '@/components/shared/ProductPicker';
import ProductQuickCreate from '@/components/shared/ProductQuickCreate';
import { useAuth } from '@/context/AuthContext';
import { vendorsAPI } from '@/services/api';
import { formatCurrency } from '@/utils/helpers';
import { catalogFieldsForOrderLine } from '@/utils/productImage';
import { isServiceItem, tracksInventory } from '@/utils/inventoryTrack';
import { lineChoices } from '@/utils/productOptions';
import { productStock } from '@/utils/purchaseNeeds';
import { SaveJob, UseSavedJob } from '@/components/modules/orders/SavedJobs';
import { emptyMaterial, emptyService, jobTotals, offsetBehind, priceJob } from '@/utils/jobCosting';
import { jobFromTemplate, matchRows, rowsBehind, scaleCosting } from '@/utils/jobTemplates';
import { Calculator, Package, Plus, Printer, Trash2, Wrench } from 'lucide-react';
import { toast } from 'sonner';

const SMALL_SELECT = 'h-8 max-w-full rounded-md border bg-white px-2 text-xs';
const ROW = 'grid grid-cols-[1fr_1fr_1fr_2.25rem] items-start gap-x-2 gap-y-1.5 px-2.5 py-1.5 sm:grid-cols-[minmax(0,1fr)_5.5rem_6.5rem_6.5rem_2.25rem]';
const ADD_VENDOR = '__add__';
const isProduct = (p) => !isServiceItem(p);
/** With no choices given, the price is that of the first variation. */
const priceOf = (product, choiceIds = null) => Number(catalogFieldsForOrderLine(product, null, choiceIds).rate) || 0;
const showCount = (value) => Number((Number(value) || 0).toFixed(2));

function RateHint(product) {
  const rate = priceOf(product);
  return <span className="block text-xs text-gray-600">{rate > 0 ? `${formatCurrency(rate)}${product.unit ? ` / ${product.unit}` : ''}` : 'No rate saved'}</span>;
}

/** The label sits above each box on a phone; a computer has one heading row instead. */
function Cell({ label, className = '', children }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <span className="mb-0.5 block text-[11px] text-gray-600 sm:hidden">{label}</span>
      {children}
    </div>
  );
}

function Num({ label, className = '', onChange, testId, value, inputRef, ...props }) {
  return (
    <Input
      ref={inputRef}
      className={`h-9 bg-white px-2 text-right [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none ${className}`}
      type="number"
      min="0"
      step="any"
      aria-label={label}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      data-testid={testId}
      {...props}
    />
  );
}

/** The saved rate is shown, not typed. Only a product or service without a rate asks for one. */
function Rate({ label, fixed, value, onChange, testId }) {
  return fixed
    ? <p className="flex h-9 items-center text-sm max-md:h-10 sm:justify-end" data-testid={testId}>{formatCurrency(value)}</p>
    : <Num label={label} value={value} onChange={onChange} testId={testId} />;
}

function Section({ icon: Icon, title, columns, empty, children, addLabel, onAdd, addTestId }) {
  return (
    <section className="rounded-lg border border-gray-200 bg-white">
      <div className="hidden grid-cols-[minmax(0,1fr)_5.5rem_6.5rem_6.5rem_2.25rem] items-center gap-2 rounded-t-lg border-b border-gray-200 bg-stone-50 px-2.5 py-1 text-xs text-gray-600 sm:grid">
        <h4 className="flex items-center gap-1.5 text-sm font-semibold text-gray-900"><Icon className="h-4 w-4 text-[#c84208]" />{title}</h4>
        {columns.map((c) => <span key={c} className="text-right">{c}</span>)}
        <span />
      </div>
      <h4 className="flex items-center gap-1.5 rounded-t-lg border-b border-gray-200 bg-stone-50 px-2.5 py-1.5 text-sm font-semibold sm:hidden"><Icon className="h-4 w-4 text-[#c84208]" />{title}</h4>
      <div className="divide-y divide-gray-100">{children}</div>
      {empty && <p className="px-2.5 pt-1.5 text-xs text-gray-600">{empty}</p>}
      <div className="px-1 pb-1">
        <Button type="button" size="sm" variant="ghost" className="h-8 max-md:h-10 text-[#a73206] hover:bg-orange-50 hover:text-[#a73206]" onClick={onAdd} data-testid={addTestId}>
          <Plus className="mr-1 h-4 w-4" />{addLabel}
        </Button>
      </div>
    </section>
  );
}

function StockLine({ material, count, product }) {
  if (!product || !tracksInventory(product)) return null;
  const own = material.unit === 'own';
  const perPack = own ? 1 : Number(material.sheetsPerPack) || 0;
  if (!perPack) return null;
  const onHand = productStock(product, material.variationId) * perPack;
  // What this order already took is no longer in stock, but it is ours to use.
  const usable = (own ? showCount(onHand) : Math.floor(onHand + 1e-4)) + (Number(material.taken) || 0);
  const unit = own ? (product.unit || 'pcs') : 'sheets';
  const short = showCount(count - usable);
  return short > 0
    ? <span className="text-xs font-semibold text-red-700" data-testid="material-short">In stock: {usable} {unit}, {short} short. You can still book the order.</span>
    : <span className="text-xs text-gray-600" data-testid="material-stock">In stock: {usable} {unit}</span>;
}

/** One print job: a note line for the customer, and the products and services that make its price. */
export default function JobCostingEditor({ job, onChange, catalog = [], vendors = [], onVendorAdded, onProductAdded, onProductChanged, setup = {}, testId = 'job' }) {
  const markUnsaved = useMarkUnsaved();
  const { hasFullAccess: isAdmin } = useAuth();
  const listId = useId();
  const noteId = useId();
  const quantityBox = useRef(null);
  const canCalculate = useAuth().canAccessModule('calculator');
  // The offset row being calculated; -1 is a new one.
  const [offsetRow, setOffsetRow] = useState(null);
  const [vendorFor, setVendorFor] = useState(-1);
  const [newVendor, setNewVendor] = useState({ name: '', phone: '' });
  const [savingVendor, setSavingVendor] = useState(false);
  const [creating, setCreating] = useState({ open: false, type: 'Product', index: 0, name: '' });

  const { costing } = job;
  const totals = jobTotals(costing, job.quantity);

  const change = (patch) => {
    markUnsaved?.();
    onChange(priceJob({ ...job, ...patch }));
  };
  const setCosting = (patch) => change({ costing: { ...costing, ...patch } });
  const setMaterial = (index, patch) => setCosting({ materials: costing.materials.map((m, i) => (i === index ? { ...m, ...patch } : m)) });
  const setService = (index, patch) => setCosting({ services: costing.services.map((s, i) => (i === index ? { ...s, ...patch } : s)) });
  const productOf = (id) => catalog.find((p) => String(p.id) === String(id));
  const serviceOf = (service) => (service.productId
    ? productOf(service.productId)
    : catalog.find((p) => isServiceItem(p) && p.name.toLowerCase() === String(service.name).trim().toLowerCase()));

  /** Rate and buying price of a product, for its own unit or for one sheet out of the pack. */
  const pricing = (product, choiceIds, unit, sheetsPerPack) => {
    const known = setup[product.id];
    const own = priceOf(product, choiceIds);
    const packCost = Number(product.costPrice) || known?.packCost || 0;
    if (unit === 'own') return { rate: own, cost: packCost };
    const perPack = Number(sheetsPerPack) || 0;
    return {
      rate: known?.rate || (perPack ? Number((own / perPack).toFixed(2)) : 0),
      cost: perPack ? Number((packCost / perPack).toFixed(4)) : 0,
    };
  };

  const pickMaterial = (index, product, fields = product && catalogFieldsForOrderLine(product)) => {
    const { _key, sheetsPerPiece, scale } = costing.materials[index];
    if (!product) {
      setMaterial(index, { ...emptyMaterial(), _key });
      return;
    }
    setMaterial(index, {
      ...emptyMaterial(),
      _key,
      sheetsPerPiece,
      scale,
      productId: fields.productId,
      variationId: fields.variationId,
      options: fields.options,
      name: fields.name,
      unitLabel: product.unit || 'pcs',
      stocked: tracksInventory(product),
      ...pricing(product, lineChoices(fields), 'own'),
    });
  };

  const setPackSize = (index, value, product) => {
    const material = costing.materials[index];
    setMaterial(index, { sheetsPerPack: value, ...pricing(product, lineChoices(material), 'sheet', value) });
  };

  const pickService = (index, product, fields = product && catalogFieldsForOrderLine(product)) => {
    setService(index, product
      ? { productId: fields.productId, name: fields.name, options: fields.options, rate: fields.rate, offset: undefined, offsetForm: undefined }
      : { productId: '', name: '', options: [], rate: 0, offset: undefined, offsetForm: undefined });
  };

  /** Today's rates for the rows of a saved job; null when the product was deleted. */
  const applySaved = (template, quantity) => {
    if (!catalog.length) {
      toast.error('The product list is still loading. Try again in a moment.');
      return;
    }
    const filled = costing.materials.some((m) => m.productId) || costing.services.some((s) => s.name);
    if (filled && !window.confirm(`Replace the products and services of this job with those of ${template.name}?`)) return;
    const { job: next, gone } = jobFromTemplate(template, { ...job, quantity }, {
      priceMaterial: (m) => {
        const product = productOf(m.productId);
        return product ? pricing(product, lineChoices(m), m.unit === 'own' ? 'own' : 'sheet', m.sheetsPerPack) : null;
      },
      priceService: (s) => {
        const product = serviceOf(s);
        if (!s.productId && !product) return { rate: s.rate };
        return product ? { rate: priceOf(product, lineChoices(s)) } : null;
      },
    });
    change(next);
    if (gone.length) toast.warning(`${gone.join(', ')} is not in the product list any more. Choose something else for it.`);
    // After the list has closed, so the quantity can be typed at once.
    setTimeout(() => { quantityBox.current?.focus(); quantityBox.current?.select(); }, 250);
  };

  const removeRow = (list, index) => setCosting({ [list]: costing[list].filter((_, i) => i !== index) });
  const removeButton = (list, index, label) => (
    <Button type="button" variant="ghost" size="icon" className="h-8 w-9 max-md:h-10" aria-label={label} onClick={() => removeRow(list, index)}>
      <Trash2 className="h-4 w-4 text-red-600" />
    </Button>
  );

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
    <div className="space-y-2" data-testid={testId}>
      <div className="flex flex-wrap gap-2">
        <UseSavedJob quantity={job.quantity} onUse={applySaved} testId={testId} />
        {canCalculate && (
          <Button type="button" size="sm" variant="outline" className="h-9 max-md:h-11 border-orange-300 text-[#a73206] hover:bg-orange-50 hover:text-[#a73206]" onClick={() => setOffsetRow(-1)} data-testid={`${testId}-offset`}>
            <Calculator className="mr-1.5 h-4 w-4" />Offset rate from calculator
          </Button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_6rem_8rem]">
        <div className="col-span-2 sm:col-span-1">
          <Label htmlFor={noteId}>Order note *</Label>
          <Input
            id={noteId}
            className="mt-1 bg-white"
            maxLength={300}
            value={job.name}
            onChange={(e) => change({ name: e.target.value })}
            placeholder="e.g. Customized book printing, 20 pages"
            data-testid={`${testId}-note`}
          />
        </div>
        <div>
          <Label htmlFor={`${noteId}-q`}>Quantity *</Label>
          <Num id={`${noteId}-q`} label="Quantity of items" className="mt-1" value={job.quantity} inputRef={quantityBox} onChange={(quantity) => change({ quantity, costing: scaleCosting(costing, quantity) })} placeholder="e.g. 5" testId={`${testId}-quantity`} />
        </div>
        <div>
          <Label htmlFor={`${noteId}-s`}>Size</Label>
          <Input id={`${noteId}-s`} className="mt-1 bg-white" maxLength={60} value={job.size || ''} onChange={(e) => change({ size: e.target.value })} placeholder="e.g. A4" data-testid={`${testId}-size`} />
        </div>
        <p className="col-span-full flex items-center gap-1.5 text-xs text-gray-600">
          <Printer className="h-3.5 w-3.5 shrink-0" />The note, quantity and size print on the slips. The products and services below do not.
        </p>
        {rowsBehind(job) && (
          <div className="col-span-full flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900" data-testid={`${testId}-rows-behind`}>
            <span>The products and services below are still for {job.savedQuantity}.</span>
            <Button type="button" size="sm" variant="outline" className="h-8 max-md:h-10 border-amber-400 bg-white" onClick={() => change(matchRows(job))}>Change them for {job.quantity}</Button>
          </div>
        )}
      </div>

      <Section
        icon={Package}
        title="Products for the whole job"
        columns={['Quantity', 'Rate', 'Price']}
        empty={!costing.materials.length && 'No product in this job.'}
        addLabel="Add product"
        onAdd={() => setCosting({ materials: [...costing.materials, emptyMaterial()] })}
        addTestId={`${testId}-add-material`}
      >
        {costing.materials.map((material, index) => {
          const row = totals.materials[index];
          const product = productOf(material.productId);
          const own = material.unit === 'own';
          const packKnown = setup[material.productId]?.sheetsPerPack > 0;
          const fixed = !material.productId || (!!product && pricing(product, lineChoices(material), own ? 'own' : 'sheet', material.sheetsPerPack).rate > 0);
          return (
            <div key={material._key} className={ROW} data-testid={`${testId}-material-${index}`}>
              <Cell label="Product" className="col-span-3 sm:col-span-1">
                <ProductPicker
                  catalog={catalog}
                  filterFn={isProduct}
                  value={material.productId}
                  selectedName={material.name}
                  onSelect={(p) => pickMaterial(index, p)}
                  onAddNew={onProductAdded && ((name) => setCreating({ open: true, type: 'Product', index, name }))}
                  renderHint={RateHint}
                  label=""
                  placeholder="Search a product"
                  testId={`${testId}-material-pick-${index}`}
                />
              </Cell>
              <div className="sm:hidden">{removeButton('materials', index, 'Remove product')}</div>
              <Cell label="Quantity"><Num label="Quantity" value={material.sheetsPerPiece} onChange={(v) => setMaterial(index, { sheetsPerPiece: v, scale: undefined })} testId={`${testId}-sheets-${index}`} /></Cell>
              <Cell label="Rate"><Rate label="Rate" fixed={fixed} value={material.rate} onChange={(rate) => setMaterial(index, { rate })} testId={`${testId}-rate-${index}`} /></Cell>
              <Cell label="Price" className="col-span-2 text-right sm:col-span-1"><p className="flex h-8 items-center max-md:h-10 justify-end text-sm font-semibold" data-testid={`${testId}-amount-${index}`}>{formatCurrency(row.amount)}</p></Cell>
              <div className="hidden sm:block">{removeButton('materials', index, 'Remove product')}</div>
              {material.productId && (
                <div className="order-last col-span-full flex empty:hidden flex-wrap items-center gap-x-3 gap-y-1.5">
                  <div className="w-full empty:hidden">
                    <LineVariations product={product} line={material} onChange={(fields, changed) => pickMaterial(index, changed, fields)} onProductChanged={onProductChanged} catalog={catalog} testId={`${testId}-material-options-${index}`} />
                  </div>
                  {!own && !packKnown && (
                    <label className="flex items-center gap-1.5 text-xs">
                      Sheets in 1 {product?.unit || 'pack'} *
                      <Num label="Sheets in 1 pack" className="!h-8 w-20" value={material.sheetsPerPack} onChange={(v) => setPackSize(index, v, product)} testId={`${testId}-pack-${index}`} />
                    </label>
                  )}
                  <StockLine material={material} count={row.sheets} product={product} />
                </div>
              )}
            </div>
          );
        })}
      </Section>

      <Section
        icon={Wrench}
        title="Services"
        columns={['Quantity', 'Charge', 'Price']}
        empty={!costing.services.length && 'Binding, designing or other work, if this job has any.'}
        addLabel="Add service"
        onAdd={() => setCosting({ services: [...costing.services, emptyService()] })}
        addTestId={`${testId}-add-service`}
      >
        {costing.services.map((service, index) => {
          const row = totals.services[index];
          const product = serviceOf(service);
          return (
            <div key={service._key} className={ROW} data-testid={`${testId}-service-${index}`}>
              <Cell label="Service" className="col-span-3 sm:col-span-1">
                <ProductPicker
                  catalog={catalog}
                  filterFn={isServiceItem}
                  value={product?.id || ''}
                  selectedName={service.name}
                  onSelect={(p) => pickService(index, p)}
                  onAddNew={onProductAdded && ((name) => setCreating({ open: true, type: 'Service', index, name }))}
                  addNewLabel="Add new service"
                  renderHint={RateHint}
                  label=""
                  placeholder="Search a service"
                  testId={`${testId}-service-pick-${index}`}
                />
              </Cell>
              <div className="sm:hidden">{removeButton('services', index, 'Remove service')}</div>
              <Cell label="Quantity"><Num label="Quantity" value={service.quantity} onChange={(quantity) => setService(index, { quantity, scale: undefined })} testId={`${testId}-service-quantity-${index}`} /></Cell>
              <Cell label="Charge"><Rate label="Charge" fixed={!service.name || (!!product && priceOf(product, lineChoices(service)) > 0)} value={service.rate} onChange={(rate) => setService(index, { rate, ...(service.offset ? { offset: { ...service.offset, per: Number(job.quantity) || service.offset.per } } : {}) })} testId={`${testId}-service-rate-${index}`} /></Cell>
              <Cell label="Price" className="col-span-2 text-right sm:col-span-1"><p className="flex h-8 items-center max-md:h-10 justify-end text-sm font-semibold">{formatCurrency(row.amount)}</p></Cell>
              <div className="hidden sm:block">{removeButton('services', index, 'Remove service')}</div>
              {service.offset && (
                <div className={`order-last col-span-full flex flex-wrap items-center gap-2 text-xs ${offsetBehind(service, job) ? 'rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-amber-900' : 'text-gray-600'}`} data-testid={`${testId}-offset-row-${index}`}>
                  <span>{offsetBehind(service, job) ? `This rate is for ${service.offset.per}, not ${job.quantity}. Calculate it again or type the rate.` : 'Rate from the calculator'}</span>
                  {canCalculate && <Button type="button" size="sm" variant="outline" className="h-8 max-md:h-10 bg-white" onClick={() => setOffsetRow(index)} data-testid={`${testId}-offset-again-${index}`}><Calculator className="mr-1 h-3.5 w-3.5" />Calculate again</Button>}
                </div>
              )}
              {service.name && (
                <div className="order-last col-span-full flex empty:hidden flex-wrap items-center gap-x-3 gap-y-1.5">
                  <div className="w-full empty:hidden">
                    <LineVariations product={product} line={service} onChange={(fields, changed) => pickService(index, changed, fields)} onProductChanged={onProductChanged} catalog={catalog} testId={`${testId}-service-options-${index}`} />
                  </div>
                  <select className={SMALL_SELECT} aria-label="Who does it" value={service.outside ? String(service.vendorId) : ''} onChange={(e) => pickVendor(index, e.target.value)} data-testid={`${testId}-service-vendor-${index}`}>
                    <option value="">Done by us</option>
                    <optgroup label="Done by a vendor">
                      {service.outside && !vendors.some((v) => String(v.id) === String(service.vendorId)) && (
                        <option value={String(service.vendorId)}>{service.vendorName || 'Vendor'}</option>
                      )}
                      {vendors.map((v) => <option key={v.id} value={String(v.id)}>{v.name}</option>)}
                      <option value={ADD_VENDOR}>+ Add new vendor</option>
                    </optgroup>
                  </select>
                  {service.outside && (
                    <label className="flex items-center gap-1.5 text-xs">
                      Vendor takes, for 1
                      <Num label="Vendor takes, for 1" className="!h-8 w-24" value={service.vendorRate} onChange={(vendorRate) => setService(index, { vendorRate })} testId={`${testId}-vendor-rate-${index}`} />
                    </label>
                  )}
                  {row.vendorTotal > 0 && <span className="text-xs text-gray-600">Vendor bill {formatCurrency(row.vendorTotal)}</span>}
                </div>
              )}
            </div>
          );
        })}
      </Section>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-[#FFF6ED] px-2.5 py-2">
        <div className="text-xs text-gray-600">
          {isAdmin && totals.ownCost > 0 && (
            <p>Admin only: our cost {formatCurrency(totals.ownCost)}, profit <strong className={totals.profit < 0 ? 'text-red-700' : 'text-emerald-700'} data-testid={`${testId}-profit`}>{formatCurrency(totals.profit)}</strong>{totals.costMissing && ' (some buying prices are not entered)'}</p>
          )}
          {totals.hasFinal ? (
            <p>Total typed earlier. Added up: {formatCurrency(totals.calculated)}. <button type="button" className="font-semibold text-[#a73206] underline" onClick={() => setCosting({ finalPrice: null })}>Use this total</button></p>
          ) : totals.discount > 0 && <p>Before discount: {formatCurrency(totals.calculated)}</p>}
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-x-5 gap-y-1">
          {!totals.hasFinal && (
            <label className="flex items-center gap-2 text-sm">
              Discount (Rs)
              <Num label="Discount in rupees" className="w-24" value={costing.discount || ''} onChange={(discount) => setCosting({ discount })} placeholder="0" testId={`${testId}-discount`} />
            </label>
          )}
          <span className="flex items-center gap-3">
            <span className="text-sm font-semibold">Job total</span>
            <strong className="text-lg text-[#a73206]" data-testid={`${testId}-total`}>{formatCurrency(totals.price)}</strong>
          </span>
        </div>
      </div>

      <SaveJob job={job} testId={testId} />

      {offsetRow !== null && (
        <OffsetRateDialog job={job} index={offsetRow} onClose={() => setOffsetRow(null)} onUse={(next) => { markUnsaved?.(); onChange(next); setOffsetRow(null); }} />
      )}

      <ProductQuickCreate
        open={creating.open}
        initialName={creating.name}
        initialType={creating.type}
        onOpenChange={(open) => setCreating((c) => ({ ...c, open }))}
        onCreated={(created) => {
          onProductAdded?.(created);
          if (isServiceItem(created)) {
            if (creating.type === 'Service') pickService(creating.index, created);
          } else if (creating.type === 'Product') pickMaterial(creating.index, created);
        }}
      />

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
