import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import JobCostingEditor from '@/components/modules/orders/JobCostingEditor';
import ProductPicker from '@/components/shared/ProductPicker';
import { jobMaterialsAPI, productsAPI, vendorsAPI } from '@/services/api';
import { isServiceItem, tracksInventory } from '@/utils/inventoryTrack';
import { emptyJob, jobProblem } from '@/utils/jobCosting';
import { ClipboardList, RotateCcw, Save } from 'lucide-react';
import { toast } from 'sonner';

/** Catalog, vendors and pack sizes, loaded together for both calculator tabs. */
export function useCostingLists() {
  const [lists, setLists] = useState({ loading: true, catalog: [], vendors: [], setup: {} });

  useEffect(() => {
    let gone = false;
    Promise.allSettled([productsAPI.getForPicker(), vendorsAPI.getAll(), jobMaterialsAPI.getAll()]).then(([products, vendors, setup]) => {
      if (gone) return;
      if (products.status === 'rejected') toast.error('Could not load the inventory list');
      setLists({
        loading: false,
        catalog: Array.isArray(products.value?.data) ? products.value.data : [],
        vendors: Array.isArray(vendors.value?.data) ? vendors.value.data : [],
        setup: setup.value?.data || {},
      });
    });
    return () => { gone = true; };
  }, []);

  const addProduct = useCallback((product) => setLists((l) => ({ ...l, catalog: [product, ...l.catalog.filter((p) => p.id !== product.id)] })), []);
  const addVendor = useCallback((vendor) => setLists((l) => ({ ...l, vendors: [vendor, ...l.vendors] })), []);
  const saveMaterial = useCallback(async (id, entry) => {
    const { data } = await jobMaterialsAPI.save(id, entry);
    setLists((l) => ({ ...l, setup: { ...l.setup, [id]: data } }));
  }, []);
  return { ...lists, addVendor, addProduct, saveMaterial };
}

export function JobCalculator({ lists }) {
  const navigate = useNavigate();
  const { canAccessModule } = useAuth();
  const [job, setJob] = useState(emptyJob);

  const makeOrder = () => {
    const problem = jobProblem(job);
    if (problem) {
      toast.error(problem);
      return;
    }
    navigate('/orders/new', { state: { job } });
  };

  return (
    <Card className="mx-auto max-w-4xl border-orange-100/80 shadow-sm rounded-2xl">
      <CardHeader className="py-3">
        <CardTitle className="text-base">Print job price</CardTitle>
        <p className="text-xs text-gray-600">Add the products and services, see the price, then make the order. Stock is cut only when the order is saved.</p>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        <JobCostingEditor job={job} onChange={setJob} catalog={lists.catalog} vendors={lists.vendors} onVendorAdded={lists.addVendor} onProductAdded={lists.addProduct} setup={lists.setup} />
        <div className="flex flex-wrap gap-2">
          {canAccessModule('orders') && (
            <Button type="button" className="text-white" style={{ backgroundColor: '#c84208' }} onClick={makeOrder} data-testid="job-make-order">
              <ClipboardList className="h-4 w-4 mr-2" />Make order
            </Button>
          )}
          <Button type="button" variant="outline" onClick={() => setJob(emptyJob())}><RotateCcw className="h-4 w-4 mr-2" />Start again</Button>
        </div>
      </CardContent>
    </Card>
  );
}

const FIELDS = [
  ['sheetsPerPack', 'Sheets in 1 pack', '100'],
  ['packCost', 'We buy 1 pack for', '0'],
  ['rate', 'Charge per sheet', '0'],
];

function MaterialRow({ product, entry, onSave }) {
  const { hasFullAccess: isAdmin } = useAuth();
  const fields = isAdmin ? FIELDS : FIELDS.filter(([field]) => field !== 'packCost');
  const [draft, setDraft] = useState({ sheetsPerPack: '', packCost: '', rate: '', ...entry });
  const [saving, setSaving] = useState(false);
  const changed = fields.some(([field]) => Number(draft[field] || 0) !== Number(entry?.[field] || 0));
  const packs = Number(product.stock) || 0;
  const perPack = Number(entry?.sheetsPerPack) || 0;

  const save = async () => {
    if (!(Number(draft.sheetsPerPack) > 0)) {
      toast.error('Enter how many sheets are in one pack');
      return;
    }
    setSaving(true);
    try {
      await onSave(product.id, draft);
      toast.success(`${product.name} saved`);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not save the material');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-2 items-end gap-2 border-b border-gray-100 py-3 last:border-0 sm:grid-cols-[1.6fr_1fr_1fr_1fr_auto]" data-testid={`material-setup-${product.id}`}>
      <div className="col-span-2 min-w-0 sm:col-span-1">
        <p className="break-words text-sm font-semibold">{product.name}</p>
        <p className="text-xs text-gray-600">
          In stock: {Number(packs.toFixed(2))} {packs === 1 ? 'pack' : 'packs'}{perPack ? ` = ${Math.floor(packs * perPack + 1e-4)} sheets` : ''}
        </p>
      </div>
      {fields.map(([field, label, placeholder]) => (
        <label key={field} className="text-xs">
          {label}
          <Input type="number" min="0" step="any" className="h-9 bg-white" value={draft[field]} placeholder={placeholder} onChange={(e) => setDraft((d) => ({ ...d, [field]: e.target.value }))} />
        </label>
      ))}
      <Button type="button" size="sm" className="h-9 text-white" style={{ backgroundColor: '#c84208' }} disabled={!changed || saving} onClick={save}>
        <Save className="h-4 w-4 mr-1" />{saving ? 'Saving…' : 'Save'}
      </Button>
    </div>
  );
}

export function MaterialSetup({ lists }) {
  const [added, setAdded] = useState([]);
  const rows = useMemo(() => {
    const ids = [...added, ...Object.keys(lists.setup).filter((id) => !added.includes(id))];
    return ids.map((id) => lists.catalog.find((p) => String(p.id) === id)).filter(Boolean);
  }, [added, lists.setup, lists.catalog]);

  return (
    <Card className="mx-auto max-w-4xl border-orange-100/80 shadow-sm rounded-2xl">
      <CardHeader className="py-3">
        <CardTitle className="text-base">Paper and material</CardTitle>
        <p className="text-xs text-gray-600">Stock stays in packs. Tell the ERP how many sheets are in a pack, and a job of 20 sheets takes 20 sheets out. If you count stock in single sheets, enter 1.</p>
      </CardHeader>
      <CardContent className="pt-0">
        <ProductPicker
          catalog={lists.catalog}
          filterFn={(p) => !isServiceItem(p) && tracksInventory(p) && !rows.includes(p)}
          onSelect={(p) => { if (p) setAdded((ids) => [String(p.id), ...ids]); }}
          label="Add a paper from inventory"
          placeholder="Search paper or material"
          testId="material-setup-pick"
        />
        <div className="mt-2">
          {rows.map((product) => <MaterialRow key={product.id} product={product} entry={lists.setup[product.id]} onSave={lists.saveMaterial} />)}
          {!rows.length && !lists.loading && <p className="py-6 text-center text-sm text-gray-600">No paper added yet. A paper is also added here by itself when it is used in an order.</p>}
        </div>
      </CardContent>
    </Card>
  );
}
