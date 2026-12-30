import React, { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DialogClose, DialogFooter } from '@/components/ui/dialog';
import { FormSection } from '@/components/ui/form-section';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/context/AuthContext';
import { useMarkUnsaved } from '@/components/ui/unsaved-guard';
import { Textarea } from '@/components/ui/textarea';
import ProductOptionPicker from '@/components/shared/ProductOptionPicker';
import { formatCurrency } from '@/utils/helpers';
import { basePrice, defaultChoices, groupsForSave, priceChoices } from '@/utils/productOptions';
import { productImagesList, productMediaKind, MAX_PRODUCT_IMAGES } from '@/utils/productImage';
import { Plus, Save } from 'lucide-react';
import { toast } from 'sonner';
import VariationsEditor from './VariationsEditor';

const UNITS = [['per piece', 'Per piece'], ['per sq ft', 'Per sq ft'], ['per sq meter', 'Per sq meter'], ['per 100', 'Per 100'], ['per 1000', 'Per 1000']];

function Money({ id, label, hint, ...props }) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-500">Rs</span>
        <Input id={id} type="number" min="0" step="0.01" className="pl-9 text-base font-semibold tabular-nums md:text-base" {...props} />
      </div>
      {hint && <p className="mt-1 text-xs text-gray-600">{hint}</p>}
    </div>
  );
}

function Toggle({ id, label, hint, ...props }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <div>
        <Label htmlFor={id} className="text-sm font-semibold">{label}</Label>
        <p className="text-xs text-gray-600">{hint}</p>
      </div>
      <Switch id={id} {...props} />
    </div>
  );
}

/** What the customer sees first: the first variation's price, or the price above when there are none. */
function Preview({ form }) {
  const groups = useMemo(() => groupsForSave((form.optionGroups || []).filter((g) => g.name.trim())).filter((g) => g.choices.length), [form.optionGroups]);
  const [chosen, setChosen] = useState(null);
  const valid = (ids) => ids.filter((id) => groups.some((g) => g.choices.some((c) => c.id === id)));
  const ids = [...new Set([
    ...valid(chosen || []),
    ...groups.filter((g) => g.required && !g.choices.some((c) => (chosen || []).includes(c.id))).flatMap((g) => defaultChoices([g])),
  ])];
  if (!groups.length) return null;
  return (
    <div className="mt-1 rounded-xl border border-orange-200 bg-[#fff8f2] p-3" data-testid="variation-preview">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <p className="text-sm font-semibold text-gray-700">Try it: this is how a customer chooses</p>
        <p className="font-display text-xl font-extrabold tabular-nums text-[#a73206]" data-testid="preview-price">{formatCurrency(priceChoices(basePrice(form), groups, ids))}</p>
      </div>
      <ProductOptionPicker groups={groups} value={ids} onChange={setChosen} testId="preview" />
    </div>
  );
}

export default function ProductForm({ form, onChange, editing, products = [], catalogOptions, allowManualStock, isReady, saving, onSubmit }) {
  const markUnsaved = useMarkUnsaved();
  const { hasFullAccess: isAdmin } = useAuth();
  const isService = String(form.productType || '').toLowerCase() === 'service';
  const [links, setLinks] = useState(() => Math.max(2, (form.mediaLinks || []).length));
  const set = (field) => (event) => onChange({ [field]: event.target.value });
  const tracked = !isService && form.trackInventory !== false;
  const groups = form.optionGroups || [];

  const sale = Number(form.basePrice) || 0;
  const discount = Number(form.salePrice) || 0;
  const costQuantity = isService ? 1 : Number(form.costQuantity) || 1;
  const cost = (Number(form.costPrice) || 0) / costQuantity;
  const starting = priceChoices(basePrice(form), groups, defaultChoices(groups));
  const most = priceChoices(basePrice(form), groups, groups.flatMap((group) => {
    if (group.type === 'check') return group.choices.map((choice) => choice.id);
    return [...group.choices].sort((a, b) => Number(b.price) - Number(a.price)).slice(0, 1).map((choice) => choice.id);
  }));
  const profit = starting - cost;
  const unit = isService ? '' : ` ${form.unit || 'per piece'}`;
  const ready = isReady({ ...form, images: form.mediaLinks?.some(Boolean) ? form.mediaLinks : form.images });

  const setType = (productType) => {
    markUnsaved?.();
    onChange({
    productType,
    category: productType === 'Service' ? (form.category || 'Services') : form.category,
    unit: productType === 'Service' ? 'service' : (form.unit && form.unit !== 'service' ? form.unit : 'per piece'),
    trackInventory: productType !== 'Service',
    });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <FormSection title="Basic details">
        <div role="group" aria-label="Type" className="flex w-fit rounded-lg bg-stone-100 p-0.5">
          {['Product', 'Service'].map((type) => (
            <button key={type} type="button" aria-pressed={isService === (type === 'Service')} onClick={() => setType(type)} data-testid={`product-type-${type.toLowerCase()}`}
              className={`rounded-md px-4 py-1.5 text-sm font-semibold ${isService === (type === 'Service') ? 'bg-white text-[#a73206] shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}>
              {type}
            </button>
          ))}
        </div>
        <Label htmlFor="name">{isService ? 'Service name *' : 'Product name *'}</Label>
        <Input id="name" className="text-base font-semibold md:text-base" value={form.name} onChange={set('name')} required data-testid="product-name-input" />
        {!isService && (
          <div className="mt-1 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="col-span-2 sm:col-span-1">
              <Label>Category</Label>
              <Select value={form.category || undefined} onValueChange={(category) => onChange({ category })}>
                <SelectTrigger className="mt-1" data-testid="product-category-select"><SelectValue placeholder="Category" /></SelectTrigger>
                <SelectContent>{catalogOptions.categories.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label>Material</Label>
              <Select value={form.material || undefined} onValueChange={(material) => onChange({ material })}>
                <SelectTrigger className="mt-1"><SelectValue placeholder="Material" /></SelectTrigger>
                <SelectContent>{catalogOptions.materials.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="size">Size</Label>
              <Input id="size" className="mt-1" value={form.size} onChange={set('size')} placeholder="Such as A4" />
            </div>
          </div>
        )}
      </FormSection>

      {isAdmin && <FormSection title={isService ? 'Your cost' : 'Purchase'} data-testid="purchase-section"
        hint={isService ? 'What this service costs you, if anything. Customers never see it.' : 'What you buy it for. Customers never see it. It updates by itself when a purchase is received, and the sale price stays as it is.'}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {!isService && (
            <div>
              <Label htmlFor="costQuantity">Quantity bought</Label>
              <Input id="costQuantity" type="number" min="0.001" step="any" value={form.costQuantity} onChange={set('costQuantity')} data-testid="product-cost-quantity-input" />
            </div>
          )}
          <Money id="costPrice" label={isService ? 'Cost' : 'Price for that quantity'} value={form.costPrice} onChange={set('costPrice')} data-testid="product-cost-input" />
        </div>
        {cost > 0 && costQuantity !== 1 && <p className="mt-1 text-sm text-gray-700" data-testid="unit-cost">Purchase price is <b className="tabular-nums">{formatCurrency(cost)}</b>{unit}.</p>}
      </FormSection>}

      <FormSection title="Sale" data-testid="price-section">
        <div className="grid gap-3 sm:grid-cols-3">
          <Money id="basePrice" label="Sale price *" hint="What customers normally pay." value={form.basePrice} onChange={(event) => onChange({ basePrice: parseFloat(event.target.value) || 0 })} required data-testid="product-price-input" />
          <Money id="salePrice" label="Discount price" value={form.salePrice} onChange={set('salePrice')} placeholder="None"
            hint={discount > 0 && discount >= sale ? 'This is not less than the sale price.' : 'Leave blank for no discount.'} data-testid="product-sale-price-input" />
        </div>
        {!isService && (
          <div className="mt-1 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div>
              <Label>Price is for</Label>
              <Select value={form.unit || 'per piece'} onValueChange={(value) => onChange({ unit: value })}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>{UNITS.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="minQuantity">Minimum quantity</Label>
              <Input id="minQuantity" className="mt-1" type="number" min="1" step="1" value={form.minQuantity} onChange={(event) => onChange({ minQuantity: Math.max(1, parseInt(event.target.value, 10) || 1) })} />
            </div>
          </div>
        )}
        {starting > 0 ? (
          <p className="mt-1 rounded-lg bg-stone-50 px-3 py-2 text-sm text-gray-700" data-testid="price-summary">
            Customer pays <b className="tabular-nums">{formatCurrency(starting)}</b>{unit}{groups.length ? ' with the first variation' : ''}{most > starting && <>, up to <b className="tabular-nums">{formatCurrency(most)}</b> with the most expensive choices</>}.
            {cost > 0 && <> {profit > 0 ? 'Your profit is' : 'It does not cover the purchase price: profit is'} <b className={`tabular-nums ${profit > 0 ? 'text-emerald-700' : 'text-red-700'}`}>{formatCurrency(profit)}</b>.</>}
          </p>
        ) : cost > 0 && <p className="mt-1 text-sm font-medium text-red-700">Enter the sale price too. The purchase price is never used on a bill.</p>}
      </FormSection>

      <FormSection title="Variations" data-testid="variations-section"
        hint={groups.length ? 'The first choice of each required variation is selected at the start, and its price shows.' : 'Leave this empty to sell at the price above.'}>
        <VariationsEditor groups={groups} onChange={(optionGroups) => onChange({ optionGroups })} tracked={tracked} manualStock={allowManualStock}
          copyFrom={products.filter((product) => product.optionGroups?.length && product.id !== editing?.id)} />
        <Preview form={form} />
      </FormSection>

      {!isService && (
        <FormSection title="Stock">
          <Toggle id="track-inventory" label="Track inventory" hint="Off means it sells without counting stock." checked={form.trackInventory !== false} onCheckedChange={(on) => onChange({ trackInventory: !!on })} data-testid="product-track-inventory-switch" />
          {tracked && (
            <div className="mt-1 max-w-xs">
              <Label htmlFor="stock">On-hand</Label>
              <Input id="stock" className="mt-1" type="number" min="0" value={form.stock} disabled={!allowManualStock} onChange={(event) => onChange({ stock: Math.max(0, Number(event.target.value) || 0) })} data-testid="product-stock-input" />
              <p className="mt-1 text-xs text-gray-600">{allowManualStock ? 'Inventory Mode is on. Enter the correct quantity.' : 'Goes up when a purchase is received. To correct it, turn on Inventory Mode.'}</p>
            </div>
          )}
        </FormSection>
      )}

      <FormSection title="Photos and description">
        <Label>Photo or video links</Label>
        <p className="text-xs text-gray-600">Up to {MAX_PRODUCT_IMAGES}. Saving a link replaces photos uploaded earlier.</p>
        <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
          {Array.from({ length: links }, (_, index) => (
            <Input key={index} aria-label={`Media link ${index + 1}`} type="url" placeholder={`Link ${index + 1}`} value={form.mediaLinks?.[index] || ''}
              onChange={(event) => {
                const mediaLinks = [...(form.mediaLinks || [])];
                mediaLinks[index] = event.target.value;
                onChange({ mediaLinks });
              }} />
          ))}
        </div>
        {links < MAX_PRODUCT_IMAGES && <Button type="button" variant="ghost" size="sm" className="mt-1 w-fit text-[#a73206] hover:bg-orange-50 hover:text-[#a73206]" onClick={() => setLinks(links + 1)}><Plus className="mr-1 h-4 w-4" />Add link</Button>}
        <div className="mt-2 flex flex-wrap gap-2">
          {productImagesList(editing).map((src, index) => (
            productMediaKind(src) === 'video' ? <video key={src} controls preload="none" src={src} className="max-h-40" />
              : productMediaKind(src) === 'link' ? <a key={src} href={src} target="_blank" rel="noopener noreferrer" className="underline">Open media {index + 1}</a>
                : <img key={src} src={src} alt={`Product media ${index + 1}`} className="h-20 w-20 rounded-lg border object-cover" referrerPolicy="no-referrer" />
          ))}
        </div>
        <Label htmlFor="description" className="mt-1 block">Short description{isService ? ' *' : ''}</Label>
        <Textarea id="description" className="mt-1" rows={2} value={form.description} onChange={set('description')} required={isService} placeholder={isService ? 'What this service includes' : 'Shown on product cards'} data-testid="product-description-input" />
        <Label htmlFor="fullDescription" className="mt-1 block">Full description</Label>
        <Textarea id="fullDescription" className="mt-1" rows={4} value={form.fullDescription} onChange={set('fullDescription')} placeholder="Details for the website product page" data-testid="product-full-description-input" />
      </FormSection>

      <FormSection title="Website">
        <div className="divide-y divide-gray-100">
          <Toggle id="show-on-website" label="Show on website" hint="Needs a photo and a description." checked={ready && form.showOnWebsite !== false} data-testid="product-show-website-switch"
            onCheckedChange={(on) => {
              if (on && !ready) {
                toast.error('Add an HD image and description first');
                onChange({ showOnWebsite: false, showOnTop: false });
                return;
              }
              onChange({ showOnWebsite: !!on, showOnTop: on ? form.showOnTop : false });
            }} />
          <Toggle id="show-on-top" label="Show at the top of the shop" hint="Pinned above the other products." checked={!!form.showOnTop} onCheckedChange={(on) => onChange({ showOnTop: !!on })} data-testid="product-show-top-switch" />
        </div>
      </FormSection>

      <DialogFooter>
        <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
        <Button type="submit" style={{ backgroundColor: '#c84208' }} className="text-white" disabled={saving} data-testid="save-product">
          <Save className="mr-1 h-4 w-4" />{saving ? 'Saving…' : `Save ${isService ? 'service' : 'product'}`}
        </Button>
      </DialogFooter>
    </form>
  );
}
