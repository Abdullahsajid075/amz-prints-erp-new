import React, { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FormSection } from '@/components/ui/form-section';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useMarkUnsaved } from '@/components/ui/unsaved-guard';
import { PageHeader } from '@/components/shared/PageHeader';
import ProductPicker from '@/components/shared/ProductPicker';
import { costRatesAPI, productsAPI } from '@/services/api';
import { formatCurrency } from '@/utils/helpers';
import { isServiceItem, tracksInventory } from '@/utils/inventoryTrack';
import { Layers, Pencil, Plus, Printer, Scissors } from 'lucide-react';
import { toast } from 'sonner';

const SIZES = ['A5', 'A4', 'A3', '12x18', '13x19', '18x23', '20x30', '23x36'];
const COLORS = ['Black', 'Full color'];
const PER = [['order', 'Per order'], ['sheet', 'Per sheet'], ['piece', 'Per piece']];
const perText = (value) => (PER.find(([key]) => key === value)?.[1] || '').toLowerCase();
const problemOf = (err, fallback) => err?.response?.data?.message || fallback;
/** Rates such as Rs 4.125 keep every digit that was typed. */
const exact = (value) => (Number.isInteger(Number(value) * 100) ? formatCurrency(value) : `Rs ${Number(value)}`);

const KINDS = [
  {
    key: 'materials',
    icon: Layers,
    title: 'Materials',
    one: 'material',
    hint: 'Paper and card. The price is for one sheet of the size that goes in the machine.',
    blank: { name: '', gsm: '', sheetSize: '', sheetPrice: '', stockProductId: '', active: true },
    fields: [
      { name: 'name', label: 'Name *', placeholder: 'Such as Art paper', wide: true },
      { name: 'gsm', label: 'Thickness (gsm)', placeholder: '113', number: true },
      { name: 'sheetSize', label: 'Sheet size *', placeholder: 'Such as A4', options: SIZES },
      { name: 'sheetPrice', label: 'Price per sheet (Rs) *', number: true },
    ],
    name: (r) => [r.name, r.gsm && `${Number(r.gsm)} gsm`].filter(Boolean).join(', '),
    detail: (r) => r.sheetSize,
    rate: (r) => [exact(r.sheetPrice), 'per sheet'],
  },
  {
    key: 'printing',
    icon: Printer,
    title: 'Printing',
    one: 'printing rate',
    hint: 'The rate is for one side of one sheet. The setup or plate charge is added once per order.',
    blank: { machine: '', sheetSize: '', colorMode: '', ratePerSide: '', setupCharge: '', active: true },
    fields: [
      { name: 'machine', label: 'Machine or type *', placeholder: 'Such as Digital', wide: true },
      { name: 'sheetSize', label: 'Sheet size *', placeholder: 'Such as A4', options: SIZES },
      { name: 'colorMode', label: 'Color *', placeholder: 'Such as Full color', options: COLORS },
      { name: 'ratePerSide', label: 'Rate per sheet side (Rs) *', number: true },
      { name: 'setupCharge', label: 'Setup or plates (Rs)', placeholder: 'None', number: true },
    ],
    name: (r) => r.machine,
    detail: (r) => `${r.sheetSize}, ${r.colorMode}${Number(r.setupCharge) > 0 ? `, setup ${exact(r.setupCharge)}` : ''}`,
    rate: (r) => [exact(r.ratePerSide), 'per side'],
  },
  {
    key: 'finishing',
    icon: Scissors,
    title: 'Finishing',
    one: 'finishing',
    hint: 'Cutting, lamination, folding and other work after printing.',
    blank: { name: '', chargedPer: 'order', rate: '', active: true },
    fields: [
      { name: 'name', label: 'Name *', placeholder: 'Such as Cutting', wide: true },
      { name: 'chargedPer', label: 'Charged *', choices: PER },
      { name: 'rate', label: 'Rate (Rs) *', number: true },
    ],
    name: (r) => r.name,
    detail: () => '',
    rate: (r) => [exact(r.rate), perText(r.chargedPer)],
  },
];

function RateFields({ kind, form, setForm, catalog }) {
  const markUnsaved = useMarkUnsaved();
  const set = (name) => (event) => setForm((f) => ({ ...f, [name]: event.target.value }));
  return (
    <div className="grid grid-cols-2 gap-3">
      {kind.fields.map((field) => (
        <div key={field.name} className={field.wide ? 'col-span-2' : ''}>
          <Label htmlFor={`rate-${field.name}`}>{field.label}</Label>
          {field.choices ? (
            <select id={`rate-${field.name}`} className="mt-1 h-10 w-full rounded-md border bg-white px-3 text-sm" value={form[field.name]} onChange={set(field.name)} data-testid={`rate-${field.name}`}>
              {field.choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          ) : (
            <Input id={`rate-${field.name}`} className="mt-1" value={form[field.name] ?? ''} onChange={set(field.name)} placeholder={field.placeholder}
              required={field.label.endsWith('*')} list={field.options && `rate-${field.name}-list`} data-testid={`rate-${field.name}`}
              {...(field.number ? { type: 'number', min: '0', step: 'any', inputMode: 'decimal' } : { maxLength: 80 })} />
          )}
          {field.options && <datalist id={`rate-${field.name}-list`}>{field.options.map((option) => <option key={option} value={option} />)}</datalist>}
        </div>
      ))}
      {kind.key === 'materials' && (
        <div className="col-span-2">
          <ProductPicker catalog={catalog} filterFn={(p) => !isServiceItem(p) && tracksInventory(p)} value={form.stockProductId}
            selectedName={catalog.find((p) => String(p.id) === String(form.stockProductId))?.name || ''}
            onSelect={(p) => { markUnsaved?.(); setForm((f) => ({ ...f, stockProductId: p ? String(p.id) : '' })); }}
            label="Stock product (optional)" placeholder="Search the paper in your inventory" testId="rate-stock-product" />
          <p className="mt-1 text-xs text-gray-600">Link it if this paper should leave stock when an order is saved.</p>
        </div>
      )}
      <div className="col-span-2 flex items-center justify-between gap-3 rounded-lg bg-stone-50 px-3 py-2">
        <div>
          <Label htmlFor="rate-active" className="font-semibold">In use</Label>
          <p className="text-xs text-gray-600">Turn it off to stop offering it on new orders.</p>
        </div>
        <Switch id="rate-active" checked={form.active !== false} onCheckedChange={(on) => { markUnsaved?.(); setForm((f) => ({ ...f, active: on })); }} data-testid="rate-active" />
      </div>
    </div>
  );
}

function RateDialog({ kind, rate, catalog, onClose, onSaved }) {
  const [form, setForm] = useState({ ...kind.blank, ...rate });
  const [saving, setSaving] = useState(false);

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const { data } = await costRatesAPI.save(kind.key, rate?.id, form);
      toast.success(rate ? 'Rate changed' : 'Rate added');
      onSaved(data);
    } catch (err) {
      toast.error(problemOf(err, 'Could not save the rate'));
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md" data-testid="rate-dialog">
        <DialogHeader>
          <DialogTitle>{rate ? `Edit ${kind.one}` : `Add ${kind.one}`}</DialogTitle>
          <DialogDescription>{rate ? 'The new rate counts for new prices only. Saved orders stay as they are.' : kind.hint}</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <RateFields kind={kind} form={form} setForm={setForm} catalog={catalog} />
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
            <Button type="submit" className="text-white" style={{ backgroundColor: '#c84208' }} disabled={saving} data-testid="save-rate">{saving ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RateList({ kind, rows, catalog, onOpen }) {
  const sorted = [...rows].sort((a, b) => Number(b.active) - Number(a.active) || kind.name(a).localeCompare(kind.name(b), undefined, { numeric: true }) || kind.detail(a).localeCompare(kind.detail(b), undefined, { numeric: true }));
  return (
    <FormSection
      title={`${kind.title} (${rows.length})`}
      icon={kind.icon}
      hint={kind.hint}
      data-testid={`rates-${kind.key}`}
      action={(
        <Button type="button" size="sm" variant="ghost" className="h-8 text-[#a73206] hover:bg-orange-50 hover:text-[#a73206] max-md:h-10" onClick={() => onOpen({ kind })} data-testid={`add-${kind.key}`}>
          <Plus className="mr-1 h-4 w-4" />Add {kind.one}
        </Button>
      )}
    >
      {sorted.length ? (
        <ul className="divide-y divide-gray-100">
          {sorted.map((rate) => {
            const [price, per] = kind.rate(rate);
            const stock = rate.stockProductId && catalog.find((p) => String(p.id) === rate.stockProductId);
            return (
              <li key={rate.id} className="flex items-center gap-3 py-2" data-testid="rate-row">
                <div className={`min-w-0 flex-1 ${rate.active ? '' : 'opacity-60'}`}>
                  <p className="break-words text-sm font-semibold text-gray-900">{kind.name(rate)}{!rate.active && <Badge variant="secondary" className="ml-2">Not in use</Badge>}</p>
                  <p className="break-words text-xs text-gray-600">{[kind.detail(rate), stock && `Stock: ${stock.name}`].filter(Boolean).join(' · ')}</p>
                </div>
                <p className="shrink-0 text-right text-sm font-bold tabular-nums">{price}<span className="block text-xs font-normal text-gray-600">{per}</span></p>
                <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 max-md:h-11 max-md:w-11" aria-label={`Edit ${kind.name(rate)} ${kind.detail(rate)}`} onClick={() => onOpen({ kind, rate })}><Pencil className="h-4 w-4" /></Button>
              </li>
            );
          })}
        </ul>
      ) : <p className="py-3 text-sm text-gray-600">Nothing added yet.</p>}
    </FormSection>
  );
}

/** What material, printing and finishing cost, entered once for every calculated product. Admins only. */
export default function CostRates() {
  const [rates, setRates] = useState(null);
  const [problem, setProblem] = useState('');
  const [catalog, setCatalog] = useState([]);
  const [open, setOpen] = useState(null);

  const load = useCallback(() => {
    setProblem('');
    costRatesAPI.getAll().then(({ data }) => setRates(data)).catch((err) => setProblem(problemOf(err, 'The rates could not be loaded.')));
  }, []);
  useEffect(() => {
    load();
    productsAPI.getForPicker().then(({ data }) => setCatalog(Array.isArray(data) ? data : [])).catch(() => {});
  }, [load]);

  const saved = (rate) => {
    const { key } = open.kind;
    setRates((all) => ({ ...all, [key]: [...all[key].filter((r) => r.id !== rate.id), rate] }));
    setOpen(null);
  };

  return (
    <div className="erp-page erp-form space-y-4" data-testid="cost-rates-page">
      <PageHeader eyebrow="Operations" title="Cost rates" subtitle="Enter each rate once. Every calculated product will use it. Only admins can see this page." />
      {problem && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {problem}<Button type="button" size="sm" variant="outline" onClick={load}>Try again</Button>
        </div>
      )}
      {!rates && !problem && <p className="py-8 text-center text-sm text-gray-600">Loading…</p>}
      {rates && !rates.ready && (
        <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="rates-not-ready">
          The database is not ready for cost rates yet. Run the migration in Supabase, then reload this page.
        </p>
      )}
      {rates?.ready && (
        <div className="grid items-start gap-4 lg:grid-cols-3">
          {KINDS.map((kind) => <RateList key={kind.key} kind={kind} rows={rates[kind.key]} catalog={catalog} onOpen={setOpen} />)}
        </div>
      )}
      {open && <RateDialog key={open.rate?.id || open.kind.key} kind={open.kind} rate={open.rate} catalog={catalog} onClose={() => setOpen(null)} onSaved={saved} />}
    </div>
  );
}
