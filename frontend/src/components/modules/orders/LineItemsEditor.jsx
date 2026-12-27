import React, { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useMarkUnsaved } from '@/components/ui/unsaved-guard';
import DirectSaleItem from '@/components/modules/orders/DirectSaleItem';
import JobCostingEditor from '@/components/modules/orders/JobCostingEditor';
import ProductQuickCreate from '@/components/shared/ProductQuickCreate';
import { emptyJob, isJobLine } from '@/utils/jobCosting';
import { catalogProductFor, emptyProduct, isServiceLine, lineAmount, lineDiscount } from '@/utils/orderLines';
import { catalogFieldsForOrderLine } from '@/utils/productImage';
import { PackagePlus, Plus, Printer, ShoppingBag, Trash2 } from 'lucide-react';

const SALE_TYPES = [
  { job: true, id: 'job', icon: Printer, title: 'Print job', hint: 'Order note, quantity and size. Products and services make the price.' },
  { job: false, id: 'direct', icon: ShoppingBag, title: 'Direct sale', hint: 'A product, full packet, plain print or service, sold as it is.' },
];

/** The first question on a new order or quotation: is this item a print job or a direct sale? */
function SaleTypeQuestion({ onChoose, testId }) {
  return (
    <div role="group" aria-label="What is this item?" className="grid gap-2 sm:grid-cols-2">
      {SALE_TYPES.map(({ job, id, icon: Icon, title, hint }) => (
        <button key={id} type="button" onClick={() => onChoose(job)} className="flex items-start gap-3 rounded-xl border border-gray-200 bg-white p-4 text-left transition-colors hover:border-[#c84208] hover:bg-orange-50" data-testid={`${testId}-${id}`}>
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#fff1e8] text-[#c84208]"><Icon className="h-5 w-5" /></span>
          <span className="min-w-0">
            <span className="block font-semibold text-gray-900">{title}</span>
            <span className="block text-xs leading-snug text-gray-600">{hint}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

function SaleTypeSwitch({ job, onChange, testId }) {
  return (
    <div role="group" aria-label="Item type" className="inline-flex rounded-lg bg-white/70 p-0.5">
      {SALE_TYPES.map((type) => {
        const active = type.job === job;
        return (
          <button key={type.id} type="button" aria-pressed={active} onClick={() => { if (!active) onChange(type.job); }} className={`rounded-md px-3 py-1 text-xs max-md:py-2 font-semibold transition-colors ${active ? 'bg-[#c84208] text-white' : 'text-gray-600 hover:text-gray-900'}`} data-testid={`${testId}-${type.id}`}>
            {type.title}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The print jobs and direct sales of an order or a quotation.
 * `onLines` takes a function that gets the current lines and returns the new ones.
 * An order takes a service as one charge; with `countServices` it has a quantity and a rate.
 */
export default function LineItemsEditor({
  lines, onLines, catalog, onCatalog, vendors, onVendors, setup, accent, countServices = false, kind = 'order',
}) {
  const markUnsaved = useMarkUnsaved();
  // What was typed on the other side of the job question, kept in case of a wrong tap.
  const otherSide = useRef({});
  const [quickProduct, setQuickProduct] = useState({ open: false, index: -1, name: '' });

  const setLine = (index, change) => onLines((all) => all.map((line, i) => (i === index ? change(line) : line)));
  const addToCatalog = (created) => onCatalog((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
  const updateInCatalog = (changed) => onCatalog((prev) => prev.map((p) => (p.id === changed.id ? changed : p)));
  const goAddProduct = (index = -1, name = '') => setQuickProduct({ open: true, index, name });

  const changeField = (index, field, value) => setLine(index, (line) => ({
    ...line, [field]: value, amountInput: ['quantity', 'rate', 'lineDiscount'].includes(field) ? undefined : line.amountInput,
  }));

  const changeAmount = (index, amountInput) => setLine(index, (line) => {
    const quantity = Number(line.quantity);
    const amount = Number(amountInput);
    if (quantity <= 0 || !Number.isFinite(amount) || amount < 0) return line;
    return { ...line, amountInput, rate: (amount + lineDiscount(line)) / quantity };
  });

  const pickProduct = (index, product) => setLine(index, (line) => {
    if (!product) return { ...emptyProduct(), _key: line._key };
    const fields = catalogFieldsForOrderLine(product);
    return {
      ...line,
      ...fields,
      amountInput: undefined,
      _key: line._key,
      notes: fields.productType === 'Service' ? (fields.description || '') : (line.notes || ''),
    };
  });

  const applyOptions = (index, fields) => setLine(index, (line) => ({
    ...line, ...fields, notes: line.notes || '', description: line.description || '', amountInput: undefined, _key: line._key, quantity: line.quantity || 1,
  }));

  const addItem = (asJob) => onLines((all) => [...all.filter((p) => !p.ask), asJob ? { ...emptyJob(), _key: `job_${Date.now()}` } : emptyProduct()]);

  const setSaleType = (line, asJob) => {
    const key = line._key;
    const next = otherSide.current[key] || (asJob ? emptyJob() : emptyProduct());
    if (!line.ask) otherSide.current[key] = line;
    if (line.productId && line.name) markUnsaved?.();
    onLines((all) => all.map((p) => (p._key === key ? { ...next, _key: key } : p)));
  };

  return (
    <>
      {!catalog.length && (
        <div className="rounded-xl border border-dashed border-orange-300 bg-orange-50/60 p-4 text-center space-y-2">
          <p className="text-sm text-gray-700">The product list is empty. Add a product first, then make the {kind}.</p>
          <Button type="button" size="sm" style={{ backgroundColor: accent }} className="text-white" onClick={() => goAddProduct()}>
            <PackagePlus className="h-4 w-4 mr-1.5" />
            Add new product
          </Button>
        </div>
      )}
      {lines.map((product, index) => {
        const job = isJobLine(product);
        const many = lines.length > 1;
        const catalogProduct = job ? undefined : catalogProductFor(product, catalog);
        return (
          <section key={product._key} className="rounded-xl border border-stone-300 bg-[#FCFBF9]" data-testid={`product-${index}`}>
            <header className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-t-xl border-b border-stone-300 bg-stone-200/60 px-2.5 py-1">
              <h3 className="text-sm font-bold text-gray-900">{product.ask ? 'What is the customer ordering?' : `Item ${index + 1}`}</h3>
              {!product.ask && <SaleTypeSwitch job={job} onChange={(asJob) => setSaleType(product, asJob)} testId={`sale-type-${index}`} />}
              {many && (
                <Button type="button" variant="ghost" size="icon" className="ml-auto h-8 w-8" aria-label={`Remove item ${index + 1}`} onClick={() => onLines((all) => all.filter((_, i) => i !== index))}>
                  <Trash2 className="h-4 w-4 text-red-600" />
                </Button>
              )}
            </header>
            <div className="p-2">
              {product.ask && <SaleTypeQuestion onChoose={(asJob) => setSaleType(product, asJob)} testId={`sale-type-${index}`} />}
              {job && (
                <JobCostingEditor
                  job={product}
                  onChange={(next) => setLine(index, () => next)}
                  catalog={catalog}
                  vendors={vendors}
                  onVendorAdded={(vendor) => onVendors((prev) => [vendor, ...prev])}
                  onProductAdded={addToCatalog}
                  onProductChanged={updateInCatalog}
                  setup={setup}
                  testId={`job-${index}`}
                />
              )}
              {!job && !product.ask && (
                <DirectSaleItem
                  line={product}
                  index={index}
                  service={!countServices && isServiceLine(product, catalog)}
                  catalog={catalog}
                  value={String(catalogProduct?.id || '')}
                  picked={catalogProduct}
                  amount={lineAmount(product)}
                  onPick={(p) => pickProduct(index, p)}
                  onOptions={(fields) => applyOptions(index, fields)}
                  onProductChanged={updateInCatalog}
                  onAddNew={(name) => goAddProduct(index, name)}
                  onChange={(field, value) => changeField(index, field, value)}
                  onPatch={(patch) => setLine(index, (line) => ({ ...line, ...patch }))}
                  onAmount={(value) => changeAmount(index, value)}
                />
              )}
            </div>
          </section>
        );
      })}
      {!lines.some((p) => p.ask) && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {SALE_TYPES.map(({ job, id, icon: Icon, title }) => (
            <Button key={id} type="button" variant="outline" className="h-11 border-dashed border-orange-300 text-[#a73206] hover:bg-orange-50 hover:text-[#a73206]" onClick={() => addItem(job)} data-testid={`add-${id}-button`}>
              <Plus className="mr-1 h-4 w-4" /><Icon className="mr-2 h-4 w-4" />Add {job ? 'another print job' : 'a direct sale'}
            </Button>
          ))}
        </div>
      )}

      <ProductQuickCreate
        open={quickProduct.open}
        initialName={quickProduct.name}
        onOpenChange={(open) => setQuickProduct((q) => ({ ...q, open }))}
        onCreated={(created) => {
          addToCatalog(created);
          if (quickProduct.index >= 0) pickProduct(quickProduct.index, created);
        }}
      />
    </>
  );
}
